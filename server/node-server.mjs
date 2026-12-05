/* ClassKit server: serves the website, collects anonymous usage events, and hosts the
 * owner-only dashboard.
 *
 *   node server/node-server.mjs            (reads server/config.json)
 *
 *   GET  /, /index.html, /privacy.html, /terms.html, /tools/*, /assets/*   the website
 *   POST /api/collect                                         anonymous events (public)
 *   GET  /admin                                               dashboard (login required)
 *   GET  /admin/login, POST /admin/login, POST /admin/logout  owner login
 *   GET  /api/stats?range=today|yesterday|7|30|90             dashboard data (login required)
 *   POST /api/feedback                                        feedback from the website (public, 5/hour per address)
 *   GET  /api/feedback, POST /api/feedback/status|delete      manage feedback (login required)
 *   GET/POST /api/points, POST /api/points/delete             Class Points cloud copy (see class-points.mjs)
 *
 * Run it behind a reverse proxy that provides HTTPS (e.g. Caddy) — see README.md.
 */
import http from 'node:http';
import { readFileSync, existsSync, statSync, createReadStream } from 'node:fs';
import { join, dirname, resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './sqlite-db.mjs';
import { collect, resolveRange, cleanup, ensureVisitors, MAX_BODY, saveFeedback, listFeedback, setFeedbackStatus, deleteFeedback } from './stats-core.mjs';
import { createStatsRunner } from './stats-worker.mjs';
import { createAuth, PasswordBusy } from './auth.mjs';
import { createLimiter, addressKey } from './rate-limit.mjs';
import { createWorkbench } from './image-workbench.mjs';
import { createAssistant } from './assistant.mjs';
import { createClassPoints } from './class-points.mjs';
import { createAccounts, purgeInactiveAccounts, cleanupCodes } from './accounts.mjs';
import { refundInterrupted } from './credits.mjs';
import { pipeline } from 'node:stream';
import { createMailer } from './mailer.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const configFile = process.env.CK_CONFIG || join(here, 'config.json');
const config = Object.assign(
  {
    host: '127.0.0.1', // only reachable through the reverse proxy
    port: 8080,
    siteDir: '..', // the website files, relative to this folder
    dataFile: 'data/stats.db',
    tzOffsetHours: -5, // dashboard day boundaries (US Eastern ≈ -5)
    secureCookie: true, // set false only for local testing over plain http
    trustProxy: true, // read the visitor address from X-Forwarded-For (for login lockout only)
    allowedOrigin: '', // only needed if the website is served from a different domain
    adminUser: '',
    passwordHash: ''
  },
  existsSync(configFile) ? JSON.parse(readFileSync(configFile, 'utf8')) : {}
);

const siteDir = resolve(here, config.siteDir);
const dbFile = config.dataFile === ':memory:' ? ':memory:' : resolve(here, config.dataFile);
const db = openDb(dbFile);
ensureVisitors(db); // one-time fill for databases made before the visitors table existed
const statsRunner = createStatsRunner(dbFile, db);
const auth = createAuth(config);
const accounts = createAccounts({ db, config, mailer: createMailer(config), send, readBody, clientAddr });
const workbench = createWorkbench({
  config,
  db,
  isAdmin: req => auth.check(cookie(req, 'ck_admin')),
  currentUser: req => accounts.userFromRequest(req),
  isPro: user => accounts.isPro(user),
  readBody,
  send
});
const assistant = createAssistant({
  config,
  db,
  isAdmin: req => auth.check(cookie(req, 'ck_admin')),
  currentUser: req => accounts.userFromRequest(req),
  isPro: user => accounts.isPro(user),
  readBody,
  send,
  workbench // its image tool uses the workbench (same prices, limits and refunds)
});
const classPoints = createClassPoints({
  db,
  currentUser: req => accounts.userFromRequest(req),
  isPro: user => accounts.isPro(user),
  readBody,
  send
});
const DASHBOARD = readFileSync(join(here, 'dashboard.html'));
// Per-address limits (memory only; IPv6 counted per /64). The website sends at most 20 events per
// request and only a few requests per tool visit, so 120 requests a minute covers a whole school
// behind one address, while one client cannot fill the disk with fake statistics.
const collectLimit = createLimiter({ max: 120, windowMs: 60e3 });
const feedbackLimit = createLimiter({ max: 5, windowMs: 3600e3 });

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8'
};
// Only these parts of the project are public. server/, dev/, README etc. are never served.
const PUBLIC = [/^\/$/, /^\/index\.html$/, /^\/privacy\.html$/, /^\/terms\.html$/, /^\/tools\/[\w-]+\.html$/, /^\/assets\/[\w\-/.]+$/];

