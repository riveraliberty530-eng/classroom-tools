// End-to-end test of accounts + image workbench against a FAKE image API on localhost.
// No real API is called and nothing is paid for. Uses its own files under dev/data/ (git-ignored).
//   node dev/workbench-account-test.mjs
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { hashPassword } from '../server/auth.mjs';
import { TERMS_VERSION } from '../server/accounts.mjs';

const DATA = resolve('dev/data');
const DB = resolve(DATA, 'wb-test.db');
const CFG = resolve(DATA, 'wb-test-config.json');
const PORT = 8791;
mkdirSync(DATA, { recursive: true });
for (const f of [DB, DB + '-wal', DB + '-shm']) rmSync(f, { force: true });

// ---- fake upstream: answers like an OpenAI-compatible image API with a tiny PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const upstreamCalls = [];
const upstream = http.createServer((req, res) => {
  let size = 0;
  req.on('data', c => (size += c.length));
  req.on('end', () => {
    upstreamCalls.push({ url: req.url, auth: req.headers.authorization, type: req.headers['content-type'], accept: req.headers.accept, size });
    if (req.headers.authorization !== 'Bearer test-key-123') { res.writeHead(401); return res.end('bad key test-key-123'); }
    // Failover tests: the base_url path decides how this fake upstream answers.
    if (req.url.startsWith('/e503/')) { res.writeHead(503); return res.end('overloaded'); }
    if (req.url.startsWith('/e400/')) { res.writeHead(400); return res.end('{"error":"prompt rejected"}'); }
    const reply = () => {
      if (req.headers.accept === 'text/event-stream') {
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.write('data: ' + JSON.stringify({ type: 'image_generation.partial_image', b64_json: 'preview' }) + '\n\n');
        return res.end('data: ' + JSON.stringify({ type: 'image_generation.completed', b64_json: PNG.toString('base64') }) + '\n\n');
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ data: [{ b64_json: PNG.toString('base64') }] }));
    };
    if (req.url.startsWith('/slow/')) setTimeout(reply, 800); else reply(); // '/slow/': for "in progress" limits
  });
});
await new Promise(r => upstream.listen(0, '127.0.0.1', r));
const up = `http://127.0.0.1:${upstream.address().port}`;
writeFileSync(resolve(DATA, 'wb-test-grok.json'), JSON.stringify({ base_url: up, api_key: 'test-key-123' }));
writeFileSync(resolve(DATA, 'wb-test-gpt.json'), JSON.stringify({ base_url: up, api_key: 'test-key-123' }));
const ADMIN_PASSWORD = 'owner-pass-2026';
const ADMIN = { adminUser: 'owner', passwordHash: hashPassword(ADMIN_PASSWORD) };
writeFileSync(CFG, JSON.stringify({
  host: '127.0.0.1', port: PORT, siteDir: resolve('.'), dataFile: DB, secureCookie: false, trustProxy: false,
  tzOffsetHours: -5, mail: { provider: 'log' }, ...ADMIN, referral: { creditsPerUSD: '10' },
  workbench: { grokConfigFile: resolve(DATA, 'wb-test-grok.json'), pro: [{ keyFile: resolve(DATA, 'wb-test-gpt.json'), stream: true }], basicCost: '0.1', proCost: '0.12' }
}));

// ---- server process
let log = '';
let server;
async function startServer() {
  server = spawn(process.execPath, ['--no-warnings', 'server/node-server.mjs'], { env: { ...process.env, CK_CONFIG: CFG } });
  server.stdout.on('data', d => (log += d));
  server.stderr.on('data', d => (log += d));
  for (let i = 0; i < 50; i++) {
    try { await fetch(`http://127.0.0.1:${PORT}/account`); return; } catch { await new Promise(r => setTimeout(r, 100)); }
  }
  throw new Error('server did not start\n' + log);
}
async function stopServer() {
  server.kill();
  await new Promise(r => server.on('exit', r));
}

