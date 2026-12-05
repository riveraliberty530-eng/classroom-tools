// No external messages: verify TLS settings, secret handling and failed-code invalidation.
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { createMailer, MailNotConfigured, MailDeliveryError } from '../server/mailer.mjs';
import { openDb } from '../server/sqlite-db.mjs';
import { createAccounts } from '../server/accounts.mjs';

const dir = mkdtempSync(resolve('dev/data/mail-'));
const keyFile = resolve(dir, 'secret.json');
writeFileSync(keyFile, JSON.stringify({ user: 'sender@example.test', password: 'secret-test-only' }));
let passed = 0;
const ok = name => { passed++; console.log('PASS ' + name); };
const config = { secureCookie: true, mail: { provider: 'smtp', host: 'smtp.163.com', port: 465, keyFile } };
try {
  await assert.rejects(createMailer({}).send('a@b.test', 's', 't'), MailNotConfigured);
  await assert.rejects(createMailer({ secureCookie: true, mail: { provider: 'log' } }).send('a@b.test', 's', 't'), MailNotConfigured);
  ok('disabled and production-log mode do not send');
  let options, defaults, message;
  const mailer = createMailer(config, { createTransport: (opts, defs) => {
    options = opts; defaults = defs;
    return { sendMail: async msg => { message = msg; return { accepted: [msg.to], rejected: [] }; } };
  } });
  assert.equal(await mailer.send('a@b.test', '注册验证码', '123456'), true);
  assert.equal(options.secure, true); assert.equal(options.requireTLS, true);
  assert.equal(options.tls.rejectUnauthorized, true); assert.equal(options.debug, false);
  assert.equal(defaults.from.address, 'sender@example.test'); assert.equal(message.to, 'a@b.test');
  assert.equal(options.disableFileAccess, true); assert.equal(options.disableUrlAccess, true);
  ok('TLS, verified certificates, fixed sender and disabled debug/content access');
  await assert.rejects(mailer.send('a@b.test\r\nBcc: x@y.test', 's', 't'), MailDeliveryError);
  ok('header injection refused');
  for (const result of [{ accepted: [], rejected: ['a@b.test'] }, new Error('secret-test-only 123456 AUTH raw-response')]) {
    const m = createMailer(config, { createTransport: () => ({ sendMail: async () => {
      if (result instanceof Error) throw result; return result;
    } }) });
    await assert.rejects(m.send('a@b.test', 's', 't'), e => e instanceof MailDeliveryError && !/secret-test-only|123456|AUTH|raw-response/.test(e.message));
  }
  ok('rejection and raw provider error become safe errors');
  const limited = createMailer({ ...config, mail: { ...config.mail, maxPerDay: 1 } }, { createTransport: () => ({ sendMail: async m => ({ accepted: [m.to] }) }) });
  await limited.send('a@b.test', 's', 't');
  await assert.rejects(limited.send('a@b.test', 's', 't'), /limit/);
  ok('global daily attempt budget');
  let release;
  const waiting = new Promise(r => { release = r; });
  const parallel = createMailer(config, { createTransport: () => ({ sendMail: async m => { await waiting; return { accepted: [m.to] }; } }) });
  const one = parallel.send('a@b.test', 's', 't'), two = parallel.send('b@b.test', 's', 't');
  await assert.rejects(parallel.send('c@b.test', 's', 't'), /busy/);
  release(); await Promise.all([one, two]);
  ok('concurrent send cap');
  const db = openDb(':memory:');
  try {
    let sentCode;
    let status;
    const accounts = createAccounts({ db, config, mailer: { send: async (_to, _subject, text) => {
      sentCode = /验证码是 (\d{6})/.exec(text)[1]; throw new MailDeliveryError('safe failure');
    } }, send: (_res, code) => { status = code; }, readBody: async req => JSON.stringify(req.body), clientAddr: () => '127.0.0.1' });
    const req = { method: 'POST', headers: { 'content-type': 'application/json' }, body: { email: 'a@b.test' } };
    await accounts.handle(req, {}, { pathname: '/api/account/register/send-code' });
    assert.equal(status, 503);
    assert.equal(db.get('SELECT used FROM account_codes').used, 1);
    await accounts.handle({ ...req, body: { email: 'a@b.test', code: sentCode, password: 'abc12345', agree: true } }, {}, { pathname: '/api/account/register' });
    assert.equal(status, 400);
    await accounts.handle(req, {}, { pathname: '/api/account/register/send-code' });
    assert.equal(status, 429);
    ok('failed delivery invalidates code while preserving cooldown');
  } finally { db.close(); }
  console.log(`${passed} mail checks passed`);
} finally { rmSync(dir, { recursive: true, force: true }); }
