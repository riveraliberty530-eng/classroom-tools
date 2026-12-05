// Stats server test (not part of the website). Run from the project folder:
//   node dev/stats-test.mjs
// Starts the real server on a test port with an in-memory database and checks
// security (private files, login, lockout) and the numbers the dashboard gets.
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { hashPassword } from '../server/auth.mjs';

const PORT = 8799;
const dir = mkdtempSync(join(tmpdir(), 'ck-test-'));
const cfgFile = join(dir, 'config.json');
writeFileSync(cfgFile, JSON.stringify({
  port: PORT, siteDir: resolve('.'), dataFile: ':memory:', secureCookie: false, trustProxy: true,
  tzOffsetHours: 0, adminUser: 'owner', passwordHash: hashPassword('correct-horse-battery')
}));
process.env.CK_CONFIG = cfgFile;
const { server } = await import('../server/node-server.mjs');
await new Promise(r => setTimeout(r, 200));

const base = 'http://127.0.0.1:' + PORT;
let failed = 0;
function check(name, ok, info) {
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : '  -> ' + info));
  if (!ok) failed++;
}
const get = (p, h) => fetch(base + p, { headers: h || {}, redirect: 'manual' });

// --- website + private files
check('home page is served', (await get('/')).status === 200);
check('tool page is served', (await get('/tools/quiet-garden.html')).status === 200);
const js = await get('/assets/js/core.js');
check('JS is re-checked on every visit (no-cache + Last-Modified)', js.headers.get('cache-control') === 'no-cache' && !!js.headers.get('last-modified'), js.headers.get('cache-control'));
check('unchanged file answers 304', (await get('/assets/js/core.js', { 'if-modified-since': js.headers.get('last-modified') })).status === 304);
check('privacy page is served', (await get('/privacy.html')).status === 200);
for (const p of ['/server/config.json', '/server/auth.mjs', '/dev/stats-test.mjs', '/README.md', '/tools/../server/auth.mjs', '/assets/../server/node-server.mjs', '/%2e%2e/server/auth.mjs']) {
  const s = (await get(p)).status;
  check('private file blocked: ' + p, s === 404, 'status ' + s);
}

// --- collecting events
const aid = 'test-visitor-0001';
const post = body => fetch(base + '/api/collect', { method: 'POST', headers: { 'content-type': 'text/plain' }, body });
const batch = (id, ev) => JSON.stringify({ aid: id, sid: id + '-s1', v: '0.3', lang: 'zh', ev });
check('valid batch accepted (204)', (await post(batch(aid, [
  { e: 'page_view', t: 1, p: { page: 'timer' } },
  { e: 'tool_open', t: 1, p: { tool: 'timer' } },
  { e: 'tool_start', t: 1, p: { tool: 'timer', mode: 'down' } },
  { e: 'tool_complete', t: 1, p: { tool: 'timer', min: 5 } },
  { e: 'active_time', t: 1, p: { tool: 'timer', sec: 300 } },
  { e: 'mic_error', t: 1, p: { tool: 'quiet-garden', code: 'denied' } },
  { e: 'mic_ok', t: 1, p: { tool: 'noise-balls' } },
  { e: 'not_a_real_event', t: 1, p: {} }
]))).status === 204);
await post(batch('test-visitor-0002', [{ e: 'page_view', t: 1, p: { page: 'home' } }]));
check('bad JSON rejected (400)', (await post('{nope')).status === 400);
check('missing visitor id rejected (400)', (await post(JSON.stringify({ ev: [] }))).status === 400);
check('oversized body rejected (413)', (await post('x'.repeat(40000))).status === 413);

// --- dashboard access without login
check('stats need login (401)', (await get('/api/stats')).status === 401);
const adm = await get('/admin');
check('dashboard redirects to login', adm.status === 303 && adm.headers.get('location') === '/admin/login');

// --- login + lockout
const login = (user, password, ip) => fetch(base + '/admin/login', {
  method: 'POST', redirect: 'manual',
  headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': ip },
  body: new URLSearchParams({ user, password })
});
check('wrong password rejected (401)', (await login('owner', 'wrong-password-123', '10.0.0.1')).status === 401);
for (let i = 0; i < 4; i++) await login('owner', 'wrong-password-123', '10.0.0.1');
const locked = await login('owner', 'correct-horse-battery', '10.0.0.1');
check('5 wrong tries lock that address, even with the right password (429)', locked.status === 429, 'status ' + locked.status);
const ok = await login('owner', 'correct-horse-battery', '10.0.0.2');
const setCookie = ok.headers.get('set-cookie') || '';
check('correct login from another address works (303)', ok.status === 303, 'status ' + ok.status);
check('session cookie is HttpOnly + SameSite=Strict', /HttpOnly/.test(setCookie) && /SameSite=Strict/.test(setCookie), setCookie);
check('wrong username rejected', (await login('admin', 'correct-horse-battery', '10.0.0.3')).status === 401);
const cookie = setCookie.split(';')[0];
check('fake session cookie rejected', (await get('/api/stats', { cookie: 'ck_admin=' + 'a'.repeat(64) })).status === 401);

