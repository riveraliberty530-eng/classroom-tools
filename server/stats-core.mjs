/* ClassKit stats core: validating incoming events and computing dashboard numbers.
 * `db` is a small async wrapper (see sqlite-db.mjs): db.all(sql, ...args), db.get(sql, ...args), db.run(sql, ...args).
 * No personal data is stored: no names, class lists, audio or IP addresses.
 */
export const EVENTS = new Set([
  'page_view', 'tool_open', 'tool_start', 'tool_complete',
  'mic_ok', 'mic_error', 'js_error', 'active_time',
  'paywall_view', 'checkout_start', 'payment_success'
]);
const ID_RE = /^[A-Za-z0-9-]{8,64}$/;
const NAME_RE = /^[a-z0-9-]{1,30}$/;
export const MAX_BODY = 32 * 1024;
const MAX_EVENTS = 25; // the website sends at most 20 per request (assets/js/analytics.js)

/** Store a batch sent by assets/js/analytics.js. Returns an HTTP status code. */
export function collect(db, text, { tzOffsetHours = 0, country = '' } = {}) {
  if (text.length > MAX_BODY) return 413;
  let body;
  try {
    body = JSON.parse(text);
  } catch (e) {
    return 400;
  }
  if (!body || typeof body.aid !== 'string' || !ID_RE.test(body.aid) || !Array.isArray(body.ev)) return 400;

  const now = Date.now();
  const day = dayOf(now, tzOffsetHours);
  const sid = typeof body.sid === 'string' && ID_RE.test(body.sid) ? body.sid : null;
  const version = String(body.v || '').slice(0, 16);
  const lang = body.lang === 'zh' ? 'zh' : 'en';
  const cc = /^[A-Z]{2}$/.test(country) ? country : '';

  const rows = [];
  for (const ev of body.ev.slice(0, MAX_EVENTS)) {
    if (!ev || !EVENTS.has(ev.e)) continue;
    const p = ev.p && typeof ev.p === 'object' ? ev.p : {};
    const name = String(p.tool || p.page || '');
    const tool = NAME_RE.test(name) ? name : null;
    const num = typeof p.sec === 'number' && isFinite(p.sec) ? Math.max(0, Math.min(p.sec, 4 * 3600)) : null;
    const extra = {};
    for (const k of Object.keys(p).slice(0, 6)) {
      if (k === 'tool' || k === 'page' || k === 'sec') continue;
      const v = p[k];
      if (typeof v === 'string') extra[k] = v.slice(0, 120);
      else if (typeof v === 'number' || typeof v === 'boolean') extra[k] = v;
    }
    const detail = Object.keys(extra).length ? JSON.stringify(extra).slice(0, 400) : null;
    rows.push([now, day, body.aid, sid, ev.e, tool, num, detail, cc, version, lang]);
  }
  // Note: payment_success should eventually be recorded from the payment provider's
  // webhook on the server, not trusted from the browser — see README.md.
  if (rows.length) {
    db.transaction(() => {
      for (const r of rows) {
        db.run('INSERT INTO events (ts, day, aid, sid, event, tool, num, detail, country, version, lang) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', ...r);
      }
      // Server days only move forward, so "a later day than `last`" means one more visit day.
      db.run(`INSERT INTO visitors (aid, first, last, days) VALUES (?, ?, ?, 1)
              ON CONFLICT (aid) DO UPDATE SET days = days + (excluded.last > visitors.last),
                                              last = MAX(visitors.last, excluded.last)`, body.aid, day, day);
    });
  }
  return 204;
}

/** Delete statistics older than ~13 months, and handled feedback older than that (privacy). */
export function cleanup(db) {
  const cutoff = Date.now() - 400 * 864e5;
  db.run('DELETE FROM events WHERE ts < ?', cutoff);
  db.run('DELETE FROM visitors WHERE last < ?', dayOf(cutoff, 0));
  db.run("DELETE FROM feedback WHERE status = 'done' AND ts < ?", cutoff);
}

/** Fills the visitors table from stored events the first time (databases made before the table
 *  existed, or test data written straight into events). Does nothing once it has rows. */
