// Load test of the Node server on THIS computer, against a FAKE image API (nothing is paid for).
// The server process is pinned to ONE CPU core to imitate a 1 vCPU VPS. Uses its own files under
// dev/data/ (git-ignored) and deletes them afterwards. Numbers are only a guide: a VPS core and
// disk are usually slower than a desktop PC.
//   node dev/load-test.mjs              (default sizes)
//   node dev/load-test.mjs --quick      (smaller, faster run)
import http from 'node:http';
import os from 'node:os';
import { spawn, execFileSync } from 'node:child_process';
import { writeFileSync, rmSync, mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { openDb } from '../server/sqlite-db.mjs';
import { hashPassword } from '../server/auth.mjs';

const QUICK = process.argv.includes('--quick');
const SIZES = QUICK
  ? { events: 100000, staticReq: 500, staticConc: 20, collectReq: 500, collectConc: 20, logins: [30], gens: [10], imageMB: 2, upstreamDelayMs: 2000 }
  : process.argv.includes('--logins300') ? { events: 0, staticReq: 10, staticConc: 5, collectReq: 10, collectConc: 5, logins: [300], gens: [], imageMB: 2, upstreamDelayMs: 3000 }
  : { events: 1000000, staticReq: 3000, staticConc: 50, collectReq: 3000, collectConc: 50, logins: [30, 100, 300], gens: [10, 30, 60], imageMB: 2, upstreamDelayMs: 3000 };

const DATA = resolve('dev/data');
// The database goes to the system temp folder (usually drive C:, often an SSD like a VPS).
const DB = resolve(os.tmpdir(), 'classkit-load-test.db');
const CFG = resolve(DATA, 'load-test-config.json');
const KEYF = resolve(DATA, 'load-test-key.json');
const PORT = 8794;
const PASSWORD = 'load2026test';
mkdirSync(DATA, { recursive: true });
const cleanup = () => { for (const f of [DB, DB + '-wal', DB + '-shm', CFG, KEYF]) rmSync(f, { force: true }); };
cleanup();

// ---------- fake upstream: waits like a real image API, then returns a ~2 MB PNG-looking image
const fakeImage = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), randomBytes(SIZES.imageMB * 1024 * 1024)]);
const fakeReply = JSON.stringify({ data: [{ b64_json: fakeImage.toString('base64') }] });
const upstream = http.createServer((req, res) => {
  req.resume();
  req.on('end', () => setTimeout(() => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(fakeReply);
  }, SIZES.upstreamDelayMs));
});
await new Promise(r => upstream.listen(0, '127.0.0.1', r));
writeFileSync(KEYF, JSON.stringify({ base_url: `http://127.0.0.1:${upstream.address().port}`, api_key: 'load-test-key' }));

// ---------- users created directly in the database (one hash reused, so setup is fast)
const maxUsers = Math.max(...SIZES.logins, ...SIZES.gens);
{
  const db = openDb(DB);
  const hash = hashPassword(PASSWORD);
  db.transaction(() => {
    for (let i = 0; i < maxUsers; i++) {
      db.run('INSERT INTO users (created_at, email, phone, password_hash, plan, last_login_at, credits_milli) VALUES (?, ?, ?, ?, ?, ?, ?)',
        Date.now(), `t${i}@load.test`, '+1212' + String(5000000 + i), hash, 'free', Date.now(), 100000);
    }
  });
  // a year of statistics for the dashboard scenario
  const tools = ['timer', 'noise-balls', 'quiet-garden', 'name-picker', 'dice'];
  const evs = ['page_view', 'tool_open', 'tool_start', 'tool_complete', 'active_time'];
  const now = Date.now();
  for (let i = 0; i < SIZES.events;) {
    db.transaction(() => {
      for (let k = 0; k < 20000 && i < SIZES.events; k++, i++) {
        const ago = Math.floor(Math.random() ** 2 * 395);
        const ts = now - ago * 864e5;
        const v = Math.floor(Math.random() * 40000);
        db.run('INSERT INTO events (ts, day, aid, sid, event, tool, num, country, version, lang) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          ts, new Date(ts - 5 * 3600e3).toISOString().slice(0, 10), 'visitor-' + String(v).padStart(8, '0'), 'sess-' + String(v * 7 + ago).padStart(8, '0'),
          evs[i % 5], tools[v % 5], i % 5 === 4 ? 60 : null, 'US', '0.3', 'en');
      }
    });
  }
  db.close();
}
writeFileSync(CFG, JSON.stringify({
  host: '127.0.0.1', port: PORT, siteDir: resolve('.'), dataFile: DB, secureCookie: false,
  tzOffsetHours: -5, mail: { provider: 'none' }, trustProxy: true,
  adminUser: 'owner', passwordHash: hashPassword('load-owner-pass'),
  workbench: { basic: [{ name: 'fake', keyFile: KEYF, format: 'grok' }], pro: [], maxConcurrent: 100 } // high on purpose, to measure memory
}));

