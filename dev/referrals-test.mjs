// Unit test of server/referrals.mjs (invites, rebates, refunds). In-memory database only.
//   node dev/referrals-test.mjs
import assert from 'node:assert/strict';
import { openDb } from '../server/sqlite-db.mjs';
import { balanceOf } from '../server/credits.mjs';
import { deleteUserRecords } from '../server/accounts.mjs';
import { referralSettings, signupBonusMilli, signupBonusInTx, ensureCode, inviterByCode, rewardSignupInTx, recordPurchase, reversePurchase, referralSummary } from '../server/referrals.mjs';

const db = openDb(':memory:');
let n = 0;
const addUser = () => Number(db.run("INSERT INTO users (created_at, email, password_hash) VALUES (?, ?, 'x')", Date.now(), `u${++n}@t.test`).lastInsertRowid);
const signup = (s, inviterId, addressAllowed = true) => {
  const id = addUser();
  let status;
  db.transaction(() => { status = rewardSignupInTx(db, s, { inviterId, inviteeId: id, addressAllowed }); });
  return { id, status };
};

// Defaults decided by the owner
const def = referralSettings({});
assert.deepEqual(def, { inviterReward: 1000, inviteeReward: 500, monthlyLimit: 20, rebatePercent: 10, creditsPerUSD: null });
assert.throws(() => referralSettings({ referral: { rebatePercent: 80 } }));
assert.throws(() => referralSettings({ referral: { inviterReward: 'abc' } }));
assert.throws(() => referralSettings({ referral: { creditsPerUSD: 'ten' } }), 'a typo must not silently mean "not set"');
assert.throws(() => referralSettings({ referral: { creditsPerUSD: '0' } }));


// Welcome bonus for every new account: default 1 credit, "0" = off, typos refused
assert.equal(signupBonusMilli({}), 1000);
assert.equal(signupBonusMilli({ signupBonus: '1' }), 1000);
assert.equal(signupBonusMilli({ signupBonus: '0' }), 0);
assert.equal(signupBonusMilli({ signupBonus: '2.5' }), 2500);
assert.throws(() => signupBonusMilli({ signupBonus: 'one' }));
assert.throws(() => signupBonusMilli({ signupBonus: '-1' }));
{
  const bonus = (milli, addressAllowed, userId = addUser()) => {
    let given;
    db.transaction(() => { given = signupBonusInTx(db, milli, { userId, addressAllowed }); });
    return { userId, given };
  };
  const b1 = bonus(1000, true);
  assert.equal(b1.given, true); assert.equal(balanceOf(db, b1.userId), 1000);
  const led = db.get("SELECT kind, delta FROM credit_ledger WHERE user_id = ?", b1.userId);
  assert.equal(led.kind, 'signup_bonus'); assert.equal(led.delta, 1000);
  const b2 = bonus(1000, false); // same network address again within 24 h: nothing
  assert.equal(b2.given, false); assert.equal(balanceOf(db, b2.userId), 0);
  const b3 = bonus(0, true); // switched off
  assert.equal(b3.given, false); assert.equal(balanceOf(db, b3.userId), 0);
  // Stacks with the invite reward: invited friend = welcome bonus + invitee reward
  const inv2 = addUser();
  const friend = addUser();
  db.transaction(() => {
    signupBonusInTx(db, 1000, { userId: friend, addressAllowed: true });
    rewardSignupInTx(db, referralSettings({}), { inviterId: inv2, inviteeId: friend, addressAllowed: true });
  });
  assert.equal(balanceOf(db, friend), 1500); assert.equal(balanceOf(db, inv2), 1000);
  // Invite reward refused (limit) does not take the welcome bonus away, and vice versa
  const friend2 = addUser();
  db.transaction(() => {
    signupBonusInTx(db, 1000, { userId: friend2, addressAllowed: true });
    rewardSignupInTx(db, referralSettings({}), { inviterId: inv2, inviteeId: friend2, addressAllowed: false });
  });
  assert.equal(balanceOf(db, friend2), 1000); assert.equal(balanceOf(db, inv2), 1000);
}

// Invite codes: unique, stable, readable
const inviter = addUser();
const code = ensureCode(db, inviter);
assert.match(code, /^[A-HJ-NP-Z2-9]{8}$/);
assert.equal(ensureCode(db, inviter), code, 'same code every time');
assert.equal(inviterByCode(db, code.toLowerCase()).id, inviter, 'case does not matter');
assert.equal(inviterByCode(db, 'NOPE1234'), null);
assert.equal(inviterByCode(db, "x' OR 1=1 --"), null);

