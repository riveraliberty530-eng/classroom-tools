// Tests the 12-month inactivity rule. Uses an in-memory database; touches no real data.
//   node dev/account-purge-test.mjs
import assert from 'node:assert/strict';
import { openDb } from '../server/sqlite-db.mjs';
import { purgeInactiveAccounts, deleteUserRecords, cleanupCodes } from '../server/accounts.mjs';

const NOW = new Date('2027-06-15T12:00:00Z').getTime();
const monthsAgo = (n) => { const d = new Date(NOW); d.setMonth(d.getMonth() - n); return d.getTime(); };
const monthsFromNow = (n) => { const d = new Date(NOW); d.setMonth(d.getMonth() + n); return d.getTime(); };

const db = openDb(':memory:');
function add(email, o) {
  db.run(
    'INSERT INTO users (created_at, email, phone, password_hash, plan, pro_until, last_login_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    o.created, email, '+1' + String(Math.floor(Math.random() * 1e9)).padStart(10, '2'), 'x', o.plan || 'free', o.proUntil ?? null, o.lastLogin ?? null
  );
}

add('free-active@t.test',     { created: monthsAgo(30), lastLogin: monthsAgo(11) });        // keep: 11 months
add('free-inactive@t.test',   { created: monthsAgo(30), lastLogin: monthsAgo(13) });        // delete: 13 months
add('free-never@t.test',      { created: monthsAgo(13), lastLogin: null });                 // delete: never logged in, 13 months since registration
add('free-never-new@t.test', { created: monthsAgo(3), lastLogin: null });                  // keep
add('pro-active@t.test',      { created: monthsAgo(30), plan: 'pro', proUntil: monthsFromNow(2), lastLogin: monthsAgo(20) }); // keep: membership active
add('pro-ended-old@t.test',   { created: monthsAgo(30), plan: 'pro', proUntil: monthsAgo(13), lastLogin: monthsAgo(14) });   // delete: 12 months after end
add('pro-ended-recent@t.test',{ created: monthsAgo(30), plan: 'pro', proUntil: monthsAgo(6),  lastLogin: monthsAgo(7) });    // keep: only 6 months since end

add('free-credits@t.test',    { created: monthsAgo(30), lastLogin: monthsAgo(20) });        // keep: has credits (set below)
add('pro-ended-credits@t.test',{ created: monthsAgo(30), plan: 'pro', proUntil: monthsAgo(15), lastLogin: monthsAgo(16) }); // keep: has credits
// Every real credit change is in credit_ledger (credits.mjs), so the test writes the 'grant' rows too.
for (const [email, milli] of [['free-credits@t.test', 100], ['pro-ended-credits@t.test', 1]]) {
  const id = db.get('SELECT id FROM users WHERE email = ?', email).id;
  db.run('UPDATE users SET credits_milli = ? WHERE id = ?', milli, id);
  db.run("INSERT INTO credit_ledger (user_id, ts, delta, balance, kind, note) VALUES (?, ?, ?, ?, 'grant', null)", id, NOW, milli, milli);
}

const removed = purgeInactiveAccounts(db, NOW);
const left = db.all('SELECT email FROM users ORDER BY email').map(r => r.email);

assert.equal(removed, 3, 'three accounts should be deleted');
assert.deepEqual(left, ['free-active@t.test', 'free-credits@t.test', 'free-never-new@t.test', 'pro-active@t.test', 'pro-ended-credits@t.test', 'pro-ended-recent@t.test']);

// Pro revoked by the owner (plan 'free', pro_until = end date): 12 months count from the end date
add('pro-revoked-recent@t.test', { created: monthsAgo(30), plan: 'free', proUntil: monthsAgo(2), lastLogin: monthsAgo(14) });  // keep
add('pro-revoked-old@t.test',    { created: monthsAgo(30), plan: 'free', proUntil: monthsAgo(13), lastLogin: monthsAgo(14) }); // delete
assert.equal(purgeInactiveAccounts(db, NOW), 1);
assert.equal(db.get("SELECT COUNT(*) AS n FROM users WHERE email = 'pro-revoked-recent@t.test'").n, 1);
assert.equal(db.get("SELECT COUNT(*) AS n FROM users WHERE email = 'pro-revoked-old@t.test'").n, 0);

// Old email codes are deleted after 2 days
db.run("INSERT INTO account_codes (target, purpose, code_hash, salt, created_at, expires_at) VALUES ('old@t.test', 'register', 'h', 's', ?, ?)", NOW - 3 * 864e5, NOW - 3 * 864e5);
db.run("INSERT INTO account_codes (target, purpose, code_hash, salt, created_at, expires_at) VALUES ('new@t.test', 'register', 'h', 's', ?, ?)", NOW - 3600e3, NOW);
cleanupCodes(db, NOW);
assert.deepEqual(db.all('SELECT target FROM account_codes').map(r => r.target), ['new@t.test']);

