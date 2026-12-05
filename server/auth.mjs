/* Passwords (scrypt) and the owner login for the dashboard.
 *
 * Password checks are slow on purpose (~50–100 ms of CPU each). They run off the main thread
 * (async crypto.scrypt) and ONE AT A TIME through a small queue, so a burst of logins cannot
 * freeze page loads for everyone else, and cannot fill Node's 4 background threads (which also
 * read static files and look up DNS for the image APIs). If the queue is full, PasswordBusy is
 * thrown and the caller answers 503 "busy, try again".
 *
 * Owner login: one admin account, sessions in memory (a restart means logging in again).
 * 5 wrong passwords from one address lock that address out for 15 minutes.
 */
import { scrypt, scryptSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { createLockout } from './rate-limit.mjs';

const SESSION_MS = 7 * 24 * 3600e3;
const MAX_ACTIVE = 1; // password checks running at the same time
const MAX_WAITING = 50; // more than this waiting (about 3 s of work) -> PasswordBusy

export class PasswordBusy extends Error {}

/** "scrypt$<salt hex>$<hash hex>". Synchronous: only for command-line tools, tests and start-up. */
export function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64);
  return 'scrypt$' + salt.toString('hex') + '$' + hash.toString('hex');
}

// ---- the queue
let active = 0;
const waiting = [];
function runQueued(job) {
  return new Promise((resolve, reject) => {
    const start = () => {
      active++;
      job().then(resolve, reject).finally(() => {
        active--;
        const next = waiting.shift();
        if (next) next();
      });
    };
    if (active < MAX_ACTIVE) start();
    else if (waiting.length < MAX_WAITING) waiting.push(start);
    else reject(new PasswordBusy('password queue full'));
  });
}
const scryptAsync = (password, salt, len) =>
  new Promise((ok, fail) => scrypt(password, salt, len, (err, key) => (err ? fail(err) : ok(key))));

/** Same format as hashPassword, through the queue. */
export function hashPasswordAsync(password) {
  return runQueued(async () => {
    const salt = randomBytes(16);
    const hash = await scryptAsync(String(password), salt, 64);
    return 'scrypt$' + salt.toString('hex') + '$' + hash.toString('hex');
  });
}

/** Resolves true/false. ALWAYS await it: a Promise is "truthy", so a missing await would accept
 *  any password. (There is deliberately no synchronous version any more.) */
export function checkPassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return Promise.resolve(false);
  return runQueued(async () => {
    const expected = Buffer.from(parts[2], 'hex');
    const actual = await scryptAsync(String(password), Buffer.from(parts[1], 'hex'), expected.length);
    return timingSafeEqual(actual, expected);
  });
}

function sameText(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}

export function createAuth(config) {
  const sessions = new Map(); // token -> expiry time
  const lock = createLockout({ max: 5, windowMs: 15 * 60e3, lockMs: 15 * 60e3 }); // per address
  setInterval(() => {
    const now = Date.now();
    for (const [t, exp] of sessions) if (exp < now) sessions.delete(t);
  }, 3600e3).unref();

  return {
    configured: () => !!(config.adminUser && config.passwordHash),

    isLocked: (addr) => lock.isLocked(addr),

    /** Resolves to a new session token, or null (wrong or locked). May throw PasswordBusy. */
    async login(addr, user, password) {
      if (!this.configured() || !lock.reserve(addr)) return null;
      let passOk;
      try {
        passOk = await checkPassword(password, config.passwordHash); // always runs, even for a wrong user name
      } catch (e) {
        lock.undo(addr); // busy: this attempt was not checked, so it does not count
        throw e;
      }
      if (!(sameText(user, config.adminUser) && passOk)) return null;
      lock.success(addr);
      const token = randomBytes(32).toString('hex');
      sessions.set(token, Date.now() + SESSION_MS);
      return token;
    },

    check(token) {
      const exp = token && sessions.get(token);
      if (!exp) return false;
      if (exp < Date.now()) {
        sessions.delete(token);
        return false;
      }
      return true;
    },

    logout(token) {
      sessions.delete(token);
    },

    cookie(token, secure) {
      const maxAge = token ? Math.floor(SESSION_MS / 1000) : 0;
      return 'ck_admin=' + (token || '') + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + maxAge + (secure ? '; Secure' : '');
    }
  };
}