const base = `http://127.0.0.1:${PORT}`;
async function call(method, path, body, cookie) {
  const headers = {};
  if (body) headers['content-type'] = 'application/json';
  if (cookie) headers.cookie = cookie;
  const r = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let j = null;
  try { j = JSON.parse(text); } catch {}
  const set = r.headers.get('set-cookie');
  return { status: r.status, j, text, cookie: set ? set.split(';')[0] : null };
}
function lastCode(email) {
  const re = new RegExp(`to=${email.replace(/[.@+]/g, '\\$&')}[^\\n]*\\n你的验证码是 (\\d{6})`, 'g');
  let m, code = null;
  while ((m = re.exec(log))) code = m[1];
  return code;
}
async function register(email, phone) {
  assert.equal((await call('POST', '/api/account/register/send-code', { email })).status, 204);
  const code = lastCode(email);
  assert.ok(code, 'code printed in dev log');
  const r = await call('POST', '/api/account/register', { email, code, countryCode: '+1', phone, password: 'abc12345', agree: true });
  assert.equal(r.status, 201, r.text);
  // The welcome bonus (server restarts reset its per-address limit) is taken back, so balances below stay exact.
  if (r.j.credits !== '0') admin('remove', email, r.j.credits, 'test: undo welcome bonus');
  return r.cookie;
}
// Owner tool: add / remove credits (throws if the tool exits with an error)
const admin = (...args) => execFileSync(process.execPath, ['--no-warnings', 'server/credits-admin.mjs', ...args], { env: { ...process.env, CK_CONFIG: CFG }, stdio: 'pipe' });
const credits = async (cookie) => (await call('GET', '/api/account/me', null, cookie)).j.credits;
const gen = (cookie, model = 'basic', extra = {}) =>
  call('POST', '/api/workbench/generate', { model, mode: 'text', prompt: '水循环示意图', aspect: '16:9', ...extra }, cookie);

let passed = 0;
const ok = (label) => { passed++; console.log('  ✓ ' + label); };

