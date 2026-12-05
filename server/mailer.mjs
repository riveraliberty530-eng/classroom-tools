/* Sends verification-code emails.
 *
 *   mail.provider = "none" (default) -> refuses to send. Nothing is logged.
 *   mail.provider = "log"            -> DEVELOPMENT ONLY. Prints the message to the server log.
 *   mail.provider = "smtp"           -> TLS SMTP; credentials are read from mail.keyFile.
 *
 * Never use "log" on a real server: anyone who can read the log could reset a password.
 * As a safety net, "log" only works when secureCookie is false (local http testing); with a
 * production config it behaves like "none".
 */

import { readFileSync } from 'node:fs';

export function createMailer(config, { createTransport } = {}) {
  let provider = String((config.mail && config.mail.provider) || 'none');
  if (provider === 'log' && config.secureCookie !== false) {
    console.warn('[mail] "log" mode is for local testing only (needs secureCookie: false). Mail is OFF.');
    provider = 'none';
  }

  const mail = config.mail || {};
  let transport;
  let inFlight = 0;
  let day = '', attempts = 0;
  const maxPerDay = Number(mail.maxPerDay ?? 100);
  async function smtp() {
    if (transport) return transport;
    const port = Number(mail.port ?? 465);
    if (!mail.host || ![465, 587].includes(port) || !Number.isInteger(maxPerDay) || maxPerDay < 1) {
      throw new MailNotConfigured('邮件配置不完整，暂时无法发送验证码。Email configuration is incomplete.');
    }
    let credentials;
    try { credentials = JSON.parse(readFileSync(mail.keyFile, 'utf8')); } catch {
      throw new MailNotConfigured('邮件授权配置不可用，暂时无法发送验证码。Email credentials are unavailable.');
    }
    if (!/^[^\s@<>\r\n]+@[^\s@<>\r\n]+\.[^\s@<>\r\n]+$/.test(credentials.user || '') ||
        typeof credentials.password !== 'string' || !credentials.password) {
      throw new MailNotConfigured('邮件授权配置不完整，暂时无法发送验证码。Email credentials are incomplete.');
    }
    const factory = createTransport || (await import('nodemailer')).default.createTransport;
    transport = factory({
      host: mail.host, port, secure: port === 465, requireTLS: true,
      tls: { minVersion: 'TLSv1.2', rejectUnauthorized: true },
      auth: { user: credentials.user, pass: credentials.password },
      connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 20000,
      logger: false, debug: false, pool: false,
      disableFileAccess: true, disableUrlAccess: true
    }, { from: { name: '课堂工具 ClassKit', address: credentials.user } });
    return transport;
  }

  return {
    provider,
    /** Returns true if the message was handed to a sender. Throws if email is not set up. */
    async send(to, subject, text) {
      if (provider === 'log') {
        console.log(`[mail:dev] to=${to} subject=${subject}\n${text}`);
        return true;
      }
      if (provider === 'none') {
        throw new MailNotConfigured('邮件服务还没有开通，暂时无法发送验证码。Email is not set up yet.');
      }
      if (provider === 'smtp') {
        // Reserve before awaits; count failed attempts too, to contain accidental bursts.
        if (inFlight >= 2) throw new MailDeliveryError('邮件服务忙，请稍后再试。Email sender is busy.');
        const today = new Date().toISOString().slice(0, 10);
        if (today !== day) { day = today; attempts = 0; }
        if (attempts >= maxPerDay) throw new MailDeliveryError('今日邮件发送额度已用完，请稍后再试。Daily email limit reached.');
        attempts++; inFlight++;
        try {
          if (!/^[^\s@<>\r\n]+@[^\s@<>\r\n]+\.[^\s@<>\r\n]+$/.test(to || '')) {
            throw new MailDeliveryError('收件邮箱格式不正确。Invalid email address.');
          }
          const sender = await smtp();
          const info = await sender.sendMail({ to, subject, text });
          if (!info.accepted?.some(a => String(a).toLowerCase() === to.toLowerCase()) || info.rejected?.length) {
            throw new MailDeliveryError('邮件未被接收，请稍后再试。Email was not accepted.');
          }
          return true; // Provider acceptance is not a guarantee of inbox delivery.
        } catch (e) {
          if (e instanceof MailNotConfigured || e instanceof MailDeliveryError) throw e;
          // Never expose SMTP responses, addresses, authorization codes or message bodies.
          throw new MailDeliveryError('验证码邮件发送失败，请稍后再试。Verification email could not be sent.');
        } finally { inFlight--; }
      }
      throw new MailNotConfigured(`邮件方式 "${provider}" 还没有实现。Mail provider "${provider}" is not implemented.`);
    }
  };
}

export class MailNotConfigured extends Error {}
export class MailDeliveryError extends Error {}
