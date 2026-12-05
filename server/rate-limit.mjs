/* Small in-memory rate limits (cleared on restart). Old entries are removed automatically, so the
 * maps cannot grow forever.
 *
 *   const lim = createLimiter({ max: 20, windowMs: 10 * 60e3 });
 *   if (!lim.take(key)) -> refuse        (counts one hit)
 *   lim.give(key)                        (takes one hit back, e.g. after a successful login)
 */

/** Sliding window: at most `max` hits per `windowMs` for each key. */
export function createLimiter({ max, windowMs }) {
  const hits = new Map(); // key -> [times]
  const recent = (key, now) => (hits.get(key) || []).filter(t => now - t < windowMs);
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (!v.some(t => now - t < windowMs)) hits.delete(k);
  }, Math.min(windowMs, 600e3)).unref();
  return {
    /** Counts one hit. Returns false (and counts nothing) if the key is already at the limit. */
    take(key) {
      const now = Date.now();
      const list = recent(key, now);
      if (list.length >= max) { hits.set(key, list); return false; }
      list.push(now);
      hits.set(key, list);
      return true;
    },
    /** Removes the newest hit of a key. */
    give(key) {
      const list = hits.get(key);
      if (list && list.length) list.pop();
    },
    size: () => hits.size,
  };
}

/** Password-guess lock per key (an email, or the admin login address):
 *  `max` failures within `windowMs` -> locked for `lockMs`. A failure older than `windowMs` no
 *  longer counts, so a few typos spread over months never lock anyone out.
 *
 *  reserve(key) must be called BEFORE the (slow, async) password check: it counts the attempt
 *  right away, so many parallel guesses cannot all pass the lock check before any is counted.
 *  Call success(key) after a correct password. */
export function createLockout({ max = 5, windowMs = 15 * 60e3, lockMs = 15 * 60e3 } = {}) {
  const fails = new Map(); // key -> { times: [ms], until: ms }
  setInterval(() => {
    const now = Date.now();
    for (const [k, f] of fails) {
      if (f.until <= now && !f.times.some(t => now - t < windowMs)) fails.delete(k);
    }
  }, 600e3).unref();
  return {
    isLocked(key) {
      const f = fails.get(key);
      return !!f && f.until > Date.now();
    },
    /** Returns false if locked. Otherwise counts this attempt and returns true. */
    reserve(key) {
      const now = Date.now();
      const f = fails.get(key) || { times: [], until: 0 };
      if (f.until > now) return false;
      f.times = f.times.filter(t => now - t < windowMs);
      f.times.push(now);
      if (f.times.length >= max) { f.until = now + lockMs; f.times = []; }
      fails.set(key, f);
      return true;
    },
    /** The check could not run (server busy): do not count this attempt. */
    undo(key) {
      const f = fails.get(key);
      if (f && f.times.length) f.times.pop();
    },
    /** Correct password (only the owner knows it): forget the earlier attempts. */
    success(key) {
      fails.delete(key);
    },
    size: () => fails.size,
  };
}

/** The key used for per-address limits. IPv6 visitors can get many addresses inside one /64
 *  block, so the whole /64 counts as one address. */
export function addressKey(addr) {
  let a = String(addr || '').trim();
  if (a.startsWith('::ffff:') && a.includes('.')) return a.slice(7); // IPv4 written as IPv6
  if (!a.includes(':')) return a;
  a = a.split('%')[0].toLowerCase();
  const [head, tail = ''] = a.split('::');
  const h = head ? head.split(':') : [];
  const t = a.includes('::') ? (tail ? tail.split(':') : []) : [];
  const full = a.includes('::') ? [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t] : h;
  return full.slice(0, 4).map(x => x.replace(/^0+(?=.)/, '')).join(':') + '::/64';
}
