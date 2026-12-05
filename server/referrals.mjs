/* Invite friends ("referrals") and payments with an inviter rebate.
 *
 * Rules (decided by the owner, 2026-10-08; numbers can be changed in config.json "referral"):
 * - Every member has an invite code; the share link is /account?ref=CODE.
 * - A friend who registers with the link: the inviter gets 1 credit, the friend gets 0.5 credit.
 *   Anti-abuse: at most 20 rewarded invites per inviter in 30 days, and (checked in accounts.mjs)
 *   only the first invited registration per network address in 24 hours is rewarded. When a
 *   registration is not rewarded, NEITHER side gets anything, so fake accounts gain nothing.
 * - When an invited member pays (credits or Pro), the inviter gets 10% of the amount paid as
 *   credits right away (no waiting period). The rate "credits per US dollar" must be set in
 *   config.json before any payment can be booked, so rebates are never computed with a guess.
 * - Refunds are handled by hand by the owner: reversePurchase() takes back the bought credits /
 *   Pro days and the inviter's rebate (credits that were already used cannot be taken back).
 *
 * All amounts are whole milli-credits (see credits.mjs). Payments are whole US cents.
 */
import { randomInt } from 'node:crypto';
import { toMilli, creditInTx, debitInTx } from './credits.mjs';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I: easy to read aloud
const CODE_LEN = 8;
const DAY = 24 * 3600e3;

/** The referral settings from config.json, with the owner's defaults. Throws on bad values. */
export function referralSettings(config) {
  const c = (config && config.referral) || {};
  const s = {
    inviterReward: toMilli(c.inviterReward ?? '1'),
    inviteeReward: toMilli(c.inviteeReward ?? '0.5'),
    monthlyLimit: Number(c.monthlyLimit ?? 20),
    rebatePercent: Number(c.rebatePercent ?? 10),
    // credits per US dollar, e.g. "10" -> $1 = 10 credits. Not set = payments cannot be booked.
    creditsPerUSD: c.creditsPerUSD === undefined || c.creditsPerUSD === '' ? null : toMilli(c.creditsPerUSD),
  };
  // (Number.isInteger, not ">= 0": toMilli gives null for bad text, and null >= 0 is true in JS.)
  for (const k of ['inviterReward', 'inviteeReward']) {
    if (!Number.isInteger(s[k]) || s[k] < 0) throw new Error(`referral.${k} must be a number with at most 3 decimals`);
  }
  if (!Number.isInteger(s.monthlyLimit) || s.monthlyLimit < 0) throw new Error('referral.monthlyLimit must be a whole number');
  if (!(s.rebatePercent >= 0 && s.rebatePercent <= 50)) throw new Error('referral.rebatePercent must be 0–50');
  const rateGiven = c.creditsPerUSD !== undefined && c.creditsPerUSD !== '';
  if (rateGiven && !(Number.isInteger(s.creditsPerUSD) && s.creditsPerUSD > 0)) throw new Error('referral.creditsPerUSD must be a positive number');
  return s;
}

/** Welcome bonus for every new account: "signupBonus" in config.json (credits as text, default "1";
 *  "0" turns it off). Returns milli-credits. Throws on a bad value so a typo is caught at start-up. */
export function signupBonusMilli(config) {
  const v = toMilli(config && config.signupBonus !== undefined && config.signupBonus !== '' ? config.signupBonus : '1');
  if (!Number.isInteger(v) || v < 0) throw new Error('signupBonus must be a number with at most 3 decimals (0 turns it off)');
  return v;
}

/** Gives the new account its welcome bonus (call inside the transaction that creates the user).
 *  Same anti-abuse idea as the invite reward: only when the per-address check allowed it, so
 *  throw-away accounts made from one network gain nothing. Returns true when credits were given. */
export function signupBonusInTx(db, milli, { userId, addressAllowed }) {
  if (!(milli > 0) || !addressAllowed) return false;
  creditInTx(db, userId, milli, 'signup_bonus', 'welcome bonus');
  return true;
}