export function ensureVisitors(db) {
  if (db.get('SELECT 1 AS x FROM visitors LIMIT 1') || !db.get('SELECT 1 AS x FROM events LIMIT 1')) return;
  db.run(`INSERT INTO visitors (aid, first, last, days)
          SELECT aid, MIN(day), MAX(day), COUNT(DISTINCT day) FROM events GROUP BY aid`);
}

/** How far back a single day can be picked on the dashboard. */
export const PICK_DAYS = 30;

/** Resolve a dashboard range: 'today', 'yesterday', one day 'YYYY-MM-DD' within the last
    PICK_DAYS days, or a number of days ending today. */
export function resolveRange(range, tzOffsetHours = 0) {
  const today = dayOf(Date.now(), tzOffsetHours);
  if (range === 'today') return { key: 'today', since: today, until: today, today };
  if (range === 'yesterday') {
    const y = shiftDay(today, -1);
    return { key: 'yesterday', since: y, until: y, today };
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(range))) {
    if (range <= today && range >= shiftDay(today, -(PICK_DAYS - 1))) return { key: range, since: range, until: range, today };
    range = '30'; // a date outside the allowed window: fall back to the default view
  }
  if (!/^\d{1,3}$/.test(String(range))) range = '30';
  const days = Math.max(1, Math.min(365, parseInt(range, 10) || 30));
  return { key: String(days), since: shiftDay(today, -(days - 1)), until: today, today };
}