const ADMIN_HEADERS = {
  'cache-control': 'no-store',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'content-security-policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; form-action 'self'; frame-ancestors 'none'"
};

function clientAddr(req) {
  if (config.trustProxy) {
    const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (fwd) return fwd;
  }
  return req.socket.remoteAddress || '';
}
function cookie(req, name) {
  const m = String(req.headers.cookie || '').match(new RegExp('(?:^|;\\s*)' + name + '=([^;]+)'));
  return m ? m[1] : '';
}
/** Read a request body up to `limit` bytes. Larger bodies are drained and rejected,
    so the client still gets a proper 413 reply instead of a dropped connection. */
function readBody(req, limit) {
  return new Promise((ok, fail) => {
    if (Number(req.headers['content-length'] || 0) > limit) {
      req.resume();
      return fail(new Error('too large'));
    }
    let size = 0;
    let tooBig = false;
    const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > limit) tooBig = true;
      else chunks.push(c);
    });
    req.on('end', () => (tooBig ? fail(new Error('too large')) : ok(Buffer.concat(chunks).toString('utf8'))));
    req.on('error', fail);
  });
}
function send(res, status, body, headers) {
  res.writeHead(status, headers || {});
  res.end(body);
}

function loginPage(message) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>登录 · ClassKit 运营看板</title><meta name="robots" content="noindex">
<style>
:root{--bg:#f6f3ec;--card:#fff;--ink:#1c2230;--muted:#5d6576;--line:#e3dccd;--brand:#2f5bea;--bad:#c53030}
@media (prefers-color-scheme:dark){:root{--bg:#0f1218;--card:#171b24;--ink:#eef1f6;--muted:#9aa3b5;--line:#2b3242;--brand:#6b8cff;--bad:#ff8a8a}}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--ink);font-family:'Segoe UI',system-ui,'PingFang SC','Microsoft YaHei',sans-serif;padding:16px}
form{width:min(360px,100%);background:var(--card);border:1px solid var(--line);border-radius:18px;padding:28px}
h1{font-size:20px;margin:0 0 4px}p{color:var(--muted);margin:0 0 18px;font-size:14px}
label{display:block;font-weight:600;font-size:14px;margin:12px 0 6px}
input{width:100%;font:inherit;padding:10px 12px;border-radius:10px;border:1px solid var(--line);background:var(--bg);color:var(--ink)}
button{margin-top:18px;width:100%;font:inherit;font-weight:700;padding:11px;border:0;border-radius:10px;background:var(--brand);color:#fff;cursor:pointer}
.err{color:var(--bad);font-weight:600;font-size:14px;margin-top:12px;min-height:1.2em}
</style></head><body>
<form method="post" action="/admin/login">
<h1>ClassKit 运营看板</h1><p>只有网站管理员可以登录 · Owner login</p>
<label for="u">用户名 Username</label><input id="u" name="user" autocomplete="username" required>
<label for="p">密码 Password</label><input id="p" name="password" type="password" autocomplete="current-password" required>
<button type="submit">登录 Log in</button>
<div class="err" role="alert">${message || ''}</div>
</form></body></html>`;
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const path = url.pathname;

  // ---- anonymous events from the website
  if (path === '/api/collect') {
    const cors = config.allowedOrigin ? { 'access-control-allow-origin': config.allowedOrigin, 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'Content-Type' } : {};
    if (req.method === 'OPTIONS') return send(res, 204, '', cors);
    if (req.method !== 'POST') return send(res, 405, '', cors);
    if (!collectLimit.take(addressKey(clientAddr(req)))) {
      req.resume();
      return send(res, 429, '', cors);
    }
    let text;
    try {
      text = await readBody(req, MAX_BODY);
    } catch (e) {
      return send(res, 413, '', cors);
    }
    // Country only if Cloudflare (or similar) in front adds it; the IP address is never stored.
    const status = collect(db, text, { tzOffsetHours: config.tzOffsetHours, country: String(req.headers['cf-ipcountry'] || '') });
    return send(res, status, '', cors);
  }

  // ---- feedback from the website's dialog (public, rate-limited)
  if (path === '/api/feedback' && req.method === 'POST') {
    const cors = config.allowedOrigin ? { 'access-control-allow-origin': config.allowedOrigin } : {};
    const addr = addressKey(clientAddr(req));
    if (!feedbackLimit.take(addr)) {
      req.resume();
      return send(res, 429, '', cors);
    }
    let text;
    try {
      text = await readBody(req, 8 * 1024);
    } catch (e) {
      feedbackLimit.give(addr);
      return send(res, 413, '', cors);
    }
    const status = saveFeedback(db, text);
    if (status !== 204) feedbackLimit.give(addr); // only saved messages count
    return send(res, status, '', cors);
  }
  if (path === '/api/feedback' && req.method === 'OPTIONS' && config.allowedOrigin) {
    return send(res, 204, '', { 'access-control-allow-origin': config.allowedOrigin, 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'Content-Type' });
  }

  // ---- owner login
  if (path === '/admin/login') {
    if (!auth.configured()) return send(res, 503, loginPage('还没有设置管理员密码：请在服务器上运行 node server/set-password.mjs'), { ...ADMIN_HEADERS, 'content-type': 'text/html; charset=utf-8' });
    if (req.method === 'POST') {
      const addr = addressKey(clientAddr(req));
      let form;
      try {
        form = new URLSearchParams(await readBody(req, 4096));
      } catch (e) {
        return send(res, 413, '');
      }
      if (auth.isLocked(addr)) return send(res, 429, loginPage('尝试次数过多，请 15 分钟后再试。Too many attempts — try again in 15 minutes.'), { ...ADMIN_HEADERS, 'content-type': 'text/html; charset=utf-8' });
      let token;
      try {
        token = await auth.login(addr, form.get('user') || '', form.get('password') || '');
      } catch (e) {
        if (e instanceof PasswordBusy) return send(res, 503, loginPage('服务器正忙，请过几秒再试。Busy — try again in a few seconds.'), { ...ADMIN_HEADERS, 'content-type': 'text/html; charset=utf-8', 'retry-after': '5' });
        throw e;
      }
      if (!token) {
        await new Promise(r => setTimeout(r, 400)); // slow down guessing
        return send(res, 401, loginPage('用户名或密码不正确。Wrong username or password.'), { ...ADMIN_HEADERS, 'content-type': 'text/html; charset=utf-8' });
      }
      return send(res, 303, '', { ...ADMIN_HEADERS, location: '/admin', 'set-cookie': auth.cookie(token, config.secureCookie) });
    }
    return send(res, 200, loginPage(''), { ...ADMIN_HEADERS, 'content-type': 'text/html; charset=utf-8' });
  }
  if (path === '/admin/logout' && req.method === 'POST') {
    auth.logout(cookie(req, 'ck_admin'));
    return send(res, 303, '', { ...ADMIN_HEADERS, location: '/admin/login', 'set-cookie': auth.cookie('', config.secureCookie) });
  }

  // ---- dashboard + data (login required)
  if (path === '/admin' || path === '/admin/') {
    if (!auth.check(cookie(req, 'ck_admin'))) return send(res, 303, '', { ...ADMIN_HEADERS, location: '/admin/login' });
    return send(res, 200, DASHBOARD, { ...ADMIN_HEADERS, 'content-type': 'text/html; charset=utf-8' });
  }
  if (path === '/api/stats') {
    if (!auth.check(cookie(req, 'ck_admin'))) return send(res, 401, '{"error":"login required"}', { ...ADMIN_HEADERS, 'content-type': 'application/json' });
    // ?range=today | yesterday | 7 | 30 | 90   (?days=N still works)
    const range = resolveRange(url.searchParams.get('range') || url.searchParams.get('days') || '30', config.tzOffsetHours);
    let data;
    try {
      data = await statsRunner.run(range, config.tzOffsetHours); // on a separate thread, see stats-worker.mjs
    } catch (e) {
      console.error('[stats] ' + e.message);
      return send(res, 503, '{"error":"stats unavailable, try again"}', { ...ADMIN_HEADERS, 'content-type': 'application/json' });
    }
    return send(res, 200, JSON.stringify(data), { ...ADMIN_HEADERS, 'content-type': 'application/json; charset=utf-8' });
  }

  // ---- feedback: the owner reads and manages messages (login required)
  if (path === '/api/feedback' && req.method === 'GET') {
    if (!auth.check(cookie(req, 'ck_admin'))) return send(res, 401, '{"error":"login required"}', { ...ADMIN_HEADERS, 'content-type': 'application/json' });
    return send(res, 200, JSON.stringify(listFeedback(db, url.searchParams.get('status') || 'all')), { ...ADMIN_HEADERS, 'content-type': 'application/json; charset=utf-8' });
  }
  if ((path === '/api/feedback/status' || path === '/api/feedback/delete') && req.method === 'POST') {
    if (!auth.check(cookie(req, 'ck_admin'))) return send(res, 401, '{"error":"login required"}', { ...ADMIN_HEADERS, 'content-type': 'application/json' });
    // Changes must be JSON: other websites can't send JSON with our cookie without a CORS preflight.
    if (!String(req.headers['content-type'] || '').startsWith('application/json')) return send(res, 415, '', ADMIN_HEADERS);
    let body;
    try {
      body = JSON.parse(await readBody(req, 1024));
    } catch (e) {
      return send(res, 400, '', ADMIN_HEADERS);
    }
    if (!body || typeof body !== 'object') return send(res, 400, '', ADMIN_HEADERS);
    const ok = path.endsWith('/delete') ? deleteFeedback(db, body.id) : setFeedbackStatus(db, body.id, body.status);
    return send(res, ok ? 204 : 404, '', ADMIN_HEADERS);
  }

  // ---- member accounts (register, login, password reset, membership status)
  if (path === '/account' || path.startsWith('/api/account/')) return accounts.handle(req, res, url);

  // ---- image workbench (basic model for logged-in members, Pro model for Pro members)
  if (path === '/workbench' || path.startsWith('/api/workbench/')) return workbench(req, res, url);

  // ---- classroom assistant (login; basic model for members, Pro model for Pro members)
  if (path === '/assistant' || path.startsWith('/api/assistant/')) return assistant(req, res, url);

  // ---- Class Points cloud copy (Pro, opt-in)
  if (path === '/api/points' || path.startsWith('/api/points/')) return classPoints(req, res, url);

  // ---- the website (static files, whitelisted paths only)
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, '');
  let rel;
  try {
    rel = decodeURIComponent(path);
  } catch (e) {
    return send(res, 400, 'Bad request', { 'content-type': 'text/plain' }); // malformed %-escape
  }
  if (!PUBLIC.some(re => re.test(rel)) || rel.includes('..')) return send(res, 404, 'Not found', { 'content-type': 'text/plain' });
  if (rel === '/') rel = '/index.html';
  const file = resolve(siteDir, '.' + rel);
  if (!file.startsWith(siteDir + sep) || !existsSync(file) || !statSync(file).isFile()) return send(res, 404, 'Not found', { 'content-type': 'text/plain' });
  // "no-cache" + Last-Modified: browsers re-check every time and get a tiny 304 reply if
  // nothing changed, so a site update reaches teachers immediately.
  const lastModified = statSync(file).mtime.toUTCString();
  if (req.headers['if-modified-since'] === lastModified) return send(res, 304, '', { 'cache-control': 'no-cache', 'last-modified': lastModified });
  res.writeHead(200, {
    'content-type': MIME[extname(file).toLowerCase()] || 'application/octet-stream',
    'cache-control': 'no-cache',
    'last-modified': lastModified,
    'x-content-type-options': 'nosniff'
  });
  if (req.method === 'HEAD') return res.end();
  // pipeline: a read error (file removed, wrong permissions) ends this one reply instead of
  // crashing the whole server.
  pipeline(createReadStream(file), res, err => {
    if (err && err.code !== 'ERR_STREAM_PREMATURE_CLOSE') console.error('[static] ' + rel + ': ' + err.message);
  });
}

const server = http.createServer((req, res) => {
  handle(req, res).catch(err => {
    console.error(err);
    if (!res.headersSent) send(res, 500, 'Server error');
  });
});
// A client gets 2 minutes to send its whole request (an image upload on slow school Wi-Fi is far
// less). Slow-trickle uploads cannot hold memory for the default 5 minutes. Replies (e.g. waiting
// for the image API) are not affected by this.
server.requestTimeout = 120e3;

// Charges whose image was interrupted by the last restart or crash: give the credits back.
const interrupted = refundInterrupted(db);
if (interrupted) console.log(`[credits] refunded ${interrupted} image charge(s) interrupted by a restart`);

// Daily housekeeping (also once at start-up): old statistics and feedback, old email codes,
// accounts inactive for 12 months. Logs only counts.
const housekeeping = () => {
  cleanup(db);
  cleanupCodes(db);
  const n = purgeInactiveAccounts(db);
  if (n) console.log(`[accounts] deleted ${n} inactive account(s)`);
};
housekeeping();
setInterval(housekeeping, 24 * 3600e3).unref();

// systemd stops the service with SIGTERM. Stop taking new requests, give images that are being
// made up to 20 s to finish (anything still unfinished is refunded at the next start), then close
// the database cleanly so no half-written -wal file is left (important when restoring a backup).
const SHUTDOWN_WAIT_MS = 20e3;
let stopping = false;
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, async () => {
    if (stopping) return;
    stopping = true;
    server.close();
    const until = Date.now() + SHUTDOWN_WAIT_MS;
    while ((workbench.inFlight() > 0 || assistant.inFlight() > 0) && Date.now() < until) await new Promise(r => setTimeout(r, 200));
    statsRunner.close();
    try { db.close(); } catch (e) { /* already closed */ }
    process.exit(0);
  });
}

server.listen(config.port, config.host, () => {
  console.log(`ClassKit server running at http://${config.host}:${config.port}/`);
  console.log(`Dashboard: http://${config.host}:${config.port}/admin`);
  if (!auth.configured()) console.log('Admin password not set yet: run  node server/set-password.mjs');
});

export { server, db };
