/* Member accounts: register (email code + optional phone + password + ticking "I agree" to the Terms of
 * Service and the Privacy Policy), login, password reset by email code, and membership status (free / pro). No payment yet: the owner grants Pro with server/grant-pro.mjs.
 *
 *   GET  /account                               member page (login / register / forgot password)
 *   POST /api/account/register/send-code        email a 6-digit code for registration
 *   POST /api/account/register                  create the account
 *   POST /api/account/login                     log in (sets a cookie)
 *   POST /api/account/logout                    log out
 *   GET  /api/account/me                        current member, membership and credit balance (401 if not logged in)
 *   GET  /api/account/credits                   credit balance and the 20 most recent changes
 *   GET  /api/account/referral                  own invite link and what invites earned (see referrals.mjs)
 *   POST /api/account/reset/send-code           email a code for password reset (same reply for any address)
 *   POST /api/account/reset                     set a new password with the code (logs out everywhere)
 *   POST /api/account/delete                    delete own account (needs password + confirm); cannot be undone
 *
 * Inactive accounts are deleted automatically: see purgeInactiveAccounts().
 *
 * Rules: codes expire in 10 minutes, max 5 tries per code, 1 code per minute, 10 per email per day.
 * Login locks an email for 15 minutes after 5 wrong passwords within 15 minutes (older failures
 * do not count). One address (IPv6: one /64) may make 50 wrong password guesses per 10 minutes.
 * Passwords are scrypt hashes, checked one at a time off the main thread (see auth.mjs).
 */
import { randomBytes, randomInt, createHash, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashPassword, hashPasswordAsync, checkPassword, PasswordBusy } from './auth.mjs';
import { createLimiter, createLockout, addressKey } from './rate-limit.mjs';
import { MailNotConfigured, MailDeliveryError } from './mailer.mjs';
import { formatCredits, history as creditHistory } from './credits.mjs';
import { referralSettings, signupBonusMilli, signupBonusInTx, ensureCode, inviterByCode, rewardSignupInTx, referralSummary } from './referrals.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const PAGE = readFileSync(join(here, 'account.html'));

const SESSION_MS = 30 * 24 * 3600e3;
const CODE_MS = 10 * 60e3;
const CODE_COOLDOWN_MS = 60e3;
const CODE_DAILY_PER_EMAIL = 10;
const CODE_MAX_TRIES = 5;
const LOGIN_MAX_FAILS = 5;
const LOGIN_LOCK_MS = 15 * 60e3;
const SEND_HOURLY_PER_ADDRESS = 20;
// Version of terms.html / privacy.html that a new member agrees to (stored with the account).
// Change it together with the version line at the top of terms.html.
export const TERMS_VERSION = '2026-10-12';
const ADDRESS_GUESSES = 50; // password checks per address (IPv6: per /64), in progress or wrong ...
const ADDRESS_GUESS_WINDOW_MS = 10 * 60e3; // ... within 10 minutes
const MAX_BODY = 4096;
const NO_STORE = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' };
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
// Used when the email is unknown, so a wrong email takes about as long as a wrong password.
const DUMMY_HASH = hashPassword('not-a-real-password-' + randomBytes(8).toString('hex'));

class Fail extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const sha = (s) => createHash('sha256').update(String(s)).digest('hex');
const codeHash = (salt, code) => sha(salt + ':' + code);

function addMonths(ms, n) {
  const d = new Date(ms);
  d.setMonth(d.getMonth() + n);
  return d.getTime();
}

/** Removes one member's account data: the user row, login sessions, verification codes, credit
 *  balance and history. Anonymous statistics are not linked to accounts, so they are not touched. */
export function deleteUserRecords(db, user) {
  db.transaction(() => {
    db.run('DELETE FROM account_sessions WHERE user_id = ?', user.id);
    db.run('DELETE FROM account_codes WHERE target = ?', user.email);
    db.run('DELETE FROM credit_ledger WHERE user_id = ?', user.id);
    db.run('DELETE FROM credit_pending WHERE user_id = ?', user.id);
    db.run('DELETE FROM assistant_messages WHERE conv_id IN (SELECT id FROM assistant_conversations WHERE user_id = ?)', user.id);
    db.run('DELETE FROM assistant_conversations WHERE user_id = ?', user.id);
    db.run('DELETE FROM assistant_profiles WHERE user_id = ?', user.id);
    db.run('DELETE FROM class_points WHERE user_id = ?', user.id); // class lists + points (students' names)
    // Payment records stay (financial records) but no longer point to this person.
    db.run('UPDATE purchases SET user_id = NULL WHERE user_id = ?', user.id);
    db.run('UPDATE purchases SET rebate_user_id = NULL WHERE rebate_user_id = ?', user.id);
    db.run('UPDATE users SET referred_by = NULL WHERE referred_by = ?', user.id); // "who invited whom"
    db.run('DELETE FROM users WHERE id = ?', user.id);
  });
}

