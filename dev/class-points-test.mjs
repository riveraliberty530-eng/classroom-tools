// End-to-end test of the Class Points cloud copy (server/class-points.mjs).
// Uses its own files under dev/data/ (git-ignored). Nothing external is called.
//   node dev/class-points-test.mjs
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DATA = resolve('dev/data');
const DB = resolve(DATA, 'cp-test.db');
const CFG = resolve(DATA, 'cp-test-config.json');
const PORT = 8794;
mkdirSync(DATA, { recursive: true });
for (const f of [DB, DB + '-wal', DB + '-shm']) rmSync(f, { force: true });
writeFileSync(CFG, JSON.stringify({
  host: '127.0.0.1', port: PORT, siteDir: resolve('.'), dataFile: DB, secureCookie: false, trustProxy: false,
  tzOffsetHours: -5, mail: { provider: 'log' }
}));

let log = '';
const server = spawn(process.execPath, ['--no-warnings', 'server/node-server.mjs'], { env: { ...process.env, CK_CONFIG: CFG } });
server.stdout.on('data', d => (log += d));
server.stderr.on('data', d => (log += d));

const base = `http://127.0.0.1:${PORT}`;
async function call(method, path, body, cookie, rawBody) {
  const headers = {};
  if (body || rawBody) headers['content-type'] = 'application/json';
  if (cookie) headers.cookie = cookie;
  const r = await fetch(base + path, { method, headers, body: rawBody || (body ? JSON.stringify(body) : undefined) });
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
async function register(email) {
  assert.equal((await call('POST', '/api/account/register/send-code', { email })).status, 204);
  const r = await call('POST', '/api/account/register', { email, code: lastCode(email), password: 'abc12345', agree: true });
  assert.equal(r.status, 201, r.text);
  return r.cookie;
}
const proTool = (...args) => execFileSync(process.execPath, ['--no-warnings', 'server/grant-pro.mjs', ...args], { env: { ...process.env, CK_CONFIG: CFG }, stdio: 'pipe' });
const sample = (n) => ({ points: { v: 1, settings: {}, classes: { c1: { balances: { 's:Ava': n }, log: [] } } }, rosters: { activeId: 'c1', classes: [{ id: 'c1', name: 'Class', students: ['Ava'] }] } });
const rows = () => {
  const d = new DatabaseSync(DB, { readOnly: true });
  const n = d.prepare('SELECT COUNT(*) AS n FROM class_points').get().n;
  d.close();
  return n;
};

let passed = 0;
const ok = (label) => { passed++; console.log('  ✓ ' + label); };

try {
  for (let i = 0; i < 50; i++) {
    try { await fetch(base + '/account'); break; } catch { await new Promise(r => setTimeout(r, 100)); }
  }

  let r = await call('GET', '/api/points');
  assert.equal(r.status, 401);
  r = await call('POST', '/api/points', { data: sample(1), baseVersion: 0 });
  assert.equal(r.status, 401);
  ok('not logged in → 401 for read and write');

  const free = await register('free@t.test');
  r = await call('GET', '/api/points', null, free);
  assert.equal(r.status, 200); assert.equal(r.j.data, null); assert.equal(r.j.version, 0);
  r = await call('POST', '/api/points', { data: sample(1), baseVersion: 0 }, free);
  assert.equal(r.status, 403); assert.equal(rows(), 0);
  ok('free member: can read (empty), cannot save (403), nothing stored');

  const pro = await register('pro@t.test');
  proTool('grant', 'pro@t.test', '30');
  r = await call('POST', '/api/points', { data: sample(1), baseVersion: 0 }, pro);
  assert.equal(r.status, 200, r.text); assert.equal(r.j.version, 1);
  r = await call('GET', '/api/points', null, pro);
  assert.deepEqual(r.j.data, sample(1)); assert.equal(r.j.version, 1);
  ok('Pro: first save → version 1, read back the same data');

  r = await call('POST', '/api/points', { data: sample(2), baseVersion: 1 }, pro);
  assert.equal(r.j.version, 2);
  r = await call('POST', '/api/points', { data: sample(99), baseVersion: 1 }, pro); // stale computer
  assert.equal(r.status, 409); assert.equal(r.j.version, 2); assert.deepEqual(r.j.data, sample(2));
  r = await call('GET', '/api/points', null, pro);
  assert.deepEqual(r.j.data, sample(2));
  ok('save from an out-of-date computer → 409 with the newer cloud copy; nothing overwritten');

  r = await call('GET', '/api/points', null, free);
  assert.equal(r.j.data, null);
  ok('members only see their own copy');

  for (const bad of [{}, { points: {} }, { points: { classes: {} }, rosters: { classes: 'x' } }, [1]]) {
    r = await call('POST', '/api/points', { data: bad, baseVersion: 2 }, pro);
    assert.equal(r.status, 400, JSON.stringify(bad));
  }
  r = await call('POST', '/api/points', null, pro, 'not json');
  assert.equal(r.status, 413);
  r = await fetch(base + '/api/points', { method: 'POST', headers: { cookie: pro, 'content-type': 'text/plain' }, body: JSON.stringify({ data: sample(3), baseVersion: 2 }) });
  assert.equal(r.status, 415);
  ok('bad shapes → 400, broken JSON → 413, non-JSON content type → 415');

  const big = sample(3);
  big.points.classes.c1.pad = 'x'.repeat(2.1 * 1024 * 1024);
  r = await call('POST', '/api/points', { data: big, baseVersion: 2 }, pro);
  assert.equal(r.status, 413);
  ok('body over 2 MB → 413');

  proTool('revoke', 'pro@t.test');
  r = await call('POST', '/api/points', { data: sample(4), baseVersion: 2 }, pro);
  assert.equal(r.status, 403);
  r = await call('GET', '/api/points', null, pro);
  assert.deepEqual(r.j.data, sample(2));
  ok('Pro ended: saving refused, but the cloud copy can still be read');

  r = await call('POST', '/api/points/delete', {}, pro);
  assert.equal(r.status, 200); assert.equal(rows(), 0);
  r = await call('GET', '/api/points', null, pro);
  assert.equal(r.j.data, null); assert.equal(r.j.version, 0);
  ok('turn off sync → cloud copy deleted');

  proTool('grant', 'pro@t.test', '30');
  r = await call('POST', '/api/points', { data: sample(5), baseVersion: 0 }, pro);
  assert.equal(r.status, 200); assert.equal(rows(), 1);
  r = await call('POST', '/api/account/delete', { password: 'abc12345', confirm: true }, pro);
  assert.ok(r.status === 200 || r.status === 204, r.text);
  assert.equal(rows(), 0);
  ok('account deletion removes the class lists and points');

  let limited = false;
  const p2 = await register('pro2@t.test');
  proTool('grant', 'pro2@t.test', '30');
  let v = 0;
  for (let i = 0; i < 45; i++) {
    r = await call('POST', '/api/points', { data: sample(i), baseVersion: v }, p2);
    if (r.status === 429) { limited = true; break; }
    v = r.j.version;
  }
  assert.ok(limited, 'more than 40 saves a minute are refused');
  ok('more than 40 saves a minute → 429');

  console.log(`\nclass-points-test: ${passed} checks passed`);
} catch (e) {
  console.error(e);
  console.error('\n--- server log ---\n' + log.slice(-3000));
  process.exitCode = 1;
} finally {
  server.kill();
}
