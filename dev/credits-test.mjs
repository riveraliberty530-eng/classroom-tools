// Unit test of server/credits.mjs (amount parsing, formatting, spend/refund). In-memory database only.
//   node dev/credits-test.mjs
import assert from 'node:assert/strict';
import { openDb } from '../server/sqlite-db.mjs';
import { toMilli, formatCredits, balanceOf, addCredits, spendCredits, refundCredits, removeCredits, history,
  holdCredits, settleHold, cancelHold, refundInterrupted } from '../server/credits.mjs';

// Parsing: at most 3 decimals, no rounding surprises
assert.equal(toMilli('0.1'), 100);
assert.equal(toMilli('0.12'), 120);
assert.equal(toMilli(0.12), 120);
assert.equal(toMilli('10'), 10000);
assert.equal(toMilli('2.345'), 2345);
assert.equal(toMilli('0.0001'), null);
assert.equal(toMilli('abc'), null);
assert.equal(toMilli('1e3'), null);
assert.equal(toMilli(''), null);

// Formatting
assert.equal(formatCredits(0), '0');
assert.equal(formatCredits(100), '0.1');
assert.equal(formatCredits(120), '0.12');
assert.equal(formatCredits(1500), '1.5');
assert.equal(formatCredits(10000), '10');
assert.equal(formatCredits(-120), '-0.12');

// 0.1 + 0.2 style errors cannot happen: ten basic images from 1 credit leave exactly 0
const db = openDb(':memory:');
db.run("INSERT INTO users (created_at, email, phone, password_hash) VALUES (0, 'x@t.test', '+12125550000', 'x')");
const id = db.get('SELECT id FROM users').id;
addCredits(db, id, toMilli('1'), 'grant');
for (let i = 0; i < 10; i++) assert.equal(spendCredits(db, id, 100, 'basic'), true);
assert.equal(balanceOf(db, id), 0);
assert.equal(spendCredits(db, id, 100, 'basic'), false, 'cannot go below 0');
assert.equal(history(db, id, 100).filter(h => h.kind === 'spend').length, 10, 'a refused spend is not recorded');

addCredits(db, id, 120, 'grant');
assert.equal(spendCredits(db, id, 120, 'pro'), true);
refundCredits(db, id, 120, 'pro failed');
assert.equal(balanceOf(db, id), 120);
assert.equal(removeCredits(db, id, 500, 'fix'), 120, 'remove stops at 0');
assert.equal(balanceOf(db, id), 0);
assert.throws(() => addCredits(db, id, 0, 'grant'));
assert.throws(() => addCredits(db, id, 1.5, 'grant'));

const h = history(db, id, 3);
assert.deepEqual(h.map(x => [x.kind, x.delta, x.balance]), [['remove', -120, 0], ['refund', 120, 120], ['spend', -120, 0]]);

// Holds: charge now, settle when delivered, cancel (refund) on failure, refund leftovers at start-up
addCredits(db, id, 1000, 'grant');
const h1 = holdCredits(db, id, 100, 'basic');
const h2 = holdCredits(db, id, 120, 'pro');
const h3 = holdCredits(db, id, 100, 'basic');
assert.ok(h1 && h2 && h3);
assert.equal(balanceOf(db, id), 680);
settleHold(db, h1);              // delivered: stays charged
cancelHold(db, h2, 'pro failed'); // failed: refunded
assert.equal(balanceOf(db, id), 800);
cancelHold(db, h2, 'again');      // a second cancel does nothing
assert.equal(balanceOf(db, id), 800);
assert.equal(refundInterrupted(db), 1, 'h3 was never finished (restart): refunded at start-up');
assert.equal(balanceOf(db, id), 900);
assert.equal(db.get('SELECT COUNT(*) AS n FROM credit_pending').n, 0);
assert.equal(holdCredits(db, id, 5000, 'too much'), 0, 'not enough credits → no hold');
assert.equal(history(db, id, 1)[0].kind, 'refund');

console.log('credits-test: all checks passed');
db.close();
