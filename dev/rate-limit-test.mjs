// Unit test of server/rate-limit.mjs.
//   node dev/rate-limit-test.mjs
import assert from 'node:assert/strict';
import { createLimiter, createLockout, addressKey } from '../server/rate-limit.mjs';

// One /64 counts as one address; IPv4 (also written as IPv6) stays as it is
assert.equal(addressKey('203.0.113.7'), '203.0.113.7');
assert.equal(addressKey('::ffff:203.0.113.7'), '203.0.113.7');
assert.equal(addressKey('2001:db8:1:2:aaaa::1'), '2001:db8:1:2::/64');
assert.equal(addressKey('2001:db8:1:2:ffff:ffff:ffff:ffff'), '2001:db8:1:2::/64');
assert.equal(addressKey('2001:0db8:0001:0002::5'), '2001:db8:1:2::/64');
assert.equal(addressKey('2001:db8::1'), '2001:db8:0:0::/64');
assert.equal(addressKey('::1'), '0:0:0:0::/64');
assert.equal(addressKey('fe80::1%eth0'), 'fe80:0:0:0::/64');

// Limiter: take / give
const lim = createLimiter({ max: 3, windowMs: 60e3 });
assert.equal(lim.take('a'), true); assert.equal(lim.take('a'), true); assert.equal(lim.take('a'), true);
assert.equal(lim.take('a'), false, '4th refused');
lim.give('a');
assert.equal(lim.take('a'), true, 'a hit given back can be used again');
assert.equal(lim.take('b'), true, 'other keys are separate');

// Lockout: 5th attempt still runs, then locked; success clears; undo does not count
const lock = createLockout({ max: 5, windowMs: 60e3, lockMs: 60e3 });
for (let i = 0; i < 5; i++) assert.equal(lock.reserve('x'), true);
assert.equal(lock.reserve('x'), false, 'locked after 5');
assert.equal(lock.isLocked('x'), true);
for (let i = 0; i < 4; i++) lock.reserve('y');
lock.success('y');
for (let i = 0; i < 4; i++) assert.equal(lock.reserve('y'), true, 'count starts again after a correct password');
for (let i = 0; i < 10; i++) { lock.reserve('z'); lock.undo('z'); }
assert.equal(lock.isLocked('z'), false, 'undone attempts (server busy) do not lock');

// Old failures stop counting after the window
const quick = createLockout({ max: 2, windowMs: 50, lockMs: 1000 });
quick.reserve('q');
await new Promise(r => setTimeout(r, 80));
assert.equal(quick.reserve('q'), true);
assert.equal(quick.isLocked('q'), false, 'a failure older than the window does not count');

console.log('rate-limit-test: all checks passed');
process.exit(0); // the limiters' cleanup timers are unref'd, but exit explicitly anyway