function newCode() {
  let s = '';
  for (let i = 0; i < CODE_LEN; i++) s += CODE_CHARS[randomInt(CODE_CHARS.length)];
  return s;
}

/** Returns the member's invite code, creating one the first time. */
export function ensureCode(db, userId) {
  const row = db.get('SELECT ref_code FROM users WHERE id = ?', userId);
  if (!row) return null;
  if (row.ref_code) return row.ref_code;
  for (let i = 0; i < 20; i++) {
    const code = newCode();
    try {
      const r = db.run('UPDATE users SET ref_code = ? WHERE id = ? AND ref_code IS NULL', code, userId);
      if (Number(r.changes) === 1) return code;
      return db.get('SELECT ref_code FROM users WHERE id = ?', userId).ref_code; // set meanwhile
    } catch (e) {
      // unique index: the random code is taken, try another
    }
  }
  throw new Error('could not create an invite code');
}

/** The inviter for a code typed in a link, or null. */
export function inviterByCode(db, code) {
  const c = String(code || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{6,12}$/.test(c)) return null;
  return db.get('SELECT id FROM users WHERE ref_code = ?', c) || null;
}

/** How many invites of this inviter were rewarded in the last 30 days. */
function rewardedRecently(db, inviterId, now) {
  return db.get("SELECT COUNT(*) AS n FROM credit_ledger WHERE user_id = ? AND kind = 'referral' AND ts > ?", inviterId, now - 30 * DAY).n;
}

/** Called right after an invited friend registered. Must run INSIDE a db.transaction().
 *  `addressAllowed` = the per-address check passed (accounts.mjs).
 *  Returns 'rewarded' | 'limit' (no reward, see the rules above). */
export function rewardSignupInTx(db, settings, { inviterId, inviteeId, addressAllowed, now = Date.now() }) {
  db.run('UPDATE users SET referred_by = ? WHERE id = ?', inviterId, inviteeId);
  if (!addressAllowed || rewardedRecently(db, inviterId, now) >= settings.monthlyLimit) return 'limit';
  if (settings.inviterReward > 0) creditInTx(db, inviterId, settings.inviterReward, 'referral', `invited member #${inviteeId}`);
  if (settings.inviteeReward > 0) creditInTx(db, inviteeId, settings.inviteeReward, 'welcome', 'joined with an invite link');
  return 'rewarded';
}

/** Books one payment: gives the buyer the credits / Pro days, and the inviter (if any) the rebate.
 *  One transaction; the same orderRef can never be booked twice. Returns the purchase row. */
