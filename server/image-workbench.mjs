/* Image workbench: text-to-image and image-to-image for teachers.
 *
 *   basic  -> Grok Imagine, format "grok" (any logged-in member)
 *   pro    -> Grok Imagine by default; format "openai" is for another image model (Pro members)
 *
 * Rules:
 * - Every image costs money upstream, so generating needs a member login and costs credits
 *   (default: basic 0.1, pro 0.12 per image; workbench.basicCost / proCost in config.json).
 *   There is no free daily allowance. Credits are taken before the upstream call and given back
 *   if the call fails (see credits.mjs). The site owner (admin login) is not charged.
 * - Each model has a list of upstreams: a main one and 1–2 backups (workbench.basic / workbench.pro
 *   in config.json). If the main one is clearly unavailable (cannot connect, HTTP 5xx, 429, 401,
 *   403, 404) the same click tries the next one, and the failed upstream is skipped for 5 minutes.
 *   "Cannot connect" means no connection was made at all (refused, DNS, TLS). No switch after a
 *   timeout, a dropped connection, an unreadable reply or a rejected prompt (400/422): the first
 *   upstream may already have charged, or the next one would reject it too. One click is charged once, however many
 *   upstreams were tried; credits are refunded only if all of them fail.
 * - API keys are read from key files on the server. They are never sent to the browser and never printed.
 * - No retries on the same upstream.
 * - Generated images are returned to the browser only; nothing is written to disk.
 * - Upstream error details go to the server log only; the browser gets a short message.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { toMilli, formatCredits, balanceOf, holdCredits, settleHold, cancelHold } from './credits.mjs';
import { UpstreamError, SWITCH_STATUS, readUpstreams, networkError, tryUpstreams } from './upstreams.mjs';
import { readImageResponse } from './image-response.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const PAGE = readFileSync(join(here, 'workbench.html'));

const MAX_BODY = 9 * 1024 * 1024; // base64 image + prompt
const MAX_PROMPT = 1000;
const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
const UPSTREAM_TIMEOUT_MS = 300e3;
const MAX_PER_USER = 2; // images one member may have in progress at the same time
const MAX_RESULT_BYTES = 25 * 1024 * 1024; // a generated image downloaded from an upstream URL
// Request formats: 'grok' sends aspect_ratio; 'openai' uses automatic size.
const FORMATS = ['grok', 'openai'];
const ASPECTS = ['1:1', '16:9', '9:16', '4:3', '3:4'];
const IMAGE_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
const NO_STORE = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' };

/** The real image type from the first bytes (upstreams do not always say). */
function sniffMime(buf, fallback) {
  if (buf.length > 12) {
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
    if (buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg';
    if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  }
  return fallback;
}

class Fail extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function createWorkbench({ config, db, isAdmin, currentUser, isPro, readBody, send }) {
  const wb = config.workbench || {};
  // Price per image in milli-credits. A bad value in config.json stops the server instead of
  // silently charging the wrong amount.
  const prices = { basic: toMilli(wb.basicCost ?? '0.1'), pro: toMilli(wb.proCost ?? '0.12') };
  for (const [tier, p] of Object.entries(prices)) {
    if (!(p > 0)) throw new Error(`workbench.${tier}Cost must be a positive number with at most 3 decimals`);
  }
  // Images generated at the same time for the whole site (memory: ~10–20 MB each at the peak).
  const maxTotal = Math.max(1, Number(wb.maxConcurrent ?? 10));

  const upstreams = {
    // The old single-file settings (grokConfigFile / gptConfigFile) still work.
    basic: readUpstreams(wb.basic, wb.grokConfigFile, { section: 'workbench', tier: 'basic', format: 'grok', formats: FORMATS, model: 'grok-imagine-image-2.0', modelKey: 'image_model' }),
    pro: readUpstreams(wb.pro, wb.gptConfigFile, { section: 'workbench', tier: 'pro', format: 'openai', formats: FORMATS, model: 'gpt-image-2.5', modelKey: 'image_model' }),
  };
  const models = {
    basic: { available: upstreams.basic.length > 0, label: '基础模型' },
    pro: { available: upstreams.pro.length > 0, label: 'Pro 高级模型' },
  };
  for (const t of ['basic', 'pro']) {
    console.log(`[workbench] ${t}: ${upstreams[t].map(u => u.name).join(' → ') || '(not configured)'}`);
  }
  // Each upstream object keeps its own `downUntil` (memory only): skipped until then after a failure.

  function json(res, status, obj) {
    send(res, status, JSON.stringify(obj), { ...NO_STORE, 'content-type': 'application/json; charset=utf-8' });
  }

  /** Who is asking, and what they may use. */
  function access(req) {
    const admin = isAdmin(req);
    const user = currentUser(req);
    return { admin, user, pro: admin || (!!user && isPro(user)) };
  }

  /** One call to one upstream. Throws UpstreamError (message for the server log only). */
  async function callUpstream(u, { mode, prompt, aspect, image }) {
    const url = u.base + (mode === 'text' ? '/images/generations' : '/images/edits');
    const fields = u.format === 'grok'
      ? { model: u.model, prompt, n: 1, response_format: 'b64_json', aspect_ratio: aspect }
      : { model: u.model, prompt, n: 1, size: 'auto', quality: 'auto', output_format: 'png' };
    let body;
    const headers = { Authorization: `Bearer ${u.key}`, 'User-Agent': 'classkit-workbench/1.0' };
    if (u.stream) {
      fields.stream = true;
      headers.Accept = 'text/event-stream';
    }
    if (mode === 'text') {
      body = JSON.stringify(fields);
      headers['Content-Type'] = 'application/json';
    } else {
      body = new FormData();
      for (const [k, v] of Object.entries(fields)) body.append(k, String(v));
      body.append('image', image.blob, 'source.' + image.ext);
    }
    const hide = (s) => String(s).split(u.key).join('***');
    let r;
    try {
      r = await fetch(url, { method: 'POST', headers, body, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
    } catch (e) {
      // Switch only if the request surely never reached the upstream (see upstreams.mjs).
      throw networkError(e, hide);
    }
    if (!r.ok) {
      let text;
      try { text = await r.text(); } catch (e) { throw networkError(e, hide); }
      throw new UpstreamError(`HTTP ${r.status}: ${hide(text).slice(0, 300)}`, SWITCH_STATUS.has(r.status));
    }
    let resp;
    try {
      resp = await readImageResponse(r);
    } catch (e) {
      // HTTP 200 but not JSON: the request did reach the upstream, so do not generate again elsewhere.
      throw new UpstreamError('unreadable image reply: ' + hide(e.message).slice(0, 200), false);
    }
    // Generation succeeded upstream (and was charged); if the image itself cannot be read, do not
    // generate again elsewhere.
    try {
      return await imageFromResponse(resp);
    } catch (e) {
      throw new UpstreamError(e.message, false);
    }
  }

  /** Tries the upstreams of a model in order, healthy ones first. Returns { b64, mime, upstream }. */
  async function generateWithFailover(tier, request) {
    const { result, upstream } = await tryUpstreams(upstreams[tier], (u) => callUpstream(u, request), `workbench ${tier}/${request.mode}`);
    return { ...result, upstream: upstream.name };
  }

  /** Returns { b64, mime }. Accepts b64_json, or an https URL that we download. */
  async function imageFromResponse(resp) {
    const item = Array.isArray(resp.data) ? resp.data[0] : resp;
    if (item && item.b64_json) {
      const buf = Buffer.from(item.b64_json, 'base64');
      return { b64: buf.toString('base64'), mime: sniffMime(buf, 'image/png') };
    }
    if (item && item.url && /^https:\/\//.test(item.url)) {
      const r = await fetch(item.url, { signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
      if (!r.ok) throw new Error(`image download HTTP ${r.status}`);
      if (!r.url.startsWith('https://')) throw new Error('image download was redirected to a non-https address');
      if (Number(r.headers.get('content-length') || 0) > MAX_RESULT_BYTES) throw new Error('image download too large');
      // Read piece by piece and stop at the size limit (the length header may be missing or wrong).
      const parts = [];
      let size = 0;
      for await (const chunk of r.body) {
        size += chunk.length;
        if (size > MAX_RESULT_BYTES) throw new Error('image download too large');
        parts.push(chunk);
      }
      const buf = Buffer.concat(parts);
      return { b64: buf.toString('base64'), mime: sniffMime(buf, 'image/png') };
    }
    throw new Error('no image data in reply');
  }

  /** Validates the uploaded reference image (data URL). */
  function parseImage(dataUrl) {
    const m = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
    if (!m) throw new Fail(400, '参考图片格式不对，请上传 PNG、JPG 或 WebP');
    const bytes = Buffer.from(m[2], 'base64');
    if (bytes.length > MAX_IMAGE_BYTES) throw new Fail(400, '参考图片超过 6MB，请压缩后再上传');
    return { blob: new Blob([bytes], { type: m[1] }), ext: IMAGE_TYPES[m[1]] };
  }

  // Images being generated right now (each holds up to ~9 MB upload + the result in memory).
  let inFlight = 0;
  const inFlightByUser = new Map(); // user id -> count

  async function generate(req, res) {
    // Everything that can refuse the request is checked BEFORE reading a body of up to 9 MB,
    // so nobody can tie up memory with uploads that will be refused anyway.
    const who = access(req);
    if (!who.admin && !who.user) throw new Fail(401, '请先登录账号再生成图片。 (Please log in first.)');
    if (!String(req.headers['content-type'] || '').startsWith('application/json')) throw new Fail(415, '请求格式不对');
    if (!who.admin && balanceOf(db, who.user.id) < Math.min(prices.basic, prices.pro)) {
      throw new Fail(402, `点数不足：你的余额是 ${formatCredits(balanceOf(db, who.user.id))}。 (Not enough credits.)`);
    }
    return withSlot(who, () => generateOne(req, res, who));
  }

  /** Runs fn while holding one of the "images in progress" places (per member and site-wide). */
  async function withSlot(who, fn) {
    const uid = who.user ? who.user.id : 'admin';
    if ((inFlightByUser.get(uid) || 0) >= MAX_PER_USER) {
      throw new Fail(429, `你已经有 ${MAX_PER_USER} 张图正在生成，请等它们完成后再试。`);
    }
    if (inFlight >= maxTotal) {
      throw new Fail(503, '现在生成图片的人很多，请过一会儿再试（没有扣点数）。');
    }
    inFlight++;
    inFlightByUser.set(uid, (inFlightByUser.get(uid) || 0) + 1);
    try {
      return await fn();
    } finally {
      inFlight--;
      const n = inFlightByUser.get(uid) - 1;
      if (n > 0) inFlightByUser.set(uid, n); else inFlightByUser.delete(uid);
    }
  }

  async function generateOne(req, res, who) {
    let body;
    try {
      body = JSON.parse(await readBody(req, MAX_BODY));
    } catch (e) {
      throw new Fail(413, '请求太大或格式不对');
    }
    if (!body || typeof body !== 'object') throw new Fail(400, '请求内容不对');
    const tier = body.model === 'pro' ? 'pro' : 'basic';
    const mode = body.mode === 'image' ? 'image' : 'text';
    const prompt = String(body.prompt || '').trim();
    const aspect = ASPECTS.includes(body.aspect) ? body.aspect : '16:9';
    if (!prompt) throw new Fail(400, '请先写提示词');
    if (prompt.length > MAX_PROMPT) throw new Fail(400, `提示词不能超过 ${MAX_PROMPT} 字`);
    const image = mode === 'image' ? parseImage(body.image) : null;
    const out = await makeImage(who, { tier, mode, prompt, aspect, image });
    return json(res, 200, { model: tier, mode, mime: out.mime, image: `data:${out.mime};base64,${out.b64}`, cost: out.cost, balance: out.balance });
  }

  /** Charges, generates (with backups) and refunds on failure. Throws Fail. Used by the page and
   *  by the classroom assistant's image tool. */
  async function makeImage(who, { tier, mode, prompt, aspect, image }) {
    if (tier === 'pro' && !who.pro) throw new Fail(403, 'Pro 高级模型只对 Pro 会员开放。基础模型仍可使用。');
    if (!models[tier].available) throw new Fail(503, '这个模型暂时没有配置好，请稍后再试');

    // Charge before the upstream call (one atomic update, so two clicks at once cannot overspend).
    // The charge stays "pending" until the image is delivered; if the server restarts meanwhile,
    // it is refunded at the next start-up (credits.mjs refundInterrupted).
    const price = prices[tier];
    const note = `${tier} ${mode === 'image' ? 'image-to-image' : 'text-to-image'}`;
    const charged = !who.admin;
    const hold = charged ? holdCredits(db, who.user.id, price, note) : 0;
    if (charged && !hold) {
      throw new Fail(402, `点数不足：这次需要 ${formatCredits(price)} 点，你的余额是 ${formatCredits(balanceOf(db, who.user.id))}。 (Not enough credits.)`);
    }

    try {
      const out = await generateWithFailover(tier, { mode, prompt, aspect, image });
      if (hold) settleHold(db, hold);
      return {
        mime: out.mime, b64: out.b64,
        cost: charged ? formatCredits(price) : '0',
        balance: charged ? formatCredits(balanceOf(db, who.user.id)) : null,
      };
    } catch (e) {
      // No image, so give the credits back (for any error, not only upstream ones).
      if (hold) cancelHold(db, hold, note + ' failed');
      if (!(e instanceof UpstreamError)) throw e;
      const why = e.message === 'timeout' ? '生成超时'
        : /^HTTP (400|422)\b/.test(e.message) ? '生图服务拒绝了这次请求（提示词或参考图可能不符合要求，请修改后再试）'
        : '生图服务暂时出错';
      throw new Fail(502, why + '，点数已退回。如果一直失败，请用反馈告诉我们。');
    }
  }

  function info(req, res) {
    const who = access(req);
    json(res, 200, {
      models: { basic: { available: models.basic.available, label: models.basic.label }, pro: { available: models.pro.available, label: models.pro.label } },
      prices: { basic: formatCredits(prices.basic), pro: formatCredits(prices.pro) },
      loggedIn: who.admin || !!who.user,
      pro: who.pro,
      admin: who.admin,
      balance: who.user ? formatCredits(balanceOf(db, who.user.id)) : null,
      aspects: ASPECTS,
    });
  }

  /** Routes: GET /workbench, GET /api/workbench/info, POST /api/workbench/generate */
  async function handleWorkbench(req, res, url) {
    if (url.pathname === '/workbench' && req.method === 'GET') {
      return send(res, 200, PAGE, { ...NO_STORE, 'content-type': 'text/html; charset=utf-8' });
    }
    try {
      if (url.pathname === '/api/workbench/info' && req.method === 'GET') return info(req, res);
      if (url.pathname === '/api/workbench/generate' && req.method === 'POST') return await generate(req, res);
    } catch (e) {
      if (e instanceof Fail) return json(res, e.status, { error: e.message });
      console.error('[workbench] ' + (e && e.stack ? e.stack : e));
      return json(res, 500, { error: '服务器出错，请稍后再试' });
    }
    return send(res, 404, 'Not found', { 'content-type': 'text/plain' });
  }
  /** How many images are being made right now (the server waits for them before shutting down). */
  handleWorkbench.inFlight = () => inFlight;
  /** For the classroom assistant: make one text-to-image picture for this person (same prices,
   *  limits, backups and refunds as the page). who = { admin, user, pro }. Throws an error with
   *  .status and a message that can be shown to the teacher. */
  handleWorkbench.makeImageFor = (who, { tier, prompt, aspect }) => {
    const p = String(prompt || '').trim().slice(0, MAX_PROMPT);
    if (!p) return Promise.reject(new Fail(400, '图片描述是空的'));
    return withSlot(who, () => makeImage(who, { tier, mode: 'text', prompt: p, aspect: ASPECTS.includes(aspect) ? aspect : '16:9', image: null }));
  };
  handleWorkbench.imagePrices = () => ({ ...prices });
  return handleWorkbench;
}
