/* Semester garden storage, shared by tools/semester-garden.html and the quiet tools.
 * Data lives only in this browser (localStorage). Each day has at most one plant.
 * Auto-recording is a Pro feature: the server (/api/account/me) decides, not this file.
 */
(function () {
  'use strict';
  var KEY = 'classkit.semesterGarden.v1';
  var MAX_DAYS = 200;

  function pad(n) { return String(n).padStart(2, '0'); }
  function fmt(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parse(s) { var p = String(s).split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]); }
  function addDays(s, n) { var d = parse(s); d.setDate(d.getDate() + n); return fmt(d); }
  function daysBetween(a, b) { return Math.round((parse(b) - parse(a)) / 86400000); }
  function today() { return fmt(new Date()); }

  function defaults() {
    var t = today();
    return { name: '我的学期 · My semester', start: t, end: addDays(t, 90), days: {} };
  }
  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (raw) {
        var d = JSON.parse(raw);
        if (d && d.start && d.end && d.days) return d;
      }
    } catch (e) { /* unreadable data: start fresh */ }
    return defaults();
  }
  function save(d) {
    try { localStorage.setItem(KEY, JSON.stringify(d)); return true; } catch (e) { return false; }
  }

  /** Plants today's plant. Returns 'planted' | 'already' | 'outside' | 'error'. */
  function plantToday() {
    var d = load(), t = today();
    if (t < d.start || t > d.end) return 'outside';
    if (d.days[t]) return 'already';
    d.days[t] = true;
    return save(d) ? 'planted' : 'error';
  }

  /** Called when a quiet tool is completed. Does nothing unless the member has Pro.
   *  onResult(status) is called only when a plant was actually recorded (or already was). */
  function recordQuiet(onResult) {
    if (location.protocol === 'file:' || !window.fetch) return;
    fetch('/api/account/me', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (me) {
        if (!me || me.plan !== 'pro') return;
        var status = plantToday();
        if (onResult) onResult(status);
      })
      .catch(function () { /* offline or not logged in: silently skip */ });
  }

  window.CKSemester = {
    KEY: KEY, MAX_DAYS: MAX_DAYS,
    fmt: fmt, parse: parse, addDays: addDays, daysBetween: daysBetween, today: today,
    defaults: defaults, load: load, save: save,
    plantToday: plantToday, recordQuiet: recordQuiet
  };
})();
