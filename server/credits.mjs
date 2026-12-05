/* Credit balance for paid features (the image workbench).
 *
 * Amounts are stored as whole numbers of 1/1000 credit ("milli-credits"), never as decimals,
 * so 0.1 credit = 100 and 0.12 credit = 120. This avoids rounding errors with money-like values.
 *
 * Every change is written to credit_ledger together with the balance after it, so the history
 * can be checked later (refunds, payment disputes). No payment system yet: the owner adds
 * credits with server/credits-admin.mjs.
 */

export const MILLI = 1000;

/** "0.12" / 0.12 -> 120. Returns null for anything that is not a number with at most 3 decimals. */
export function toMilli(value) {
  const s = String(value).trim();
  if (!/^-?\d+(\.\d{1,3})?$/.test(s)) return null;
  return Math.round(Number(s) * MILLI);
}

/** 120 -> "0.12", 1000 -> "1", 1500 -> "1.5" */
export function formatCredits(milli) {
  const sign = milli < 0 ? '-' : '';
  const abs = Math.abs(milli);
  const whole = Math.floor(abs / MILLI);
  const frac = String(abs % MILLI).padStart(3, '0').replace(/0+$/, '');
  return sign + whole + (frac ? '.' + frac : '');
}

export function balanceOf(db, userId) {
  const row = db.get('SELECT credits_milli FROM users WHERE id = ?', userId);
  return row ? row.credits_milli : 0;
}

function record(db, userId, delta, kind, note) {
  const balance = balanceOf(db, userId);
  db.run(
    'INSERT INTO credit_ledger (user_id, ts, delta, balance, kind, note) VALUES (?, ?, ?, ?, ?, ?)',
    userId, Date.now(), delta, balance, kind, note ? String(note).slice(0, 200) : null
  );
}

/** Adds credits (kind 'grant', later also 'purchase'). Returns the new balance. */
export function addCredits(db, userId, milli, kind, note) {
  db.transaction(() => creditInTx(db, userId, milli, kind, note));
  return balanceOf(db, userId);
}

/** Adds credits and writes the ledger row. Must run INSIDE a db.transaction(). */
export function creditInTx(db, userId, milli, kind, note) {
  if (!Number.isInteger(milli) || milli <= 0) throw new Error('amount must be a positive whole number of milli-credits');
  db.run('UPDATE users SET credits_milli = credits_milli + ? WHERE id = ?', milli, userId);
  record(db, userId, milli, kind, note);
}

/** Takes up to `milli` credits (never below 0) and writes the ledger row. Must run INSIDE a
 *  db.transaction(). Returns how much was taken. */
export function debitInTx(db, userId, milli, kind, note) {
  const taken = Math.min(milli, balanceOf(db, userId));
  if (taken <= 0) return 0;
  db.run('UPDATE users SET credits_milli = credits_milli - ? WHERE id = ?', taken, userId);
  record(db, userId, -taken, kind, note);
  return taken;
}

/** Takes credits only if the balance is enough (one atomic UPDATE). Returns true if taken. */
export function spendCredits(db, userId, milli, note) {
  let ok = false;
  db.transaction(() => {
    const r = db.run('UPDATE users SET credits_milli = credits_milli - ? WHERE id = ? AND credits_milli >= ?', milli, userId, milli);
    ok = Number(r.changes) === 1;
    if (ok) record(db, userId, -milli, 'spend', note);
  });
  return ok;
}

/** Gives back credits for a failed generation. */
export function refundCredits(db, userId, milli, note) {
  db.transaction(() => {
    db.run('UPDATE users SET credits_milli = credits_milli + ? WHERE id = ?', milli, userId);
    record(db, userId, milli, 'refund', note);
  });
}

/** Like spendCredits, but also remembers the charge as "pending" until settle() or cancel().
 *  Returns the pending id, or 0 if the balance is not enough. */
export function holdCredits(db, userId, milli, note, { log = true } = {}) {
  let pendingId = 0;
  db.transaction(() => {
    const r = db.run('UPDATE users SET credits_milli = credits_milli - ? WHERE id = ? AND credits_milli >= ?', milli, userId, milli);
    if (Number(r.changes) !== 1) return;
    if (log) record(db, userId, -milli, 'spend', note);
    pendingId = Number(db.run('INSERT INTO credit_pending (user_id, milli, note, ts, logged) VALUES (?, ?, ?, ?, ?)', userId, milli, note, Date.now(), log ? 1 : 0).lastInsertRowid);
  });
  return pendingId;
}

/** For holds made with { log: false } (chat): the real cost is now known. Charges `actualMilli`
 *  (never more than was held), gives the rest back, and writes ONE history row of `kind`. */
export function settleHoldAt(db, pendingId, actualMilli, kind, note) {
  let charged = 0;
  db.transaction(() => {
    const p = db.get('SELECT * FROM credit_pending WHERE id = ?', pendingId);
    if (!p) return;
    db.run('DELETE FROM credit_pending WHERE id = ?', pendingId);
    if (!db.get('SELECT 1 AS x FROM users WHERE id = ?', p.user_id)) return; // account deleted meanwhile
    charged = Math.max(0, Math.min(p.milli, Math.ceil(actualMilli)));
    const back = p.milli - charged;
    if (back > 0) db.run('UPDATE users SET credits_milli = credits_milli + ? WHERE id = ?', back, p.user_id);
    if (charged > 0) record(db, p.user_id, -charged, kind, note);
  });
  return charged;
}

/** The image was delivered: the charge is final. */
export function settleHold(db, pendingId) {
  db.run('DELETE FROM credit_pending WHERE id = ?', pendingId);
}

/** The image failed: give the credits back and forget the hold (one transaction). */
export function cancelHold(db, pendingId, note) {
  db.transaction(() => {
    const p = db.get('SELECT * FROM credit_pending WHERE id = ?', pendingId);
    if (!p) return;
    db.run('DELETE FROM credit_pending WHERE id = ?', pendingId);
    if (!db.get('SELECT 1 AS x FROM users WHERE id = ?', p.user_id)) return; // account deleted meanwhile
    db.run('UPDATE users SET credits_milli = credits_milli + ? WHERE id = ?', p.milli, p.user_id);
    if (p.logged) record(db, p.user_id, p.milli, 'refund', note); // unlogged (chat) holds were never shown as spent
  });
}

/** At start-up: refunds every charge whose image was interrupted by a restart or crash.
 *  Returns how many were refunded. */
export function refundInterrupted(db) {
  const rows = db.all('SELECT id, note FROM credit_pending');
  for (const p of rows) cancelHold(db, p.id, `${p.note || 'image'} interrupted by restart`);
  return rows.length;
}

/** Removes credits by hand (owner correction). Never goes below 0. Returns the amount removed. */
export function removeCredits(db, userId, milli, note) {
  let removed = 0;
  db.transaction(() => { removed = debitInTx(db, userId, milli, 'remove', note); });
  return removed;
}

export function history(db, userId, limit = 20) {
  return db.all(
    'SELECT ts, delta, balance, kind, note FROM credit_ledger WHERE user_id = ? ORDER BY id DESC LIMIT ?',
    userId, limit
  );
}