export function recordPurchase(db, settings, { userId, kind, usdCents, creditsMilli = 0, proDays = 0, orderRef, note, now = Date.now() }) {
  if (settings.creditsPerUSD === null) {
    throw new Error('Set referral.creditsPerUSD in config.json first (how many credits one US dollar is worth); it is needed to compute rebates.');
  }
  if (!['credits', 'pro'].includes(kind)) throw new Error('kind must be credits or pro');
  if (!Number.isInteger(usdCents) || usdCents <= 0) throw new Error('amount paid must be a positive number of cents');
  if (kind === 'credits' && !(Number.isInteger(creditsMilli) && creditsMilli > 0)) throw new Error('credits bought must be positive');
  if (kind === 'pro' && !(Number.isInteger(proDays) && proDays > 0 && proDays <= 3660)) throw new Error('Pro days must be 1–3660');
  const ref = String(orderRef || '').trim();
  if (!ref || ref.length > 100) throw new Error('order reference is required (max 100 characters)');

  let id;
  db.transaction(() => {
    if (db.get('SELECT id FROM purchases WHERE order_ref = ?', ref)) throw new Error(`order ${ref} was already booked`);
    const buyer = db.get('SELECT * FROM users WHERE id = ?', userId);
    if (!buyer) throw new Error('no such member');

    if (kind === 'credits') creditInTx(db, userId, creditsMilli, 'purchase', `order ${ref}`);
    if (kind === 'pro') {
      const base = Math.max(now, buyer.plan === 'pro' && buyer.pro_until ? buyer.pro_until : 0);
      db.run("UPDATE users SET plan = 'pro', pro_until = ? WHERE id = ?", base + proDays * DAY, userId);
    }

    // Rebate: rebatePercent of the amount paid, turned into credits at creditsPerUSD.
    let rebateUser = null;
    let rebate = 0;
    const inviter = buyer.referred_by ? db.get('SELECT id FROM users WHERE id = ?', buyer.referred_by) : null;
    if (inviter && settings.rebatePercent > 0) {
      rebate = Math.floor((usdCents * settings.rebatePercent * settings.creditsPerUSD) / (100 * 100));
      if (rebate > 0) {
        creditInTx(db, inviter.id, rebate, 'rebate', `${settings.rebatePercent}% of order ${ref} by invited member #${userId}`);
        rebateUser = inviter.id;
      } else {
        rebate = 0;
      }
    }

    id = Number(db.run(
      `INSERT INTO purchases (user_id, ts, kind, usd_cents, credits_milli, pro_days, order_ref, rebate_user_id, rebate_milli, note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      userId, now, kind, usdCents, kind === 'credits' ? creditsMilli : 0, kind === 'pro' ? proDays : 0, ref, rebateUser, rebate, note ? String(note).slice(0, 200) : null
    ).lastInsertRowid);
  });
  return db.get('SELECT * FROM purchases WHERE id = ?', id);
}

/** Refund decided by the owner: takes back what the payment gave (as far as it is still there).
 *  Returns { creditsTaken, creditsMissing, proDaysTaken, rebateTaken, rebateMissing }. */
export function reversePurchase(db, orderRef, { now = Date.now() } = {}) {
  const ref = String(orderRef || '').trim();
  let out;
  db.transaction(() => {
    const p = db.get('SELECT * FROM purchases WHERE order_ref = ?', ref);
    if (!p) throw new Error(`no order ${ref}`);
    if (p.reversed_at) throw new Error(`order ${ref} was already reversed`);
    out = { creditsTaken: 0, creditsMissing: 0, proDaysTaken: 0, rebateTaken: 0, rebateMissing: 0 };
    if (p.user_id && p.kind === 'credits') {
      out.creditsTaken = debitInTx(db, p.user_id, p.credits_milli, 'reversal', `refund of order ${ref}`);
      out.creditsMissing = p.credits_milli - out.creditsTaken;
    }
    if (p.user_id && p.kind === 'pro') {
      const u = db.get('SELECT pro_until FROM users WHERE id = ?', p.user_id);
      if (u && u.pro_until) {
        db.run('UPDATE users SET pro_until = ? WHERE id = ?', Math.max(now, u.pro_until - p.pro_days * DAY), p.user_id);
        out.proDaysTaken = p.pro_days;
      }
    }
    if (p.rebate_user_id && p.rebate_milli > 0) {
      out.rebateTaken = debitInTx(db, p.rebate_user_id, p.rebate_milli, 'reversal', `rebate of refunded order ${ref}`);
      out.rebateMissing = p.rebate_milli - out.rebateTaken;
    }
    db.run('UPDATE purchases SET reversed_at = ? WHERE id = ?', now, p.id);
  });
  return out;
}

/** What a member sees about their invites. Never shows who the invited people are. */
export function referralSummary(db, userId) {
  const sum = (kind) => db.get('SELECT COALESCE(SUM(delta), 0) AS s FROM credit_ledger WHERE user_id = ? AND kind = ?', userId, kind).s;
  return {
    code: ensureCode(db, userId),
    invited: db.get('SELECT COUNT(*) AS n FROM users WHERE referred_by = ?', userId).n,
    rewarded: db.get("SELECT COUNT(*) AS n FROM credit_ledger WHERE user_id = ? AND kind = 'referral'", userId).n,
    earnedMilli: sum('referral') + sum('rebate'),
  };
}
