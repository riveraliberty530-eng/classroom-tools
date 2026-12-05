/* Owner tool: give or remove Pro membership (no payment yet).
 *
 *   node server/grant-pro.mjs status  someone@example.com
 *   node server/grant-pro.mjs grant   someone@example.com 30      (adds 30 days; stacks on existing time)
 *   node server/grant-pro.mjs revoke  someone@example.com
 *
 * Reads the same server/config.json as the website (or the file in CK_CONFIG).
 */
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './sqlite-db.mjs';
import { normalizeEmail } from './accounts.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const configFile = process.env.CK_CONFIG || join(here, 'config.json');
const config = Object.assign(
  { dataFile: 'data/stats.db' },
  existsSync(configFile) ? JSON.parse(readFileSync(configFile, 'utf8')) : {}
);
const db = openDb(resolve(here, config.dataFile));

const [cmd, rawEmail, rawDays] = process.argv.slice(2);
const email = normalizeEmail(rawEmail);
const user = email && db.get('SELECT * FROM users WHERE email = ?', email);

function show(u) {
  const active = u.plan === 'pro' && u.pro_until && u.pro_until > Date.now();
  const until = u.pro_until ? new Date(u.pro_until).toISOString() : '—';
  console.log(JSON.stringify({ email: u.email, plan: active ? 'pro' : 'free', proUntil: until }, null, 2));
}

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

if (!['status', 'grant', 'revoke'].includes(cmd)) fail('Usage: grant-pro.mjs status|grant|revoke <email> [days]');
if (!user) fail('No account with that email (or the email is not valid).');

if (cmd === 'status') show(user);
if (cmd === 'grant') {
  const days = Number(rawDays);
  if (!Number.isInteger(days) || days < 1 || days > 730) fail('Days must be a whole number from 1 to 730.');
  const base = Math.max(Date.now(), user.pro_until || 0);
  const until = base + days * 24 * 3600e3;
  db.run("UPDATE users SET plan = 'pro', pro_until = ? WHERE id = ?", until, user.id);
  show(db.get('SELECT * FROM users WHERE id = ?', user.id));
}
if (cmd === 'revoke') {
  // Keep the end date (now, or earlier if it had already ended): the 12-month inactivity rule
  // counts from the end of Pro.
  db.run("UPDATE users SET plan = 'free', pro_until = MIN(COALESCE(pro_until, ?), ?) WHERE id = ?", Date.now(), Date.now(), user.id);
  show(db.get('SELECT * FROM users WHERE id = ?', user.id));
}
db.close();