/** Email codes are only needed for 10 minutes (and 24 hours for the daily limit). Older rows are
 *  deleted, so the email of someone who asked for a code but never registered is not kept. */
export function cleanupCodes(db, nowMs = Date.now()) {
  db.run('DELETE FROM account_codes WHERE created_at < ?', nowMs - 2 * 24 * 3600e3);
}

/** Deletes accounts that have not logged in for 12 months (see the privacy policy).
 *  - Free account: 12 months after the last login (or after registration if never logged in).
 *  - Pro account: never while the membership is active. After it ends, the 12 months count from
 *    the later of the last login and the membership end date.
 *  - Any account with a REAL credit balance above 0: never (credits may have been paid for).
 *    Free credits (welcome bonus, invite rewards: FREE_CREDIT_KINDS) don't count. They are treated
 *    as spent first, so the real balance = min(balance, real credits ever received), where "real"
 *    means purchases, rebates and owner grants ('refund' only gives back a charge, so it is skipped).
 *  Returns how many accounts were deleted. */
export const FREE_CREDIT_KINDS = ['signup_bonus', 'welcome', 'referral'];
export function purgeInactiveAccounts(db, nowMs = Date.now()) {
  let removed = 0;
  const notReal = [...FREE_CREDIT_KINDS, 'refund'];
  const marks = notReal.map(() => '?').join(', ');
  for (const u of db.all('SELECT * FROM users')) {
    const proActive = u.plan === 'pro' && !!u.pro_until && u.pro_until > nowMs;
    if (proActive) continue;
    if (u.credits_milli > 0) {
      const realIn = db.get(`SELECT COALESCE(SUM(delta), 0) AS n FROM credit_ledger WHERE user_id = ? AND delta > 0 AND kind NOT IN (${marks})`, u.id, ...notReal).n;
      if (Math.min(u.credits_milli, realIn) > 0) continue;
    }
    const lastLogin = u.last_login_at || u.created_at;
    // pro_until stays set after Pro ends or is revoked, so the 12 months start at the end date.
    const ref = Math.max(lastLogin, u.pro_until || 0);
    if (addMonths(ref, 12) <= nowMs) {
      deleteUserRecords(db, u);
      removed++;
    }
  }
  return removed;
}

export function normalizeEmail(value) {
  const s = String(value || '').trim().toLowerCase();
  return s.length <= 254 && EMAIL_RE.test(s) ? s : null;
}

/** Country code is '+1' (US, 10 digits) or '+86' (China, 11 digits). Returns +1XXXXXXXXXX or +86XXXXXXXXXXX. */
export function normalizePhone(countryCode, digits) {
  const d = String(digits || '').replace(/\D/g, '');
  if (countryCode === '+1') {
    const n = d.length === 11 && d.startsWith('1') ? d.slice(1) : d;
    return /^[2-9]\d{9}$/.test(n) ? '+1' + n : null;
  }
  if (countryCode === '+86') return /^1[3-9]\d{9}$/.test(d) ? '+86' + d : null;
  return null;
}

/** At least 8 characters, with a letter and a digit. */
function passwordProblem(p) {
  if (typeof p !== 'string' || p.length < 8) return '密码至少 8 位 · Password must be at least 8 characters';
  if (p.length > 72) return '密码不能超过 72 位 · Password is too long';
  if (!/[A-Za-z]/.test(p) || !/\d/.test(p)) return '密码需要同时包含字母和数字 · Use letters and digits';
  return null;
}

function maskPhone(p) {
  if (!p) return null; // the phone number is optional
  return p.slice(0, -4).replace(/\d/g, '•') + p.slice(-4);
}