// --- numbers
const res = await get('/api/stats?days=7', { cookie });
check('stats with login (200)', res.status === 200);
const s = await res.json();
const timer = s.tools.find(t => t.tool === 'timer') || {};
check('2 visitors counted', s.totals.visitors === 2, JSON.stringify(s.totals));
check('2 page views counted', s.totals.views === 2, JSON.stringify(s.totals));
check('timer: 1 open, 1 start, 1 complete', timer.opens === 1 && timer.starts === 1 && timer.completes === 1, JSON.stringify(timer));
check('timer: 300 s active time', timer.seconds === 300, JSON.stringify(timer));
check('mic: 1 ok, 1 failed (denied)', s.mic.ok === 1 && s.mic.failed === 1 && s.micErrors[0].code === 'denied', JSON.stringify([s.mic, s.micErrors]));
check('unknown event ignored', !s.tools.some(t => t.tool === null), JSON.stringify(s.tools));
check('7 days in daily series', s.daily.length === 7, s.daily.length);
check('dashboard page served after login', (await get('/admin', { cookie })).status === 200);

// --- time ranges
const today = await (await get('/api/stats?range=today', { cookie })).json();
check('range=today: one day, 24 hourly rows', today.range.single && today.hourly.length === 24 && today.range.since === today.range.today, JSON.stringify(today.range));
check('range=today: hourly views add up to the day total', today.hourly.reduce((a, h) => a + h.views, 0) === today.totals.views, JSON.stringify(today.totals));
const yest = await (await get('/api/stats?range=yesterday', { cookie })).json();
check('range=yesterday: empty (no data yesterday)', yest.range.single && yest.totals.views === 0 && yest.range.since < yest.range.today, JSON.stringify(yest.range));
const picked = await (await get('/api/stats?range=' + today.range.since, { cookie })).json();
check('range=<a date in the last 30 days>: that single day', picked.range.single && picked.range.since === today.range.since);
const old = await (await get('/api/stats?range=2020-01-01', { cookie })).json();
check('range=<date older than 30 days>: falls back to 30 days', !old.range.single && old.range.days === 30, JSON.stringify(old.range));
const seven = await (await get('/api/stats?range=7', { cookie })).json();
check('range=7: 7 daily rows, no hourly', seven.daily.length === 7 && seven.hourly === null);

// --- feedback
const fb = body => fetch(base + '/api/feedback', { method: 'POST', headers: { 'content-type': 'text/plain', 'x-forwarded-for': '10.9.9.9' }, body: JSON.stringify(body) });
check('feedback accepted (204)', (await fb({ kind: 'bug', message: 'Timer does not beep on my Chromebook', email: 'a@school.org', page: 'timer', info: { ua: 'test', screen: '1366x768' } })).status === 204);
check('feedback too short rejected (400)', (await fb({ kind: 'idea', message: 'hi' })).status === 400);
check('honeypot (bot) silently ignored', (await fb({ kind: 'other', message: 'Buy cheap stuff now!!!', website: 'http://spam' })).status === 204);
const list0 = await (await get('/api/feedback?status=all', { cookie })).json();
check('honeypot message was NOT stored', list0.items.length === 1 && list0.counts.new === 1, JSON.stringify(list0.counts));
check('bad email is dropped, message kept', (await fb({ kind: 'idea', message: 'Please add a snow scene', email: 'not-an-email' })).status === 204);
// 5 per hour per address; the honeypot hit above counts too (bots get limited as well)
for (let i = 0; i < 2; i++) await fb({ kind: 'other', message: 'Message number ' + i });
check('6th message in an hour from one address is limited (429)', (await fb({ kind: 'other', message: 'One more message' })).status === 429);
check('feedback list needs login (401)', (await get('/api/feedback')).status === 401);
const list = await (await get('/api/feedback?status=new', { cookie })).json();
const snow = list.items.find(i => i.message === 'Please add a snow scene');
check('4 real messages listed, newest first', list.items.length === 4 && list.items[0].ts >= list.items[3].ts, list.items.length);
check('invalid email not stored', snow && snow.email === null, JSON.stringify(snow));
const bug = list.items.find(i => i.kind === 'bug');
check('page + browser info kept when allowed', bug.page === 'timer' && bug.info.screen === '1366x768', JSON.stringify(bug));
const setStatus = (body, headers) => fetch(base + '/api/feedback/status', { method: 'POST', headers: Object.assign({ cookie, 'content-type': 'application/json' }, headers || {}), body: JSON.stringify(body) });
check('status change needs JSON (blocks cross-site forms, 415)', (await setStatus({ id: bug.id, status: 'done' }, { 'content-type': 'application/x-www-form-urlencoded' })).status === 415);
check('status change without login rejected (401)', (await fetch(base + '/api/feedback/status', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: bug.id, status: 'done' }) })).status === 401);
check('mark as done (204)', (await setStatus({ id: bug.id, status: 'done' })).status === 204);
check('unknown status rejected', (await setStatus({ id: bug.id, status: 'hacked' })).status === 404);
const after = await (await get('/api/feedback?status=all', { cookie })).json();
check('counts updated: 3 new, 1 done', after.counts.new === 3 && after.counts.done === 1, JSON.stringify(after.counts));
const del = await fetch(base + '/api/feedback/delete', { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ id: snow.id }) });
check('delete (204)', del.status === 204);
check('deleted message is gone', !(await (await get('/api/feedback?status=all', { cookie })).json()).items.some(i => i.id === snow.id));

// --- logout
const out = await fetch(base + '/admin/logout', { method: 'POST', headers: { cookie }, redirect: 'manual' });
check('logout', out.status === 303);
check('session invalid after logout', (await get('/api/stats', { cookie })).status === 401);

server.close();
console.log(failed ? '\n' + failed + ' FAILED' : '\nALL PASSED');
process.exit(failed ? 1 : 0);
