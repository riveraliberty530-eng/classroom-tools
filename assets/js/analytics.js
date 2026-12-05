/* Anonymous usage statistics for the owner's dashboard.
   - OFF unless CK_CONFIG.analyticsEndpoint is set (and never from file:// pages).
   - Respects the browser's "Do Not Track" and the opt-out switch on the home page.
   - Sends no personal data: no names, no class lists, no audio, no IP address is stored.
     Each browser gets a random ID so returning visits can be counted. */
(function () {
  'use strict';

  var cfg = window.CK_CONFIG || {};
  var endpoint = cfg.analyticsEndpoint || '';
  var page = '';
  var queue = [];
  var once = {};
  var errors = 0;

  function optedOut() {
    return CK.store.get('noTrack', false) || navigator.doNotTrack === '1' || window.doNotTrack === '1';
  }
  function computeEnabled() {
    return !!endpoint && location.protocol !== 'file:' && !optedOut();
  }
  var enabled = computeEnabled();

  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
  }
  function anonId() {
    var id = CK.store.get('aid', null);
    if (!id) {
      id = uuid();
      CK.store.set('aid', id);
    }
    return id;
  }
  var sessionId = (function () {
    try {
      var s = sessionStorage.getItem('ck.sid');
      if (!s) {
        s = uuid();
        sessionStorage.setItem('ck.sid', s);
      }
      return s;
    } catch (e) {
      return uuid();
    }
  })();

  /** Keep properties small and simple: at most 6 keys, short strings, numbers, booleans. */
  function clean(props) {
    var out = {};
    Object.keys(props || {}).slice(0, 6).forEach(function (k) {
      var v = props[k];
      if (typeof v === 'string') out[k] = v.slice(0, 120);
      else if (typeof v === 'number' && isFinite(v)) out[k] = Math.round(v * 100) / 100;
      else if (typeof v === 'boolean') out[k] = v;
    });
    return out;
  }

  function flush(useBeacon) {
    if (!enabled || !queue.length) return;
    var body = JSON.stringify({ aid: anonId(), sid: sessionId, v: cfg.version || '', lang: CK.lang, ev: queue.splice(0, 50) });
    // text/plain keeps this a "simple" request (no CORS preflight).
    if (useBeacon && navigator.sendBeacon) {
      navigator.sendBeacon(endpoint, new Blob([body], { type: 'text/plain' }));
    } else {
      fetch(endpoint, { method: 'POST', body: body, keepalive: true, headers: { 'Content-Type': 'text/plain' } }).catch(function () {});
    }
  }

  /** Record an event. Event names used by the dashboard:
      page_view, tool_open, tool_start, tool_complete, mic_ok, mic_error, js_error, active_time,
      and (reserved for paid features) paywall_view, checkout_start, payment_success. */
  CK.track = function (event, props) {
    if (!enabled) return;
    queue.push({ e: String(event).slice(0, 40), t: Date.now(), p: clean(props) });
    if (queue.length >= 20) flush();
  };
  /** Same, but at most once per page load per event+tool (e.g. "this tool was actually used"). */
  CK.trackOnce = function (event, props) {
    var key = event + '|' + ((props && props.tool) || '');
    if (once[key]) return;
    once[key] = true;
    CK.track(event, props);
  };

  CK.analytics = {
    configured: !!endpoint,
    isOn: function () { return enabled; },
    setOptOut: function (off) {
      CK.store.set('noTrack', !!off);
      enabled = computeEnabled();
    }
  };

  /* "Effective use time": how long the tool page was actually visible on screen. */
  var visibleMs = 0;
  var visibleSince = document.visibilityState === 'visible' ? performance.now() : null;
  function sendActiveTime() {
    if (visibleSince != null) {
      visibleMs += performance.now() - visibleSince;
      visibleSince = null;
    }
    var sec = Math.round(visibleMs / 1000);
    visibleMs = 0;
    if (sec >= 5 && page && page !== 'home' && page !== 'privacy') CK.track('active_time', { tool: page, sec: Math.min(sec, 4 * 3600) });
  }
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') {
      sendActiveTime();
      flush(true);
    } else {
      visibleSince = performance.now();
    }
  });
  window.addEventListener('pagehide', function () {
    sendActiveTime();
    flush(true);
  });

  /* Script errors (first 5 per page), so problems show up on the dashboard. */
  function reportError(msg, src) {
    if (errors++ >= 5) return;
    CK.track('js_error', { tool: page, msg: String(msg || 'error'), src: String(src || '') });
  }
  window.addEventListener('error', function (e) {
    reportError(e.message, (e.filename || '').split('/').pop() + ':' + (e.lineno || 0));
  });
  window.addEventListener('unhandledrejection', function (e) {
    var r = e.reason;
    reportError((r && (r.message || r.code)) || r, 'promise');
  });

  document.addEventListener('DOMContentLoaded', function () {
    page = document.body.getAttribute('data-page') || '';
    CK.track('page_view', { page: page });
    if (CK.TOOLS.some(function (t) { return t.id === page; })) CK.track('tool_open', { tool: page });
  });

  if (enabled) setInterval(function () { flush(); }, 10000);
})();