// ---------- server process, pinned to one core
const server = spawn(process.execPath, ['--no-warnings', 'server/node-server.mjs'], { env: { ...process.env, CK_CONFIG: CFG }, stdio: 'ignore' });
const pid = server.pid;
function pin(p, mask) {
  try {
    if (process.platform === 'win32') {
      execFileSync('powershell', ['-NoProfile', '-Command', `(Get-Process -Id ${p}).ProcessorAffinity = ${mask}`]);
    } else {
      execFileSync('taskset', ['-p', mask.toString(16), String(p)]);
    }
    return true;
  } catch { return false; }
}
const cores = os.cpus().length;
const pinned = pin(pid, 1); // server: core 0 only
if (cores > 1) pin(process.pid, (2 ** Math.min(cores, 31) - 1) - 1); // this test: every core except 0
const base = `http://127.0.0.1:${PORT}`;
for (let i = 0; i < 100; i++) {
  try { await fetch(base + '/'); break; } catch { await new Promise(r => setTimeout(r, 100)); }
}

function rssMB() {
  try {
    if (process.platform === 'win32') {
      const line = execFileSync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { encoding: 'utf8' });
      const kb = Number(line.split('","')[4].replace(/[^\d]/g, ''));
      return Math.round(kb / 1024);
    }
    const m = /VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${pid}/status`, 'utf8'));
    return Math.round(Number(m[1]) / 1024);
  } catch { return NaN; }
}

// ---------- helpers
const pct = (arr, p) => { const s = [...arr].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p / 100 * s.length))] : NaN; };
const ms = (x) => Math.round(x) + ' ms';

/** Runs `total` requests with `conc` in flight at once. Returns latencies and errors. */
async function run(total, conc, makeRequest) {
  const lat = [];
  let errors = 0, next = 0;
  const why = {};
  const note = (k) => { errors++; why[k] = (why[k] || 0) + 1; };
  const t0 = performance.now();
  async function worker() {
    while (next < total) {
      const i = next++;
      const t = performance.now();
      try {
        const r = await makeRequest(i);
        await r.arrayBuffer();
        if (!r.ok) note('HTTP ' + r.status);
      } catch (e) { note(e.cause?.code || e.name); }
      lat.push(performance.now() - t);
    }
  }
  await Promise.all(Array.from({ length: conc }, worker));
  return { lat, errors, why, seconds: (performance.now() - t0) / 1000 };
}

/** While `fn` runs: every 100 ms, another teacher opens a tool page. Also samples server memory. */
async function withProbe(fn) {
  const probe = [];
  let maxMem = rssMB();
  let on = true;
  const loop = (async () => {
    while (on) {
      const t = performance.now();
      try { const r = await fetch(base + '/tools/timer.html'); await r.arrayBuffer(); } catch {}
      probe.push(performance.now() - t);
      await new Promise(r => setTimeout(r, 100));
    }
  })();
  const memLoop = setInterval(() => { const m = rssMB(); if (m > maxMem) maxMem = m; }, 300);
  const result = await fn();
  on = false;
  clearInterval(memLoop);
  await loop;
  return { ...result, probe, maxMem };
}

const rows = [];
function report(name, r, extra = '') {
  const row = {
    scenario: name,
    requests: r.lat.length,
    errors: r.errors,
    'per sec': Math.round(r.lat.length / r.seconds),
    p50: ms(pct(r.lat, 50)),
    p95: ms(pct(r.lat, 95)),
    max: ms(Math.max(...r.lat)),
    'other teacher page p95': r.probe ? ms(pct(r.probe, 95)) : '',
    'other teacher page max': r.probe ? ms(Math.max(...r.probe)) : '',
    'server mem max': r.maxMem ? r.maxMem + ' MB' : '',
    note: [extra, Object.entries(r.why || {}).map(([k, v]) => k + ' ×' + v).join(', ')].filter(Boolean).join('; '),
  };
  rows.push(row);
  console.log(`  done: ${name}`);
}

console.log(`Server pinned to 1 core: ${pinned ? 'yes' : 'NO (could not set affinity)'}; this PC has ${cores} cores. Idle server memory: ${rssMB()} MB`);
console.log(`Fake image API: ${SIZES.imageMB} MB image after ${SIZES.upstreamDelayMs} ms\n`);

// 1. Many teachers opening tool pages
const pages = ['/', '/tools/timer.html', '/tools/noise-balls.html', '/assets/js/core.js', '/assets/css/main.css', '/assets/js/i18n.js'];
report('open pages', await withProbe(() => run(SIZES.staticReq, SIZES.staticConc, i => fetch(base + pages[i % pages.length]))));

// 2. Anonymous statistics (each request = a batch of 5 events, like the website sends)
const batch = (i) => JSON.stringify({ aid: 'load-' + String(i % 500).padStart(8, '0'), sid: 'sess-' + String(i).padStart(8, '0'), v: '0.3', lang: 'en',
  ev: [{ e: 'page_view', p: { page: 'timer' } }, { e: 'tool_open', p: { tool: 'timer' } }, { e: 'tool_start', p: { tool: 'timer' } }, { e: 'active_time', p: { tool: 'timer', sec: 60 } }, { e: 'tool_complete', p: { tool: 'timer' } }] });
report('statistics (5 events each)', await withProbe(() => run(SIZES.collectReq, SIZES.collectConc, i => fetch(base + '/api/collect', { method: 'POST', body: batch(i), headers: { 'x-forwarded-for': '198.51.100.' + (i % 250) } }))));

// 3. Many teachers logging in at the same moment
const cookies = [];
for (const n of SIZES.logins) {
  const r = await withProbe(() => run(n, n, async i => {
    // teachers from many schools: about 3 per address
    const resp = await fetch(base + '/api/account/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.' + (i % 100) }, body: JSON.stringify({ email: `t${i}@load.test`, password: PASSWORD }) });
    const c = resp.headers.get('set-cookie');
    if (c) cookies[i] = c.split(';')[0];
    return resp;
  }));
  report(`${n} logins at once`, r);
}
// make sure every user used below has a session
for (let i = 0; i < maxUsers; i++) {
  if (cookies[i]) continue;
  const resp = await fetch(base + '/api/account/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: `t${i}@load.test`, password: PASSWORD }) });
  cookies[i] = resp.headers.get('set-cookie').split(';')[0];
}

// 4. Many teachers generating images at the same moment
for (const n of SIZES.gens) {
  const r = await withProbe(() => run(n, n, i => fetch(base + '/api/workbench/generate', {
    method: 'POST', headers: { 'content-type': 'application/json', cookie: cookies[i] },
    body: JSON.stringify({ model: 'basic', mode: 'text', prompt: 'water cycle poster for grade 5', aspect: '16:9' }),
  })));
  report(`${n} images at once`, r, `includes ${SIZES.upstreamDelayMs} ms fake API wait`);
}

// 5. The owner opens the dashboard (90 days) while teachers use the site
if (SIZES.events) {
  const lr = await fetch(base + '/admin/login', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'user=owner&password=load-owner-pass' });
  const adminCookie = lr.headers.get('set-cookie').split(';')[0];
  const r = await withProbe(() => run(1, 1, () => fetch(base + '/api/stats?range=90', { headers: { cookie: adminCookie } })));
  report('dashboard, 90 days', r, `${SIZES.events} stored events`);
}

server.kill();
await new Promise(r => server.on('exit', r));
upstream.close();
cleanup();

console.log('\nResults (latency = time until the reply arrived):');
console.table(rows);
