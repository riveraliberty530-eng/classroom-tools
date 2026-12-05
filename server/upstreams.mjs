/* Shared by the image workbench and the classroom assistant: reading upstream API keys, and
 * "main + up to 2 backups" with automatic switching.
 *
 * Switching rule (same for images and chat): try the next upstream only when the current one is
 * clearly unusable and has surely not done (and charged for) the work: no connection at all
 * (refused / DNS / TLS), or HTTP 401, 403, 404, 408, 429, 5xx. Never after a timeout, a dropped
 * connection, an unreadable reply or a rejected request (400/422). A failed upstream is tried last
 * for 5 minutes. Keys are never logged or sent to the browser.
 */
import { readFileSync } from 'node:fs';

export const DOWN_MS = 5 * 60e3;
export const MAX_UPSTREAMS = 3;
// Network errors that mean the request never reached the upstream (no connection was made).
export const NOT_REACHED = /^(ECONNREFUSED|ENOTFOUND|EAI_AGAIN|EHOSTUNREACH|ENETUNREACH|UND_ERR_CONNECT_TIMEOUT|CERT_|ERR_TLS|ERR_SSL|UNABLE_TO_|DEPTH_ZERO|SELF_SIGNED)/;
export const SWITCH_STATUS = new Set([401, 403, 404, 408, 429, 500, 502, 503, 504]);

/** An upstream failure. `next` = true if trying the next upstream makes sense. */
export class UpstreamError extends Error {
  constructor(message, next) {
    super(message);
    this.next = next;
  }
}

/** Reads base_url + api_key from a key file ({"base_url": "...", "api_key": "..."}).
 *  Returns null if missing or still a placeholder. */
export function readKeyConfig(file, label, logTag = 'upstream') {
  if (!file) return null;
  try {
    const c = JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, ''));
    const base = String(c.base_url || '').trim().replace(/\/+$/, '');
    const key = String(c.api_key || '').trim();
    if (!base || !key || /replace|your-/i.test(key)) throw new Error('字段为空或仍是占位符');
    return { base: base.endsWith('/v1') ? base : base + '/v1', key, cfg: c };
  } catch (e) {
    console.warn(`[${logTag}] ${label} 不可用：${e.message}`); // never log the key itself
    return null;
  }
}

/** Builds the upstream list of one tier from config.json. Entries whose key file is missing are
 *  left out with a warning.
 *  defaults: { section, tier, format, formats, model, modelKey (key-file field to fall back to) } */
export function readUpstreams(list, fallbackFile, defaults) {
  const entries = Array.isArray(list) && list.length ? list : (fallbackFile ? [{ keyFile: fallbackFile }] : []);
  const out = [];
  for (const [i, e] of entries.slice(0, MAX_UPSTREAMS).entries()) {
    const name = String(e.name || `${defaults.tier}-${i + 1}`);
    const format = e.format || defaults.format;
    if (defaults.formats && !defaults.formats.includes(format)) {
      throw new Error(`${defaults.section}.${defaults.tier}[${i}].format must be ${defaults.formats.join(' or ')}`);
    }
    const conf = readKeyConfig(e.keyFile, `${defaults.tier}/${name}`, defaults.section);
    if (!conf) continue;
    const model = String(e.model || (defaults.modelKey && conf.cfg[defaults.modelKey]) || defaults.model || '');
    if (!model) { console.warn(`[${defaults.section}] ${defaults.tier}/${name}: no model name set, skipped`); continue; }
    out.push({ name, format, base: conf.base, key: conf.key, model, stream: e.stream === true });
  }
  return out;
}

/** Healthy upstreams first (in config order), then the ones marked down, as a last resort. */
export function orderUpstreams(list, now = Date.now()) {
  return [...list.filter(u => !(u.downUntil > now)), ...list.filter(u => u.downUntil > now)];
}

/** Turns a fetch() failure into an UpstreamError with the switching rule applied. */
export function networkError(e, hide = (s) => s) {
  if (e.name === 'TimeoutError') return new UpstreamError('timeout', false);
  if (e.name === 'AbortError') return new UpstreamError('aborted', false);
  const code = String(e.cause?.code || e.code || '');
  return new UpstreamError('network: ' + hide(code || e.message), NOT_REACHED.test(code));
}

/** Runs fn(upstream) on each upstream in order until one succeeds or a failure says "do not
 *  switch". Marks failed upstreams as down. Returns { result, upstream }. */
export async function tryUpstreams(list, fn, logLabel) {
  let last;
  for (const u of orderUpstreams(list)) {
    try {
      const result = await fn(u);
      u.downUntil = 0;
      if (u !== list[0]) console.log(`[${logLabel}] served by backup ${u.name}`);
      return { result, upstream: u };
    } catch (e) {
      if (!(e instanceof UpstreamError)) throw e;
      last = e;
      console.error(`[${logLabel}] via ${u.name} failed: ${e.message}${e.next ? ' → trying next' : ''}`);
      if (!e.next) break;
      u.downUntil = Date.now() + DOWN_MS;
    }
  }
  throw last || new UpstreamError('no upstream configured', false);
}