export function createAccounts({ db, config, mailer, send, readBody, clientAddr, log = console }) {
  const secure = !!config.secureCookie;
  // All limits live in memory and clean themselves up (see rate-limit.mjs).
  const emailLock = createLockout({ max: LOGIN_MAX_FAILS, windowMs: LOGIN_LOCK_MS, lockMs: LOGIN_LOCK_MS });
  // Password checks per address (IPv6: per /64). A correct password gives its count back, so this
  // mostly counts wrong guesses: it stops one network trying many different emails, while a
  // school where many teachers share one address is not affected by normal logins.
  const addressGuesses = createLimiter({ max: ADDRESS_GUESSES, windowMs: ADDRESS_GUESS_WINDOW_MS });
  const sendLimit = createLimiter({ max: SEND_HOURLY_PER_ADDRESS, windowMs: 3600e3 });
  const registerLimit = createLimiter({ max: 30, windowMs: 3600e3 }); // register attempts per address
  const referralRules = referralSettings(config); // throws at start-up if config.json has bad values
  // Invite rewards: one rewarded invited registration per address (IPv6: /64) per 24 hours.
  // Memory only (no addresses are stored); a restart just resets it.
  const referralAddress = createLimiter({ max: 1, windowMs: 24 * 3600e3 });
  // Welcome bonus (config.json "signupBonus", default 1 credit, "0" = off): the same one-per-address-per-24h rule,
  // counted separately so it stacks with the invite reward. Memory only, like the limiter above.
  const signupBonus = signupBonusMilli(config);
  const bonusAddress = createLimiter({ max: 1, windowMs: 24 * 3600e3 });

  const now = () => Date.now();

  function json(res, status, obj, extra) {
    send(res, status, JSON.stringify(obj), { ...NO_STORE, 'content-type': 'application/json; charset=utf-8', ...(extra || {}) });
  }
  function empty(res, status, extra) {
    send(res, status, '', { ...NO_STORE, ...(extra || {}) });
  }
  function cookieOf(req, name) {
    const m = String(req.headers.cookie || '').match(new RegExp('(?:^|;\\s*)' + name + '=([^;]+)'));
    return m ? m[1] : '';
  }
  function sessionCookie(token, maxAgeSeconds) {
    return 'ck_member=' + token + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + maxAgeSeconds + (secure ? '; Secure' : '');
  }

  function isPro(user) {
    return !!user && user.plan === 'pro' && !!user.pro_until && user.pro_until > now();
  }
  function userFromRequest(req) {
    const token = cookieOf(req, 'ck_member');
    if (!token) return null;
    return db.get(
      'SELECT u.* FROM account_sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?',
      sha(token), now()
    ) || null;
  }
  function publicUser(user) {
    const pro = isPro(user);
    return {
      email: user.email, phone: maskPhone(user.phone), plan: pro ? 'pro' : 'free', proUntil: pro ? user.pro_until : null,
      credits: formatCredits(user.credits_milli || 0),
    };
  }

  function startSession(res, userId) {
    const token = randomBytes(32).toString('hex');
    db.run('DELETE FROM account_sessions WHERE expires_at <= ?', now());
    db.run('INSERT INTO account_sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)', sha(token), userId, now() + SESSION_MS);
    return sessionCookie(token, Math.floor(SESSION_MS / 1000));
  }

  function rateLimitSend(req) {
    if (!sendLimit.take(addressKey(clientAddr(req)))) throw new Fail(429, '请求太频繁，请稍后再试');
  }

  /** Checks a password with every limit applied. Resolves true/false; throws Fail (429/503).
   *  The attempt is counted BEFORE the slow check, so parallel guesses cannot slip past the lock. */
  async function tryPassword(req, lockKey, password, storedHash) {
    const addr = addressKey(clientAddr(req));
    if (!addressGuesses.take(addr)) throw new Fail(429, '这个网络的尝试次数过多，请稍后再试 · Too many attempts from this network');
    if (!emailLock.reserve(lockKey)) {
      addressGuesses.give(addr);
      throw new Fail(429, '尝试次数过多，请 15 分钟后再试 · Too many attempts');
    }
    let ok;
    try {
      ok = await checkPassword(String(password || ''), storedHash);
    } catch (e) {
      addressGuesses.give(addr);
      emailLock.undo(lockKey);
      throw e; // PasswordBusy -> 503 in handle()
    }
    if (ok === true) {
      emailLock.success(lockKey);
      addressGuesses.give(addr);
      return true;
    }
    await new Promise(r => setTimeout(r, 400)); // slow down guessing
    return false;
  }

  /** Creates a 6-digit code for an email and stores only its salted hash. */
  function issueCode(email, purpose) {
    const last = db.get('SELECT created_at FROM account_codes WHERE target = ? AND purpose = ? ORDER BY id DESC LIMIT 1', email, purpose);
    if (last && now() - last.created_at < CODE_COOLDOWN_MS) throw new Fail(429, '请等 1 分钟后再获取验证码');
    const day = db.get('SELECT COUNT(*) AS n FROM account_codes WHERE target = ? AND created_at > ?', email, now() - 24 * 3600e3).n;
    if (day >= CODE_DAILY_PER_EMAIL) throw new Fail(429, '今天获取验证码的次数已用完，明天再试');
    const code = String(randomInt(0, 1000000)).padStart(6, '0');
    const salt = randomBytes(8).toString('hex');
    const inserted = db.run(
      'INSERT INTO account_codes (target, purpose, code_hash, salt, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
      email, purpose, codeHash(salt, code), salt, now(), now() + CODE_MS
    );
    return { code, id: Number(inserted.lastInsertRowid) };
  }

  function checkCode(email, purpose, code) {
    const row = db.get(
      'SELECT * FROM account_codes WHERE target = ? AND purpose = ? AND used = 0 AND expires_at > ? ORDER BY id DESC LIMIT 1',
      email, purpose, now()
    );
    if (!row || row.attempts >= CODE_MAX_TRIES) return false;
    db.run('UPDATE account_codes SET attempts = attempts + 1 WHERE id = ?', row.id);
    const given = Buffer.from(codeHash(row.salt, String(code || '').trim()));
    const ok = timingSafeEqual(given, Buffer.from(row.code_hash));
    if (ok) db.run('UPDATE account_codes SET used = 1 WHERE id = ?', row.id);
    return ok ? row.id : false; // the code's id (truthy) when correct
  }

  /** Hashes a new password after a correct code. If the server is too busy to hash it right now,
   *  the code is made usable again, so the teacher can simply retry. */
  async function hashAfterCode(codeId, password) {
    try {
      return await hashPasswordAsync(password);
    } catch (e) {
      if (e instanceof PasswordBusy) db.run('UPDATE account_codes SET used = 0 WHERE id = ?', codeId);
      throw e;
    }
  }

  async function sendCode(email, purpose, subject, purposeText) {
    const { code, id } = issueCode(email, purpose);
    try {
      await mailer.send(email, subject,
        `你的验证码是 ${code}，10 分钟内有效。\nYour code is ${code}. It expires in 10 minutes.\n\n` +
        `如果不是你本人操作（${purposeText}），请忽略这封邮件。`);
    } catch (e) {
      // Keep the attempt for cooldown/daily limits, but never accept a failed delivery's code.
      db.run('UPDATE account_codes SET used = 1 WHERE id = ?', id);
      if (e instanceof MailNotConfigured || e instanceof MailDeliveryError) throw new Fail(503, e.message);
      throw e;
    }
  }

  async function body(req) {
    if (!String(req.headers['content-type'] || '').startsWith('application/json')) throw new Fail(415, '请求格式不对');
    let b;
    try {
      b = JSON.parse(await readBody(req, MAX_BODY));
    } catch (e) {
      throw new Fail(400, '请求内容不对');
    }
    if (!b || typeof b !== 'object' || Array.isArray(b)) throw new Fail(400, '请求内容不对');
    return b;
  }

  async function registerSendCode(req, res) {
    rateLimitSend(req);
    const b = await body(req);
    const email = normalizeEmail(b.email);
    if (!email) throw new Fail(400, '邮箱格式不对 · Invalid email');
    if (db.get('SELECT id FROM users WHERE email = ?', email)) throw new Fail(409, '这个邮箱已注册，请直接登录 · Already registered');
    await sendCode(email, 'register', '注册验证码 · ClassKit', '注册账号');
    empty(res, 204);
  }

  async function register(req, res) {
    const b = await body(req);
    const email = normalizeEmail(b.email);
    if (!email) throw new Fail(400, '邮箱格式不对 · Invalid email');
    // Phone is optional: empty means "not given"; anything else must be a valid number.
    const phoneGiven = String(b.phone || '').replace(/\D/g, '') !== '';
    const phone = phoneGiven ? normalizePhone(b.countryCode, b.phone) : null;
    if (phoneGiven && !phone) throw new Fail(400, '手机号不对（美国 +1 为 10 位，中国 +86 为 11 位），也可以不填 · Invalid phone (optional)');
    const problem = passwordProblem(b.password);
    if (problem) throw new Fail(400, problem);
    // One tick box: adult teacher + agrees to the Terms of Service and the Privacy Policy.
    if (b.agree !== true) throw new Fail(400, '请勾选：我是成年老师，并同意服务条款和隐私说明 · Please agree to the Terms and Privacy Policy');
    // The code is checked BEFORE looking for an existing email or phone, so this form cannot be
    // used to find out which phone numbers are registered.
    if (!registerLimit.take(addressKey(clientAddr(req)))) throw new Fail(429, '请求太频繁，请稍后再试 · Too many attempts');
    const codeId = checkCode(email, 'register', b.code);
    if (!codeId) throw new Fail(400, '验证码不对或已过期 · Wrong or expired code');
    if (db.get('SELECT id FROM users WHERE email = ?', email)) throw new Fail(409, '这个邮箱已注册，请直接登录 · Already registered');
    if (phone && db.get('SELECT id FROM users WHERE phone = ?', phone)) {
      db.run('UPDATE account_codes SET used = 0 WHERE id = ?', codeId); // let them fix the phone and retry
      throw new Fail(409, '这个手机号已注册 · Phone already used');
    }

    const passwordHash = await hashAfterCode(codeId, b.password);
    // Invite link (?ref=CODE): reward both sides, unless an anti-abuse rule says no.
    const inviter = b.ref ? inviterByCode(db, b.ref) : null;
    let referral = b.ref ? 'invalid' : undefined;
    let id;
    try {
      db.transaction(() => {
        const r = db.run(
          'INSERT INTO users (created_at, email, phone, password_hash, plan, last_login_at, terms_version, terms_accepted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          now(), email, phone, passwordHash, 'free', now(), TERMS_VERSION, now()
        );
        id = Number(r.lastInsertRowid);
        ensureCode(db, id);
        if (signupBonus > 0) signupBonusInTx(db, signupBonus, { userId: id, addressAllowed: bonusAddress.take(addressKey(clientAddr(req))) });
        if (inviter) {
          // Only the first invited registration per network address in 24 h is rewarded.
          const addressAllowed = referralAddress.take(addressKey(clientAddr(req)));
          referral = rewardSignupInTx(db, referralRules, { inviterId: inviter.id, inviteeId: id, addressAllowed });
        }
      });
    } catch (e) {
      if (/UNIQUE/i.test(String(e && e.message))) throw new Fail(409, '这个邮箱或手机号已注册 · Already registered');
      throw e;
    }
    const user = db.get('SELECT * FROM users WHERE id = ?', id);
    const cookie = startSession(res, id);
    json(res, 201, { ...publicUser(user), referral }, { 'set-cookie': cookie });
  }

  /** Invite link, how many friends joined, and what it earned. */
  function referral(req, res) {
    const user = userFromRequest(req);
    if (!user) return json(res, 401, { error: '还没有登录 · Not logged in' });
    const s = referralSummary(db, user.id);
    json(res, 200, {
      code: s.code,
      link: '/account?ref=' + s.code,
      invited: s.invited,
      rewarded: s.rewarded,
      earned: formatCredits(s.earnedMilli),
      rules: {
        inviterReward: formatCredits(referralRules.inviterReward),
        inviteeReward: formatCredits(referralRules.inviteeReward),
        rebatePercent: referralRules.rebatePercent,
        monthlyLimit: referralRules.monthlyLimit,
      },
    });
  }

  async function login(req, res) {
    const b = await body(req);
    const email = normalizeEmail(b.email) || '';
    let user = email ? db.get('SELECT * FROM users WHERE email = ?', email) : null;
    // An unknown email still runs a full password check (on DUMMY_HASH), so it takes as long.
    const passOk = await tryPassword(req, email, b.password, user ? user.password_hash : DUMMY_HASH);
    if (!(passOk === true && user)) throw new Fail(401, '邮箱或密码不对 · Wrong email or password');
    user = db.get('SELECT * FROM users WHERE id = ?', user.id); // fresh row: the check took a while
    if (!user) throw new Fail(401, '邮箱或密码不对 · Wrong email or password');
    db.run('UPDATE users SET last_login_at = ? WHERE id = ?', now(), user.id);
    const cookie = startSession(res, user.id);
    json(res, 200, publicUser(user), { 'set-cookie': cookie });
  }

  async function resetSendCode(req, res) {
    rateLimitSend(req);
    const b = await body(req);
    const email = normalizeEmail(b.email);
    // Same reply whether or not the account exists, so the form cannot be used to find members.
    if (email && db.get('SELECT id FROM users WHERE email = ?', email)) {
      await sendCode(email, 'reset', '重置密码验证码 · ClassKit', '重置密码');
    }
    empty(res, 204);
  }

  async function reset(req, res) {
    const b = await body(req);
    const email = normalizeEmail(b.email);
    const problem = passwordProblem(b.password);
    if (problem) throw new Fail(400, problem);
    const user = email ? db.get('SELECT * FROM users WHERE email = ?', email) : null;
    const codeId = user ? checkCode(email, 'reset', b.code) : false;
    if (!codeId) throw new Fail(400, '验证码不对或已过期 · Wrong or expired code');
    const passwordHash = await hashAfterCode(codeId, b.password);
    db.transaction(() => {
      db.run('UPDATE users SET password_hash = ? WHERE id = ?', passwordHash, user.id);
      db.run('DELETE FROM account_sessions WHERE user_id = ?', user.id); // log out everywhere
    });
    emailLock.success(email);
    empty(res, 204);
  }

  function me(req, res) {
    const user = userFromRequest(req);
    if (!user) return json(res, 401, { error: '还没有登录 · Not logged in' });
    json(res, 200, publicUser(user));
  }

  /** Credit balance and the 20 most recent changes. */
  function credits(req, res) {
    const user = userFromRequest(req);
    if (!user) return json(res, 401, { error: '还没有登录 · Not logged in' });
    json(res, 200, {
      balance: formatCredits(user.credits_milli || 0),
      history: creditHistory(db, user.id, 20).map(h => ({
        ts: h.ts, kind: h.kind, note: h.note, delta: formatCredits(h.delta), balance: formatCredits(h.balance),
      })),
    });
  }

  /** Account deletion requested by the logged-in member. Needs the password again. Cannot be undone. */
  async function deleteOwnAccount(req, res) {
    const user = userFromRequest(req);
    if (!user) throw new Fail(401, '还没有登录 · Not logged in');
    const b = await body(req);
    if (b.confirm !== true) throw new Fail(400, '请先勾选确认 · Please confirm first');
    const passOk = await tryPassword(req, user.email, b.password, user.password_hash);
    if (passOk !== true) throw new Fail(401, '密码不对，无法注销 · Wrong password');
    deleteUserRecords(db, user);
    empty(res, 204, { 'set-cookie': sessionCookie('', 0) });
  }

  function logout(req, res) {
    const token = cookieOf(req, 'ck_member');
    if (token) db.run('DELETE FROM account_sessions WHERE token_hash = ?', sha(token));
    empty(res, 204, { 'set-cookie': sessionCookie('', 0) });
  }

  const ROUTES = {
    'POST /api/account/register/send-code': registerSendCode,
    'POST /api/account/register': register,
    'POST /api/account/login': login,
    'POST /api/account/logout': logout,
    'POST /api/account/delete': deleteOwnAccount,
    'GET /api/account/me': me,
    'GET /api/account/credits': credits,
    'GET /api/account/referral': referral,
    'POST /api/account/reset/send-code': resetSendCode,
    'POST /api/account/reset': reset,
  };

  async function handle(req, res, url) {
    if (url.pathname === '/account' && req.method === 'GET') {
      return send(res, 200, PAGE, { ...NO_STORE, 'content-type': 'text/html; charset=utf-8' });
    }
    const fn = ROUTES[req.method + ' ' + url.pathname];
    if (!fn) return send(res, 404, 'Not found', { 'content-type': 'text/plain' });
    try {
      await fn(req, res);
    } catch (e) {
      if (e instanceof Fail) return json(res, e.status, { error: e.message });
      if (e instanceof PasswordBusy) return json(res, 503, { error: '现在登录的人很多，请过几秒再试 · Busy, please try again in a few seconds' }, { 'retry-after': '5' });
      log.error('[account] ' + (e && e.stack ? e.stack : e));
      json(res, 500, { error: '服务器出错，请稍后再试' });
    }
  }

  return {
    handle,
    /** The logged-in member (database row) or null. Used by the image workbench. */
    userFromRequest,
    /** True if this member has an active Pro membership. */
    isPro,
  };
}