// Rewards: inviter +1, friend +0.5
const s = referralSettings({ referral: { monthlyLimit: 2, creditsPerUSD: '10' } });
const f1 = signup(s, inviter);
assert.equal(f1.status, 'rewarded');
assert.equal(balanceOf(db, inviter), 1000);
assert.equal(balanceOf(db, f1.id), 500);
// Same network address again within 24 h: nobody gets anything (but the friend is still linked)
const f2 = signup(s, inviter, false);
assert.equal(f2.status, 'limit');
assert.equal(balanceOf(db, inviter), 1000);
assert.equal(balanceOf(db, f2.id), 0);
assert.equal(db.get('SELECT referred_by FROM users WHERE id = ?', f2.id).referred_by, inviter);
// Monthly limit (2 here): third rewarded invite is refused
assert.equal(signup(s, inviter).status, 'rewarded');
const f4 = signup(s, inviter);
assert.equal(f4.status, 'limit');
assert.equal(balanceOf(db, f4.id), 0);
assert.equal(balanceOf(db, inviter), 2000);

// Payments need the dollar rate
assert.throws(() => recordPurchase(db, def, { userId: f1.id, kind: 'credits', usdCents: 999, creditsMilli: 100000, orderRef: 'A1' }), /creditsPerUSD/);

// Friend buys 100 credits for $10 -> inviter gets 10% of $10 = $1 = 10 credits (rate 10/$)
const p1 = recordPurchase(db, s, { userId: f1.id, kind: 'credits', usdCents: 1000, creditsMilli: 100000, orderRef: 'ORDER-1' });
assert.equal(balanceOf(db, f1.id), 500 + 100000);
assert.equal(p1.rebate_milli, 10000);
assert.equal(balanceOf(db, inviter), 2000 + 10000);
assert.throws(() => recordPurchase(db, s, { userId: f1.id, kind: 'credits', usdCents: 1000, creditsMilli: 100000, orderRef: 'ORDER-1' }), /already booked/);
assert.equal(balanceOf(db, f1.id), 100500, 'a duplicate order changes nothing');

// Friend buys 30 Pro days for $4.99 -> rebate floor(499 * 10% * 10 credits) = 4.99 credits
const before = balanceOf(db, inviter);
const p2 = recordPurchase(db, s, { userId: f1.id, kind: 'pro', usdCents: 499, proDays: 30, orderRef: 'ORDER-2' });
assert.equal(p2.rebate_milli, 4990);
assert.equal(balanceOf(db, inviter), before + 4990);
const pro = db.get('SELECT plan, pro_until FROM users WHERE id = ?', f1.id);
assert.equal(pro.plan, 'pro');
assert.ok(Math.abs(pro.pro_until - (Date.now() + 30 * 864e5)) < 5000);

// Someone without an inviter: no rebate
const solo = addUser();
assert.equal(recordPurchase(db, s, { userId: solo, kind: 'credits', usdCents: 500, creditsMilli: 50000, orderRef: 'ORDER-3' }).rebate_milli, 0);

// Summary for the inviter (does not reveal who the friends are)
const sum = referralSummary(db, inviter);
assert.deepEqual(Object.keys(sum).sort(), ['code', 'earnedMilli', 'invited', 'rewarded']);
assert.equal(sum.invited, 4); assert.equal(sum.rewarded, 2);
assert.equal(sum.earnedMilli, 2000 + 10000 + 4990);

// Refund approved by the owner: credits partly used already
db.run('UPDATE users SET credits_milli = 30000 WHERE id = ?', f1.id); // spent most of the 100 credits
const r1 = reversePurchase(db, 'ORDER-1');
assert.equal(r1.creditsTaken, 30000); assert.equal(r1.creditsMissing, 70000);
assert.equal(r1.rebateTaken, 10000); assert.equal(r1.rebateMissing, 0);
assert.equal(balanceOf(db, f1.id), 0);
assert.throws(() => reversePurchase(db, 'ORDER-1'), /already reversed/);
const r2 = reversePurchase(db, 'ORDER-2');
assert.equal(r2.proDaysTaken, 30);
assert.ok(db.get('SELECT pro_until FROM users WHERE id = ?', f1.id).pro_until <= Date.now() + 1000, 'Pro ends');

// Inviter deletes the account: payments stay, links to the inviter are removed
deleteUserRecords(db, db.get('SELECT * FROM users WHERE id = ?', inviter));
assert.equal(db.get('SELECT COUNT(*) AS c FROM purchases WHERE rebate_user_id = ?', inviter).c, 0);
assert.equal(db.get('SELECT COUNT(*) AS c FROM users WHERE referred_by = ?', inviter).c, 0);
assert.equal(db.get('SELECT COUNT(*) AS c FROM purchases').c, 3, 'payment records are kept');
// Buyer deletes the account: the payment stays without the link
deleteUserRecords(db, db.get('SELECT * FROM users WHERE id = ?', f1.id));
assert.equal(db.get("SELECT user_id FROM purchases WHERE order_ref = 'ORDER-2'").user_id, null);
// A later purchase by an invitee whose inviter is gone: no rebate, no error
assert.equal(recordPurchase(db, s, { userId: f2.id, kind: 'credits', usdCents: 100, creditsMilli: 1000, orderRef: 'ORDER-4' }).rebate_milli, 0);

console.log('referrals-test: all checks passed');
db.close();