/** Everything the dashboard shows for one range (see resolveRange). */
export function stats(db, range, tzOffsetHours = 0) {
  const { since, until, today } = range;
  const weekAgo = shiftDay(today, -7);
  const single = since === until;
  const tz = Number(tzOffsetHours) || 0;
  const all = (sql, ...a) => db.all(sql, ...a).map(nums);
  const one = (sql, ...a) => nums(db.get(sql, ...a));
  const IN = 'day >= ? AND day <= ?'; // every query below is limited to the range
  const r = [since, until];

  return {
    range: { key: range.key, since, until, today, days: daysBetween(since, until), single, pickMin: shiftDay(today, -(PICK_DAYS - 1)) },

    // 1. Is anyone using it?
    totals: one(`SELECT SUM(event = 'page_view') AS views, COUNT(DISTINCT aid) AS visitors, COUNT(DISTINCT sid) AS sessions
                 FROM events WHERE ${IN}`, ...r),
    daily: fillDays(
      since, until,
      all(`SELECT day, SUM(event = 'page_view') AS views, COUNT(DISTINCT aid) AS visitors
           FROM events WHERE ${IN} GROUP BY day ORDER BY day`, ...r),
      all(`SELECT e.day, COUNT(DISTINCT e.aid) AS revisits
           FROM events e JOIN visitors f ON f.aid = e.aid
           WHERE e.day >= ? AND e.day <= ? AND e.day > f.first GROUP BY e.day`, ...r)
    ),
    // For "today" / "yesterday": the same numbers per hour (0–23), in the dashboard's time zone.
    hourly: single ? fillHours(all(`
      SELECT CAST(strftime('%H', ts / 1000 + ? * 3600, 'unixepoch') AS INTEGER) AS hour,
             SUM(e.event = 'page_view') AS views, COUNT(DISTINCT e.aid) AS visitors,
             COUNT(DISTINCT CASE WHEN f.first < e.day THEN e.aid END) AS revisits
      FROM events e JOIN visitors f ON f.aid = e.aid
      WHERE e.day = ? GROUP BY hour`, tz, since)) : null,

    // 2. Which tools are popular?
    tools: all(`SELECT tool,
                       SUM(event = 'tool_open') AS opens,
                       SUM(event = 'tool_start') AS starts,
                       SUM(event = 'tool_complete') AS completes,
                       COUNT(DISTINCT CASE WHEN event = 'tool_open' THEN aid END) AS users,
                       COALESCE(SUM(CASE WHEN event = 'active_time' THEN num END), 0) AS seconds,
                       COUNT(DISTINCT CASE WHEN event = 'active_time' THEN sid END) AS timedSessions
                FROM events WHERE ${IN} AND tool IS NOT NULL AND tool NOT IN ('home', 'privacy')
                GROUP BY tool ORDER BY opens DESC`, ...r),

    // 3. Does it work smoothly?
    mic: one(`SELECT SUM(event = 'mic_ok') AS ok, SUM(event = 'mic_error') AS failed FROM events WHERE ${IN}`, ...r),
    micErrors: all(`SELECT json_extract(detail, '$.code') AS code, COUNT(*) AS n FROM events
                    WHERE event = 'mic_error' AND ${IN} GROUP BY code ORDER BY n DESC`, ...r),
    jsErrors: all(`SELECT json_extract(detail, '$.msg') AS msg, json_extract(detail, '$.src') AS src, tool,
                          COUNT(*) AS n, COUNT(DISTINCT aid) AS users, MAX(day) AS last
                   FROM events WHERE event = 'js_error' AND ${IN} GROUP BY msg, src, tool ORDER BY n DESC LIMIT 20`, ...r),
    active: one(`SELECT COALESCE(SUM(num), 0) AS seconds, COUNT(DISTINCT sid) AS sessions
                 FROM events WHERE event = 'active_time' AND ${IN}`, ...r),

    // 4. Do people come back? (first visit is measured over all stored history)
    visitors: one(`WITH f AS (SELECT aid, first, days FROM visitors),
                        w AS (SELECT DISTINCT aid FROM events WHERE ${IN})
                   SELECT COUNT(*) AS total, SUM(f.first >= ?) AS newcomers, SUM(f.first < ? OR f.days >= 2) AS revisits
                   FROM w JOIN f ON f.aid = w.aid`, ...r, since, since),
    // 7-day return rate: visitors whose first visit is in the range AND at least 7 days ago.
    retention: one(`WITH f AS (SELECT aid, first FROM visitors)
                    SELECT COUNT(*) AS cohort,
                           SUM(EXISTS (SELECT 1 FROM events e WHERE e.aid = f.aid AND e.day > f.first AND e.day <= date(f.first, '+7 day'))) AS back
                    FROM f WHERE f.first >= ? AND f.first <= ?`, since, until < weekAgo ? until : weekAgo),

    // 5. Can it make money? (reserved events; empty until paid features exist)
    money: all(`SELECT event, COUNT(*) AS n, COUNT(DISTINCT aid) AS users FROM events
                WHERE ${IN} AND event IN ('paywall_view', 'checkout_start', 'payment_success') GROUP BY event`, ...r),

    // Extra context
    langs: all(`SELECT lang, COUNT(DISTINCT aid) AS visitors FROM events WHERE ${IN} GROUP BY lang ORDER BY visitors DESC`, ...r),
    countries: all(`SELECT country, COUNT(DISTINCT aid) AS visitors FROM events WHERE ${IN} AND country != ''
                    GROUP BY country ORDER BY visitors DESC LIMIT 10`, ...r),
    versions: all(`SELECT version, COUNT(DISTINCT aid) AS visitors FROM events WHERE ${IN} GROUP BY version ORDER BY version DESC`, ...r)
  };
}

function daysBetween(a, b) {
  return Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 864e5) + 1;
}

/** All 24 hours, including hours with no visits. */
function fillHours(rows) {
  const by = Object.fromEntries(rows.map(r => [r.hour, r]));
  const out = [];
  for (let h = 0; h < 24; h++) {
    const r = by[h] || {};
    const visitors = r.visitors || 0;
    const returning = Math.min(r.revisits || 0, visitors);
    out.push({ hour: h, views: r.views || 0, visitors, returning, newcomers: visitors - returning });
  }
  return out;
}

export function dayOf(ms, tzOffsetHours) {
  return new Date(ms + (Number(tzOffsetHours) || 0) * 3600e3).toISOString().slice(0, 10);
}

