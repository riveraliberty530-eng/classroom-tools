/* Owner tool: credits and payments (no online payment system yet).
 *
 *   node server/credits-admin.mjs status       someone@example.com
 *   node server/credits-admin.mjs add          someone@example.com 10   "reason"   (gift: adds 10 credits, no rebate)
 *   node server/credits-admin.mjs remove       someone@example.com 2.5  "reason"   (never below 0)
 *   node server/credits-admin.mjs history      someone@example.com
 *
 * A teacher PAID you (e.g. by Zelle) — book it as a payment, so their inviter gets the rebate:
 *   node server/credits-admin.mjs purchase     someone@example.com 9.99 100 ORDER-REF "note"   ($9.99 for 100 credits)
 *   node server/credits-admin.mjs pro-purchase someone@example.com 4.99 30  ORDER-REF "note"   ($4.99 for 30 Pro days)
 *   node server/credits-admin.mjs purchases    someone@example.com
 *   node server/credits-admin.mjs reverse      ORDER-REF        (refund you approved: takes back credits/Pro days
 *                                                                and the inviter's rebate, as far as still there)
 * ORDER-REF: any unique text, e.g. the payment app's transaction id. The same one cannot be booked twice.
 * Payments need "referral.creditsPerUSD" in config.json (see server/README.md).
 *
 * Amounts may have up to 3 decimals (0.1, 0.12, 2.5). Every change is written to the credit history.
 * Reads the same server/config.json as the website (or the file in CK_CONFIG).
 */
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './sqlite-db.mjs';
import { normalizeEmail } from './accounts.mjs';
import { toMilli, formatCredits, balanceOf, addCredits, removeCredits, history } from './credits.mjs';
import { referralSettings, recordPurchase, reversePurchase } from './referrals.mjs';

const MAX_ADD = 10000; // a typo guard: one command adds at most this many credits
const MAX_USD = 10000;

const here = dirname(fileURLToPath(import.meta.url));
const configFile = process.env.CK_CONFIG || join(here, 'config.json');
const config = Object.assign(
  { dataFile: 'data/stats.db' },
  existsSync(configFile) ? JSON.parse(readFileSync(configFile, 'utf8')) : {}
);
const db = openDb(resolve(here, config.dataFile));
const args = process.argv.slice(2);
const cmd = args[0];

function fail(msg) {
  console.error(msg);
  db.close();
  process.exit(1);
}
function member(raw) {
  const email = normalizeEmail(raw);
  const u = email && db.get('SELECT * FROM users WHERE email = ?', email);
  if (!u) fail('No account with that email (or the email is not valid).');
  return u;
}
function credits(raw) {
  const milli = toMilli(raw);
  if (!(milli > 0)) fail('Amount must be a positive number with at most 3 decimals, e.g. 10 or 0.12');
  if (milli > MAX_ADD * 1000) fail(`Amount is too large (max ${MAX_ADD} per command).`);
  return milli;
}
function cents(raw) {
  if (!/^\d+(\.\d{1,2})?$/.test(String(raw || ''))) fail('Amount paid must be US dollars like 9.99');
  const c = Math.round(Number(raw) * 100);
  if (!(c > 0) || c > MAX_USD * 100) fail(`Amount paid must be between 0.01 and ${MAX_USD} dollars.`);
  return c;
}
const show = (u) => console.log(JSON.stringify({ email: u.email, credits: formatCredits(balanceOf(db, u.id)) }, null, 2));
const usd = (c) => '$' + (c / 100).toFixed(2);

const COMMANDS = ['status', 'add', 'remove', 'history', 'purchase', 'pro-purchase', 'purchases', 'reverse'];
if (!COMMANDS.includes(cmd)) fail('Usage: credits-admin.mjs ' + COMMANDS.join('|') + ' ...  (see the top of this file)');

try {
  if (cmd === 'status') show(member(args[1]));
  if (cmd === 'add') {
    const u = member(args[1]);
    addCredits(db, u.id, credits(args[2]), 'grant', args.slice(3).join(' ').trim() || 'added by owner');
    show(u);
  }
  if (cmd === 'remove') {
    const u = member(args[1]);
    const removed = removeCredits(db, u.id, credits(args[2]), args.slice(3).join(' ').trim() || 'removed by owner');
    console.log(`removed ${formatCredits(removed)}`);
    show(u);
  }
  if (cmd === 'history') {
    const u = member(args[1]);
    for (const h of history(db, u.id, 50)) {
      const d = formatCredits(h.delta);
      console.log(`${new Date(h.ts).toISOString()}  ${h.kind.padEnd(8)} ${(h.delta > 0 ? '+' : '') + d}`.padEnd(48) + `balance ${formatCredits(h.balance)}  ${h.note || ''}`);
    }
  }
  if (cmd === 'purchase' || cmd === 'pro-purchase') {
    const u = member(args[1]);
    const paid = cents(args[2]);
    const isPro = cmd === 'pro-purchase';
    let days = 0;
    if (isPro) {
      days = Number(args[3]);
      if (!Number.isInteger(days) || days < 1 || days > 3660) fail('Pro days must be a whole number from 1 to 3660.');
    }
    const p = recordPurchase(db, referralSettings(config), {
      userId: u.id, kind: isPro ? 'pro' : 'credits', usdCents: paid,
      creditsMilli: isPro ? 0 : credits(args[3]), proDays: days,
      orderRef: args[4], note: args.slice(5).join(' ').trim() || null,
    });
    console.log(`booked order ${p.order_ref}: ${usd(p.usd_cents)} -> ` + (isPro ? `${p.pro_days} Pro days` : `${formatCredits(p.credits_milli)} credits`));
    if (p.rebate_user_id) {
      const inv = db.get('SELECT email FROM users WHERE id = ?', p.rebate_user_id);
      console.log(`rebate: ${formatCredits(p.rebate_milli)} credits to the inviter ${inv ? inv.email : '#' + p.rebate_user_id}`);
    }
    show(u);
  }
  if (cmd === 'purchases') {
    const u = member(args[1]);
    for (const p of db.all('SELECT * FROM purchases WHERE user_id = ? ORDER BY id DESC', u.id)) {
      const what = p.kind === 'pro' ? `${p.pro_days} Pro days` : `${formatCredits(p.credits_milli)} credits`;
      console.log(`${new Date(p.ts).toISOString()}  ${p.order_ref}  ${usd(p.usd_cents)}  ${what}` +
        (p.rebate_milli ? `  rebate ${formatCredits(p.rebate_milli)}` : '') + (p.reversed_at ? '  REVERSED' : ''));
    }
  }
  if (cmd === 'reverse') {
    const r = reversePurchase(db, args[1]);
    console.log(JSON.stringify({
      order: args[1],
      creditsTakenBack: formatCredits(r.creditsTaken),
      creditsAlreadyUsed: formatCredits(r.creditsMissing),
      proDaysTakenBack: r.proDaysTaken,
      rebateTakenBack: formatCredits(r.rebateTaken),
      rebateAlreadyUsed: formatCredits(r.rebateMissing),
    }, null, 2));
    if (r.creditsMissing || r.rebateMissing) console.log('Note: some credits were already used and could not be taken back.');
  }
} catch (e) {
  fail('Error: ' + e.message);
}
db.close();