try {
  await startServer();

  // 1. Not logged in
  let r = await call('GET', '/api/workbench/info');
  assert.equal(r.j.loggedIn, false); assert.equal(r.j.balance, null);
  ok('info: anonymous is not logged in');
  r = await gen(null);
  assert.equal(r.status, 401); assert.equal(upstreamCalls.length, 0);
  ok('generate without login → 401, upstream not called');

  // 2. Registration needs "I am an adult teacher and agree to the Terms and Privacy Policy"
  await call('POST', '/api/account/register/send-code', { email: 'a@t.test' });
  r = await call('POST', '/api/account/register', { email: 'a@t.test', code: lastCode('a@t.test'), countryCode: '+1', phone: '2125550101', password: 'abc12345' });
  assert.equal(r.status, 400); assert.match(r.j.error, /服务条款/);
  r = await call('POST', '/api/account/register', { email: 'a@t.test', code: lastCode('a@t.test'), countryCode: '+1', phone: '2125550101', password: 'abc12345', adult: true });
  assert.equal(r.status, 400, 'the old field alone is not enough');
  ok('register without agreeing to the Terms → 400');
  // the code was not used up by the failed attempt (the agree check happens before the code check)
  r = await call('POST', '/api/account/register', { email: 'a@t.test', code: lastCode('a@t.test'), countryCode: '+1', phone: '2125550101', password: 'abc12345', agree: true });
  assert.equal(r.status, 201, r.text);
  const userA = r.cookie;
  ok('register with agreement → 201');

  // Welcome bonus: the first new account from this network address gets 1 credit (ledger kind signup_bonus) ...
  assert.equal(r.j.credits, '1');
  r = await call('GET', '/api/account/credits', null, userA);
  assert.equal(r.j.history.length, 1); assert.equal(r.j.history[0].kind, 'signup_bonus'); assert.equal(r.j.history[0].delta, '1');
  // ... and it is taken back here, so the rest of this test keeps working with exact balances.
  admin('remove', 'a@t.test', '1', 'test: undo welcome bonus');
  assert.equal(await credits(userA), '0');
  ok('welcome bonus: first account from an address gets 1 credit (signup_bonus in the history)');

  // Phone is optional; a given phone must still be valid
  await call('POST', '/api/account/register/send-code', { email: 'nophone@t.test' });
  r = await call('POST', '/api/account/register', { email: 'nophone@t.test', code: lastCode('nophone@t.test'), countryCode: '+1', phone: '12', password: 'abc12345', agree: true });
  assert.equal(r.status, 400, 'invalid phone');
  r = await call('POST', '/api/account/register', { email: 'nophone@t.test', code: lastCode('nophone@t.test'), countryCode: '+1', phone: '', password: 'abc12345', agree: true });
  assert.equal(r.status, 201, r.text); assert.equal(r.j.phone, null);
  assert.equal(r.j.credits, '0', 'welcome bonus: a second new account from the same address within 24 h gets nothing');
  await call('POST', '/api/account/register/send-code', { email: 'nophone2@t.test' });
  r = await call('POST', '/api/account/register', { email: 'nophone2@t.test', code: lastCode('nophone2@t.test'), password: 'abc12345', agree: true });
  assert.equal(r.status, 201, 'a second account without a phone (empty phones do not clash)');
  {
    const check = new DatabaseSync(DB, { readOnly: true });
    const row = check.prepare("SELECT phone, terms_version, terms_accepted_at FROM users WHERE email = 'nophone@t.test'").get();
    check.close();
    assert.equal(row.phone, null); assert.equal(row.terms_version, TERMS_VERSION); assert.ok(row.terms_accepted_at > 0);
  }
  ok('phone optional (two accounts without phone), invalid phone → 400; terms version + time stored');

  // 2b. Password checks (async + queue): a wrong password must never log in
  const login = (email, password) => call('POST', '/api/account/login', { email, password });
  r = await login('a@t.test', 'wrong-pass-1');
  assert.equal(r.status, 401); assert.equal(r.cookie, null);
  r = await login('nobody@t.test', 'abc12345');
  assert.equal(r.status, 401);
  r = await login('a@t.test', 'abc12345');
  assert.equal(r.status, 200); assert.ok(r.cookie);
  ok('login: wrong password → 401, unknown email → 401, right password → 200');

  // The register form must not reveal which phones / emails are registered (code is checked first)
  const probe = (email, phone) => call('POST', '/api/account/register', { email, code: '000000', countryCode: '+1', phone, password: 'abc12345', agree: true });
  assert.equal((await probe('new-person@t.test', '2125550101')).status, 400, 'registered phone + wrong code → same 400');
  assert.equal((await probe('a@t.test', '2125550199')).status, 400, 'registered email + wrong code → same 400');
  assert.equal((await probe('new-person@t.test', '2125550198')).status, 400);
  r = await fetch(base + '/api/account/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: 'null' });
  assert.equal(r.status, 400);
  ok('register: registered phone/email not revealed without the code; body "null" → 400');

  // 2c. Invite friends: link, rewards, anti-abuse, rebate on payment
  r = await call('GET', '/api/account/referral', null, userA);
  assert.equal(r.status, 200); assert.match(r.j.code, /^[A-Z2-9]{8}$/); assert.equal(r.j.link, '/account?ref=' + r.j.code);
  assert.deepEqual(r.j.rules, { inviterReward: '1', inviteeReward: '0.5', rebatePercent: 10, monthlyLimit: 20 });
  const inviteCode = r.j.code;
  const regWith = async (email, ref) => {
    await call('POST', '/api/account/register/send-code', { email });
    return call('POST', '/api/account/register', { email, code: lastCode(email), password: 'abc12345', agree: true, ref });
  };
  r = await regWith('friend1@t.test', inviteCode.toLowerCase());
  assert.equal(r.status, 201, r.text); assert.equal(r.j.referral, 'rewarded'); assert.equal(r.j.credits, '0.5');
  const friend1 = r.cookie;
  assert.equal(await credits(userA), '1');
  r = await regWith('friend2@t.test', inviteCode); // same address (127.0.0.1) within 24 h
  assert.equal(r.status, 201); assert.equal(r.j.referral, 'limit'); assert.equal(r.j.credits, '0');
  assert.equal(await credits(userA), '1', 'no second reward from the same network');
  r = await regWith('friend3@t.test', 'WRONGCODE');
  assert.equal(r.status, 201); assert.equal(r.j.referral, 'invalid');
  r = await call('GET', '/api/account/referral', null, userA);
  assert.equal(r.j.invited, 2); assert.equal(r.j.rewarded, 1); assert.equal(r.j.earned, '1');
  ok('invite link: inviter +1, friend +0.5; same network again → no reward; bad code → registered without reward');

  // The friend pays $10 for 100 credits (booked by the owner) → inviter gets 10% = $1 = 10 credits
  const out = execFileSync(process.execPath, ['--no-warnings', 'server/credits-admin.mjs', 'purchase', 'friend1@t.test', '10.00', '100', 'ZELLE-0001'], { env: { ...process.env, CK_CONFIG: CFG }, encoding: 'utf8' });
  assert.match(out, /rebate: 10 credits to the inviter a@t\.test/);
  assert.equal(await credits(friend1), '100.5');
  assert.equal(await credits(userA), '11');
  assert.throws(() => admin('purchase', 'friend1@t.test', '10.00', '100', 'ZELLE-0001'), 'same order twice is refused');
  r = await call('GET', '/api/account/credits', null, userA);
  assert.equal(r.j.history[0].kind, 'rebate'); assert.equal(r.j.history[0].delta, '10');
  // Refund approved by the owner: credits and rebate taken back
  admin('reverse', 'ZELLE-0001');
  assert.equal(await credits(friend1), '0.5');
  assert.equal(await credits(userA), '1');
  ok('payment booked by the owner → 10% rebate as credits; duplicate order refused; reverse takes both back');
  admin('remove', 'a@t.test', '1'); // the tests below expect user A to start with 0 credits

  // 20 wrong guesses at the same moment: the lock must still stop them after 5
  const victim = await register('v@t.test', '2125550109');
  assert.ok(victim);
  const guesses = await Promise.all(Array.from({ length: 20 }, (_, i) => login('v@t.test', 'guess-' + i + 'x9')));
  const wrong = guesses.filter(x => x.status === 401).length;
  assert.ok(wrong <= 5, `at most 5 checked, got ${wrong}`);
  assert.ok(guesses.every(x => x.status === 401 || x.status === 429), guesses.map(x => x.status).join(','));
  assert.equal((await login('v@t.test', 'abc12345')).status, 429, 'locked even for the right password');
  ok(`20 parallel wrong guesses → only ${wrong} checked, the rest 429; account locked`);

  // Owner dashboard: wrong password refused; numbers come from the separate stats thread
  const adminLogin = (pw) => fetch(base + '/admin/login', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'user=owner&password=' + encodeURIComponent(pw) });
  assert.equal((await adminLogin('wrong-owner-pass')).status, 401);
  const ar = await adminLogin(ADMIN_PASSWORD);
  assert.equal(ar.status, 303);
  const adminCookie = ar.headers.get('set-cookie').split(';')[0];
  await fetch(base + '/api/collect', { method: 'POST', body: JSON.stringify({ aid: 'visitor-0001', sid: 'session-0001', v: '0.3', lang: 'en', ev: [{ e: 'page_view', p: { page: 'timer' } }] }) });
  r = await call('GET', '/api/stats?range=7', null, adminCookie);
  assert.equal(r.status, 200, r.text); assert.equal(r.j.totals.views, 1); assert.equal(r.j.visitors.total, 1);
  ok('admin: wrong password → 401; dashboard data via the stats worker thread works');

  // 3. No free allowance: a new member has 0 credits
  r = await call('GET', '/api/workbench/info', null, userA);
  assert.equal(r.j.balance, '0'); assert.deepEqual(r.j.prices, { basic: '0.1', pro: '0.12' });
  const callsBefore = upstreamCalls.length;
  r = await gen(userA);
  assert.equal(r.status, 402); assert.match(r.j.error, /点数不足/); assert.equal(upstreamCalls.length, callsBefore);
  ok('new member has 0 credits → 402, upstream not called');

  // 4. Owner adds credits; each basic image costs 0.1
  assert.throws(() => admin('add', 'a@t.test', '0.0001'), 'more than 3 decimals is refused');
  assert.throws(() => admin('add', 'a@t.test', '-5'), 'negative is refused');
  admin('add', 'a@t.test', '0.25', 'test top-up');
  r = await gen(userA);
  assert.equal(r.status, 200, r.text); assert.equal(r.j.mime, 'image/png'); assert.match(r.j.image, /^data:image\/png;base64,/);
  assert.equal(r.j.cost, '0.1'); assert.equal(r.j.balance, '0.15');
  assert.equal(upstreamCalls.at(-1).url, '/v1/images/generations');
  ok('basic image costs 0.1 (0.25 → 0.15), exact decimals; bad amounts refused');
  r = await gen(userA, 'pro');
  assert.equal(r.status, 403);
  ok('free member: Pro model → 403 (Pro membership still needed)');
  assert.equal((await gen(userA)).j.balance, '0.05');
  assert.equal((await gen(userA)).status, 402);
  ok('balance 0.05 < 0.1 → 402');

  // 5. Balance is in the database: survives a restart
  await stopServer(); await startServer();
  assert.equal(await credits(userA), '0.05');
  ok('balance still 0.05 after server restart');

  // 6. Pro member: Pro image costs 0.12
  execFileSync(process.execPath, ['--no-warnings', 'server/grant-pro.mjs', 'grant', 'a@t.test', '30'], { env: { ...process.env, CK_CONFIG: CFG } });
  admin('add', 'a@t.test', '0.12');
  r = await gen(userA, 'pro');
  assert.equal(r.status, 200, r.text); assert.equal(r.j.cost, '0.12'); assert.equal(r.j.balance, '0.05');
  assert.equal(upstreamCalls.at(-1).accept, 'text/event-stream');
  assert.equal(r.j.image, 'data:image/png;base64,' + PNG.toString('base64'));
  assert.equal((await gen(userA, 'pro')).status, 402);
  ok('Pro member: Pro image costs 0.12 (0.17 → 0.05)');

  // 7. Credit history
  r = await call('GET', '/api/account/credits', null, userA);
  assert.deepEqual(r.j.history.slice(0, 5).map(h => h.kind + ' ' + h.delta), ['spend -0.12', 'grant 0.12', 'spend -0.1', 'spend -0.1', 'grant 0.25']);
  assert.equal(r.j.history[0].balance, '0.05');
  ok('credit history lists every change with the balance after it');

  // 8. Image-to-image sends multipart to /images/edits; a bad upload is not charged
  execFileSync(process.execPath, ['--no-warnings', 'server/grant-pro.mjs', 'revoke', 'a@t.test'], { env: { ...process.env, CK_CONFIG: CFG } });
  const userB = await register('b@t.test', '2125550102');
  admin('add', 'b@t.test', '1');
  r = await gen(userB, 'basic', { mode: 'image', image: 'data:image/png;base64,' + PNG.toString('base64') });
  assert.equal(r.status, 200, r.text);
  assert.equal(upstreamCalls.at(-1).url, '/v1/images/edits'); assert.match(upstreamCalls.at(-1).type, /multipart\/form-data/);
  r = await gen(userB, 'basic', { mode: 'image', image: 'data:image/gif;base64,AAAA' });
  assert.equal(r.status, 400);
  assert.equal(await credits(userB), '0.9');
  ok('image-to-image: multipart to /images/edits; bad image → 400 and not charged');

  // 9. Many clicks at once cannot overspend
  const userD = await register('d@t.test', '2125550104');
  admin('add', 'd@t.test', '0.1');
  const results = await Promise.all([gen(userD), gen(userD), gen(userD), gen(userD)]);
  assert.equal(results.filter(x => x.status === 200).length, 1);
  // the others: 402 (not enough credits) or 429 (already 2 images in progress for this member)
  assert.ok(results.every(x => [200, 402, 429].includes(x.status)), results.map(x => x.status).join(','));
  assert.equal(await credits(userD), '0');
  ok('4 clicks at once with 0.1 credits → exactly 1 image, balance 0');

  // 10. Upstream error: short message, key hidden, credits given back
  writeFileSync(resolve(DATA, 'wb-test-grok.json'), JSON.stringify({ base_url: up, api_key: 'wrong-key-999' }));
  await stopServer(); await startServer();
  const userC = await register('c@t.test', '2125550103');
  admin('add', 'c@t.test', '1');
  r = await gen(userC);
  assert.equal(r.status, 502); assert.match(r.j.error, /点数已退回/); assert.doesNotMatch(r.text, /test-key|wrong-key|HTTP 401/);
  assert.doesNotMatch(log, /wrong-key-999/);
  r = await call('GET', '/api/account/credits', null, userC);
  assert.equal(r.j.balance, '1');
  assert.deepEqual(r.j.history.map(h => h.kind).slice(0, 2), ['refund', 'spend']);
  ok('upstream error → 502, credits refunded (spend + refund in history), key not leaked');

  // 11. Account deletion: wrong passwords are limited, correct one deletes the credit history too
  for (let i = 0; i < 5; i++) assert.equal((await call('POST', '/api/account/delete', { password: 'wrong999x', confirm: true }, userC)).status, 401);
  r = await call('POST', '/api/account/delete', { password: 'abc12345', confirm: true }, userC);
  assert.equal(r.status, 429);
  ok('delete account: 5 wrong passwords → locked (429) even with the right one');
  r = await call('POST', '/api/account/delete', { password: 'abc12345', confirm: true }, userB);
  assert.equal(r.status, 204);
  await stopServer();
  const db = new DatabaseSync(DB, { readOnly: true });
  const bLeft = db.prepare("SELECT COUNT(*) AS n FROM users WHERE email = 'b@t.test'").get().n;
  const ledgerUsers = db.prepare('SELECT DISTINCT user_id FROM credit_ledger').all().map(x => x.user_id);
  const ids = db.prepare('SELECT id FROM users').all().map(x => x.id);
  db.close();
  assert.equal(bLeft, 0);
  assert.ok(ledgerUsers.length > 0 && ledgerUsers.every(id => ids.includes(id)), 'no credit history for deleted users');
  ok('delete account: user and its credit history are gone');

  // 12. Backup upstreams
  const keyFile = (name, path) => {
    const f = resolve(DATA, `wb-test-${name}.json`);
    writeFileSync(f, JSON.stringify({ base_url: up + path, api_key: 'test-key-123' }));
    return f;
  };
  const refused = resolve(DATA, 'wb-test-refused.json');
  // A port that was free a moment ago: nothing listens there, so the connection is refused.
  // (Not port 1: fetch() blocks some ports outright with "bad port".)
  const closedPort = await new Promise(r => { const s = http.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
  writeFileSync(refused, JSON.stringify({ base_url: `http://127.0.0.1:${closedPort}`, api_key: 'test-key-123' }));
  writeFileSync(CFG, JSON.stringify({
    host: '127.0.0.1', port: PORT, siteDir: resolve('.'), dataFile: DB, secureCookie: false, trustProxy: false,
    tzOffsetHours: -5, mail: { provider: 'log' },
    workbench: {
      basic: [
        { name: 'main', keyFile: refused },
        { name: 'backup-503', keyFile: keyFile('b503', '/e503') },
        { name: 'backup-ok', keyFile: keyFile('bok', '/okb'), model: 'other-model', format: 'openai' },
      ],
      pro: [
        { name: 'main', keyFile: keyFile('p400', '/e400') },
        { name: 'pro-backup-ok', keyFile: keyFile('pok', '/okp') },
      ],
    },
  }));
  await startServer();
  assert.match(log, /basic: main → backup-503 → backup-ok/);
  const userE = await register('e@t.test', '2125550105');
  admin('add', 'e@t.test', '1');
  let n = upstreamCalls.length;
  r = await gen(userE);
  assert.equal(r.status, 200, r.text); assert.equal(r.j.balance, '0.9');
  assert.deepEqual(upstreamCalls.slice(n).map(c => c.url), ['/e503/v1/images/generations', '/okb/v1/images/generations']);
  assert.match(log, /served by backup backup-ok/);
  ok('main unreachable + backup 503 → second backup serves it; charged once (1 → 0.9)');

  n = upstreamCalls.length;
  r = await gen(userE);
  assert.equal(r.status, 200);
  assert.deepEqual(upstreamCalls.slice(n).map(c => c.url), ['/okb/v1/images/generations']);
  ok('failed upstreams are skipped for a while: next click goes straight to the working backup');

  execFileSync(process.execPath, ['--no-warnings', 'server/grant-pro.mjs', 'grant', 'e@t.test', '30'], { env: { ...process.env, CK_CONFIG: CFG } });
  n = upstreamCalls.length;
  r = await gen(userE, 'pro');
  assert.equal(r.status, 502); assert.match(r.j.error, /拒绝/); assert.match(r.j.error, /点数已退回/);
  assert.deepEqual(upstreamCalls.slice(n).map(c => c.url), ['/e400/v1/images/generations']);
  assert.equal(await credits(userE), '0.8');
  ok('Pro "main" is still tried first although basic "main" failed; 400 → no switch, credits refunded');
  await stopServer();

  // 13. Limits on images in progress, and on statistics requests
  writeFileSync(CFG, JSON.stringify({
    host: '127.0.0.1', port: PORT, siteDir: resolve('.'), dataFile: DB, secureCookie: false, trustProxy: false,
    tzOffsetHours: -5, mail: { provider: 'log' },
    workbench: { basic: [{ name: 'slow', keyFile: keyFile('slow', '/slow') }], maxConcurrent: 3 },
  }));
  await startServer();
  const userF = await register('f@t.test', '2125550106');
  const userG = await register('g@t.test', '2125550107');
  const userH = await register('h@t.test', '2125550108');
  admin('add', 'f@t.test', '1'); admin('add', 'g@t.test', '1');

  // a member with 0 credits is refused before the (large) upload is read
  r = await gen(userH, 'basic', { mode: 'image', image: 'data:image/png;base64,' + 'A'.repeat(5 * 1024 * 1024) });
  assert.equal(r.status, 402);
  ok('0 credits → 402 before reading a 5 MB upload');

  let st = (await Promise.all([gen(userF), gen(userF), gen(userF)])).map(x => x.status).sort();
  assert.deepEqual(st, [200, 200, 429]);
  ok('one member: 3 images at once → 2 run, 1 refused (429, not charged)');
  st = (await Promise.all([gen(userF), gen(userF), gen(userG), gen(userG)])).map(x => x.status).sort();
  assert.deepEqual(st, [200, 200, 200, 503]);
  assert.equal(await credits(userF), '0.6'); // 4 images in total, nothing charged for refused ones
  ok('whole site limit 3: 4 images at once → 3 run, 1 refused (503, not charged)');

  // Server stops while an image is being made: the charge is refunded at the next start
  const beforeStop = await credits(userG);
  const unfinished = gen(userG).catch(() => null);
  await new Promise(r => setTimeout(r, 300)); // the fake upstream needs 800 ms
  server.kill('SIGKILL'); // a crash: no time to finish anything
  await new Promise(r => server.on('exit', r));
  await unfinished;
  await startServer();
  assert.match(log, /refunded 1 image charge\(s\) interrupted by a restart/);
  assert.equal(await credits(userG), beforeStop);
  r = await call('GET', '/api/account/credits', null, userG);
  assert.deepEqual(r.j.history.slice(0, 2).map(h => h.kind), ['refund', 'spend']);
  ok('server crash during an image → charge refunded at next start-up');

  let limited = 0;
  for (let i = 0; i < 125; i++) {
    const c = await fetch(base + '/api/collect', { method: 'POST', body: JSON.stringify({ aid: 'visitor-0002', ev: [{ e: 'page_view', p: { page: 'timer' } }] }) });
    if (c.status === 429) limited++;
  }
  assert.equal(limited, 5);
  ok('statistics: 125 requests in a minute from one address → last 5 refused (limit 120)');
  await stopServer();

  console.log(`\nworkbench-account-test: ${passed} checks passed`);
} catch (e) {
  console.error('\nFAILED:', e.message, '\n--- server log ---\n' + log.slice(-2000));
  process.exitCode = 1;
  if (server && server.exitCode === null) await stopServer();
} finally {
  upstream.close();
  for (const f of [DB, DB + '-wal', DB + '-shm', CFG]) rmSync(f, { force: true });
  for (const name of ['grok', 'gpt', 'refused', 'b503', 'bok', 'p400', 'pok', 'slow']) rmSync(resolve(DATA, `wb-test-${name}.json`), { force: true });
}