// When the balance is used up, the normal 12-month rule applies again.
db.run("UPDATE users SET credits_milli = 0 WHERE email = 'free-credits@t.test'");
assert.equal(purgeInactiveAccounts(db, NOW), 1);
assert.equal(db.get("SELECT COUNT(*) AS n FROM users WHERE email = 'free-credits@t.test'").n, 0);

// Free credits (welcome bonus, invite rewards) are not a real balance: they don't stop deletion.
// Paid credits on top of them do; free credits count as spent first.
const ledger = (email, delta, kind) => {
  const u = db.get('SELECT id, credits_milli FROM users WHERE email = ?', email);
  db.run('UPDATE users SET credits_milli = credits_milli + ? WHERE id = ?', delta, u.id);
  db.run('INSERT INTO credit_ledger (user_id, ts, delta, balance, kind, note) VALUES (?, ?, ?, ?, ?, ?)', u.id, NOW, delta, u.credits_milli + delta, kind, null);
};
add('bonus-only@t.test',    { created: monthsAgo(30), lastLogin: monthsAgo(13) });  // delete: only the welcome bonus
add('invite-only@t.test',   { created: monthsAgo(30), lastLogin: monthsAgo(13) });  // delete: only invite rewards
add('bonus-paid@t.test',    { created: monthsAgo(30), lastLogin: monthsAgo(13) });  // keep: bought credits too
add('bonus-granted@t.test', { created: monthsAgo(30), lastLogin: monthsAgo(13) });  // keep: owner grant counts as real
add('bonus-spent@t.test',   { created: monthsAgo(30), lastLogin: monthsAgo(13) });  // keep: bonus 1 + paid 1, spent 1.5 → bonus used first, 0.5 paid left
add('bonus-refund@t.test',  { created: monthsAgo(30), lastLogin: monthsAgo(13) });  // delete: a refund only gives back a free credit that was charged
ledger('bonus-only@t.test', 1000, 'signup_bonus');
ledger('invite-only@t.test', 1000, 'signup_bonus'); ledger('invite-only@t.test', 500, 'welcome'); ledger('invite-only@t.test', 3000, 'referral');
ledger('bonus-paid@t.test', 1000, 'signup_bonus'); ledger('bonus-paid@t.test', 10000, 'purchase');
ledger('bonus-granted@t.test', 1000, 'signup_bonus'); ledger('bonus-granted@t.test', 2000, 'grant');
ledger('bonus-spent@t.test', 1000, 'signup_bonus'); ledger('bonus-spent@t.test', 1000, 'purchase'); ledger('bonus-spent@t.test', -1500, 'spend');
ledger('bonus-refund@t.test', 1000, 'signup_bonus'); ledger('bonus-refund@t.test', -500, 'spend'); ledger('bonus-refund@t.test', 500, 'refund');
assert.equal(purgeInactiveAccounts(db, NOW), 3, 'free-credit-only accounts are deleted');
assert.deepEqual(
  db.all("SELECT email FROM users WHERE email LIKE 'bonus-%' OR email LIKE 'invite-%' ORDER BY email").map(r => r.email),
  ['bonus-granted@t.test', 'bonus-paid@t.test', 'bonus-spent@t.test']
);

// Deleting one account also removes its sessions and codes, and nothing else.
db.run('INSERT INTO users (created_at, email, phone, password_hash) VALUES (?, ?, ?, ?)', NOW, 'me@t.test', '+12125550000', 'x');
const me = db.get('SELECT * FROM users WHERE email = ?', 'me@t.test');
db.run('INSERT INTO account_sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)', 'h1', me.id, NOW + 1e6);
db.run('INSERT INTO account_codes (target, purpose, code_hash, salt, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)', 'me@t.test', 'reset', 'h', 's', NOW, NOW + 1e6);
deleteUserRecords(db, me);
assert.equal(db.get('SELECT COUNT(*) AS n FROM account_sessions WHERE user_id = ?', me.id).n, 0);
assert.equal(db.get('SELECT COUNT(*) AS n FROM account_codes WHERE target = ?', 'me@t.test').n, 0);
assert.equal(db.get('SELECT COUNT(*) AS n FROM users WHERE email = ?', 'me@t.test').n, 0);

console.log('account-purge-test: all checks passed');
db.close();