export function shiftDay(day, n) {
  const d = new Date(day + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Every day in the range, including days with no visits (so charts don't skip gaps). */
function fillDays(since, today, daily, returningDaily) {
  const byDay = Object.fromEntries(daily.map(r => [r.day, r]));
  const ret = Object.fromEntries(returningDaily.map(r => [r.day, r.revisits]));
  const out = [];
  for (let d = since; d <= today; d = shiftDay(d, 1)) {
    const r = byDay[d] || {};
    const visitors = r.visitors || 0;
    const returning = Math.min(ret[d] || 0, visitors);
    out.push({ day: d, views: r.views || 0, visitors, returning, newcomers: visitors - returning });
  }
  return out;
}

/** SQLite gives SUM() of nothing as null and may return BigInt; normalise to plain numbers. */
const TEXT_COLS = new Set(['day', 'code', 'msg', 'src', 'tool', 'event', 'lang', 'country', 'version', 'last']);
function nums(row) {
  const out = {};
  for (const [k, v] of Object.entries(row || {})) {
    if (TEXT_COLS.has(k)) out[k] = v;
    else out[k] = typeof v === 'bigint' ? Number(v) : v == null ? 0 : v;
  }
  return out;
}

/* ------------------------------------------------------------------ feedback */

const KINDS = new Set(['bug', 'idea', 'other']);
const STATUSES = new Set(['new', 'read', 'done']);
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;

/** Save one message from the website's feedback dialog. Returns an HTTP status code. */
export function saveFeedback(db, text) {
  if (text.length > 8 * 1024) return 413;
  let b;
  try {
    b = JSON.parse(text);
  } catch (e) {
    return 400;
  }
  if (!b || typeof b !== 'object') return 400;
  if (b.website) return 204; // honeypot field: real people never fill it, bots do — pretend success
  const kind = KINDS.has(b.kind) ? b.kind : 'other';
  const message = typeof b.message === 'string' ? b.message.trim() : '';
  if (message.length < 5 || message.length > 2000) return 400;
  const email = typeof b.email === 'string' && EMAIL_RE.test(b.email.trim()) ? b.email.trim().slice(0, 254) : null;
  const page = typeof b.page === 'string' && NAME_RE.test(b.page) ? b.page : null;
  let info = null;
  if (b.info && typeof b.info === 'object') {
    const keep = {};
    for (const k of ['ua', 'screen', 'version', 'lang', 'theme']) {
      if (typeof b.info[k] === 'string') keep[k] = b.info[k].slice(0, 200);
    }
    info = JSON.stringify(keep);
  }
  db.run('INSERT INTO feedback (ts, kind, message, email, page, info) VALUES (?, ?, ?, ?, ?, ?)', Date.now(), kind, message, email, page, info);
  return 204;
}

/** Newest first. `status`: 'new' | 'read' | 'done' | 'all'. */
export function listFeedback(db, status = 'all', limit = 200) {
  const rows = STATUSES.has(status)
    ? db.all('SELECT * FROM feedback WHERE status = ? ORDER BY ts DESC LIMIT ?', status, limit)
    : db.all('SELECT * FROM feedback ORDER BY ts DESC LIMIT ?', limit);
  const counts = { new: 0, read: 0, done: 0 };
  for (const c of db.all('SELECT status, COUNT(*) AS n FROM feedback GROUP BY status')) counts[c.status] = Number(c.n);
  return {
    counts,
    items: rows.map(r => ({ ...r, id: Number(r.id), ts: Number(r.ts), info: r.info ? JSON.parse(r.info) : null }))
  };
}

/** Mark a message as new / read / done. Returns true if it existed. */
export function setFeedbackStatus(db, id, status) {
  if (!STATUSES.has(status) || !Number.isInteger(id)) return false;
  return Number(db.run('UPDATE feedback SET status = ? WHERE id = ?', status, id).changes) > 0;
}

/** Permanently delete one message (e.g. if someone asks for their message to be removed). */
export function deleteFeedback(db, id) {
  if (!Number.isInteger(id)) return false;
  return Number(db.run('DELETE FROM feedback WHERE id = ?', id).changes) > 0;
}
