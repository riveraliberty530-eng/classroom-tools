// Local preview of the dashboard with simulated data (not part of the website).
//   node dev/stats-dev.mjs
// Then open http://127.0.0.1:8787/admin and log in with the dev account in dev/dev-config.json.
// Uses its own database file (dev/data/dev-stats.db) — never your real data.
import { writeFileSync, existsSync, rmSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { openDb } from '../server/sqlite-db.mjs';
import { hashPassword } from '../server/auth.mjs';
import { dayOf } from '../server/stats-core.mjs';

const cfgFile = resolve('dev/dev-config.json');
const dbFile = resolve('dev/data/dev-stats.db');

// A throwaway local login, created once and kept in dev/dev-config.json.
let password;
if (existsSync(cfgFile)) {
  password = JSON.parse(readFileSync(cfgFile, 'utf8'))._devPassword;
} else {
  password = 'dev-' + randomBytes(6).toString('hex');
}
writeFileSync(cfgFile, JSON.stringify({
  _note: 'Local preview only. Never use this file or password on a real server.',
  _devPassword: password,
  port: 8787, siteDir: resolve('.'), dataFile: dbFile, secureCookie: false, trustProxy: false,
  tzOffsetHours: -5, adminUser: 'owner', passwordHash: hashPassword(password)
}, null, 2));

// Fresh simulated data: ~45 days, a growing number of teachers, some coming back.
if (existsSync(dbFile)) rmSync(dbFile);
const db = openDb(dbFile);
const TOOLS = [['noise-balls', 30], ['timer', 26], ['quiet-garden', 18], ['name-picker', 14], ['quiet-challenge', 10], ['group-maker', 7], ['dice', 5], ['voice-levels', 3]];
const COMPLETES = { timer: 0.7, 'quiet-challenge': 0.5, 'quiet-garden': 0.55 };
const MIC = { 'noise-balls': 1, 'quiet-challenge': 1, 'quiet-garden': 1 };
const pickTool = () => {
  let r = Math.random() * 113;
  for (const [t, w] of TOOLS) { if ((r -= w) < 0) return t; }
  return 'timer';
};
const teachers = [];
let n = 0;
db.transaction(() => {
  for (let d = 44; d >= 0; d--) {
    const ts = Date.now() - d * 864e5;
    const day = dayOf(ts, -5);
    const weekday = new Date(ts).getUTCDay() % 6 !== 0;
    for (let i = 0; i < (weekday ? 4 + (45 - d) / 6 : 1); i++) teachers.push({ aid: 'dev-' + randomBytes(8).toString('hex'), lang: Math.random() < 0.65 ? 'en' : 'zh' });
    const today = teachers.filter(() => Math.random() < (weekday ? 0.32 : 0.06));
    for (const t of today) {
      const sid = 'dev-' + randomBytes(8).toString('hex');
      // Spread visits over school hours (7:30–15:30 in the dashboard's UTC-5 time zone).
      const localHour = 7.5 + Math.random() * 8;
      const sessionTs = Math.min(Date.now() - 60e3, Date.parse(day + 'T00:00:00Z') + (localHour + 5) * 3600e3);
      const ins = (event, tool, num, detail) => { db.run('INSERT INTO events (ts, day, aid, sid, event, tool, num, detail, country, version, lang) VALUES (?,?,?,?,?,?,?,?,?,?,?)', sessionTs, day, t.aid, sid, event, tool, num, detail, Math.random() < 0.8 ? 'US' : 'CA', '0.3', t.lang); n++; };
      ins('page_view', 'home', null, null);
      for (let k = 0; k < 1 + Math.floor(Math.random() * 3); k++) {
        const tool = pickTool();
        ins('page_view', tool, null, null);
        ins('tool_open', tool, null, null);
        if (MIC[tool]) {
          if (Math.random() < 0.08) { ins('mic_error', tool, null, JSON.stringify({ code: ['denied', 'denied', 'nomic', 'busy'][Math.floor(Math.random() * 4)] })); continue; }
          ins('mic_ok', tool, null, null);
        }
        if (Math.random() < 0.8) {
          ins('tool_start', tool, null, null);
          if (COMPLETES[tool] && Math.random() < COMPLETES[tool]) ins('tool_complete', tool, null, null);
        }
        ins('active_time', tool, 60 + Math.round(Math.random() * 900), null);
      }
      if (Math.random() < 0.004) ins('js_error', 'quiet-garden', null, JSON.stringify({ msg: "Cannot read properties of undefined (reading 'scale')", src: 'quiet-garden.js:512' }));
    }
  }
});
// A few sample feedback messages
const fbRows = [
  [2, 'bug', '安静花园在我们教室的投影仪上，开麦后一直显示「太吵了」，调到 40 才正常。', null, 'quiet-garden', { ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/129 Safari/537.36', screen: '1920x1080', version: '0.3', lang: 'zh' }, 'new'],
  [20, 'idea', 'Could the timer show a big "5 minutes left" warning? My 3rd graders love the water style!', 'teacher@example.com', 'timer', { ua: 'Mozilla/5.0 (X11; CrOS x86_64) Chrome/128', screen: '1366x768', version: '0.3', lang: 'en' }, 'new'],
  [75, 'other', '谢谢！学生很喜欢小怪兽款式。', null, null, null, 'read'],
  [200, 'bug', 'Name picker wheel text is too small with 35 names.', null, 'name-picker', { ua: 'Mozilla/5.0 (Macintosh; Mac OS X 14) Safari/605', screen: '1440x900', version: '0.2', lang: 'en' }, 'done']
];
for (const [hoursAgo, kind, message, email, page, info, status] of fbRows) {
  db.run('INSERT INTO feedback (ts, kind, message, email, page, info, status) VALUES (?,?,?,?,?,?,?)', Date.now() - hoursAgo * 3600e3, kind, message, email, page, info ? JSON.stringify(info) : null, status);
}
db.close();
console.log('Simulated ' + n + ' events for ' + teachers.length + ' browsers.');
console.log('Login: user "owner", password is in dev/dev-config.json (_devPassword).');

process.env.CK_CONFIG = cfgFile;
await import('../server/node-server.mjs');
