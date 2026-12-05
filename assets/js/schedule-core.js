/* Schedule data and time logic shared by tools/schedule.html and tools/class-board.html.
   The schedule itself is stored in localStorage (ck.schedule); see tools/schedule.js for the format.
   Testing: ?at=10:05&day=1 runs the clock from that time (day 0 = Sunday). */
(function () {
  'use strict';

  var KEY = 'ck.schedule';

  var offset = 0;
  (function () {
    var q = new URLSearchParams(location.search);
    var at = /^(\d{1,2}):(\d{2})$/.exec(q.get('at') || '');
    if (!at) return;
    var t = new Date();
    t.setHours(+at[1], +at[2], 0, 0);
    var day = q.get('day');
    if (day !== null && /^[0-6]$/.test(day)) t.setDate(t.getDate() + ((+day - t.getDay() + 7) % 7));
    offset = t.getTime() - Date.now();
  })();

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function toSec(hm) { var p = String(hm).split(':'); return (+p[0]) * 3600 + (+p[1]) * 60; }
  function validTime(hm) { return /^([01]\d|2[0-3]):[0-5]\d$/.test(hm); }
  function dkey(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }

  function load() {
    var v = null;
    try { v = JSON.parse(localStorage.getItem(KEY)); } catch (e) {}
    if (!v || typeof v !== 'object' || !v.classes) v = { v: 1, classes: {}, settings: {} };
    var s = v.settings || (v.settings = {});
    if (s.sound == null) s.sound = false;
    if (s.weekend == null) s.weekend = false;
    if (s.warn == null) s.warn = 2;
    return v;
  }

  function sortedPeriods(c) {
    return c.periods.filter(function (p) { return validTime(p.start) && validTime(p.end) && toSec(p.end) > toSec(p.start); })
      .sort(function (a, b) { return toSec(a.start) - toSec(b.start); });
  }
  function subjectById(c, id) { return c.subjects.filter(function (s) { return s.id === id; })[0] || null; }
  function blocks(c, dow) {
    var row = c.grid[dow] || {};
    return sortedPeriods(c).map(function (p) {
      return { p: p, s: subjectById(c, row[p.id]), start: toSec(p.start), end: toSec(p.end) };
    }).filter(function (b) { return b.s; });
  }
  /** Next school day after `d` with at least one class (up to a week ahead). */
  function nextDay(c, d) {
    for (var i = 1; i <= 7; i++) {
      var x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + i);
      var list = blocks(c, x.getDay());
      if (list.length) return { date: x, first: list[0] };
    }
    return null;
  }
  /** Where we are right now: before | break | class | done | none */
  function status(c, d) {
    var sec = d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds();
    var list = blocks(c, d.getDay());
    if (!list.length) return { kind: 'none', list: list, sec: sec };
    for (var i = 0; i < list.length; i++) {
      var b = list[i];
      if (sec >= b.start && sec < b.end) return { kind: 'class', list: list, i: i, b: b, sec: sec, left: b.end - sec, done: (sec - b.start) / (b.end - b.start) };
      if (sec < b.start) return { kind: i === 0 ? 'before' : 'break', list: list, i: i, b: b, sec: sec, left: b.start - sec };
    }
    return { kind: 'done', list: list, sec: sec };
  }

  function locale() { return CK.lang === 'zh' ? 'zh-CN' : 'en-US'; }
  function fmtLeft(s) {
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
    return h ? h + ':' + pad(m) + ':' + pad(x) : pad(m) + ':' + pad(x);
  }
  function fmtClock(d) { return d.toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: CK.lang !== 'zh' }); }
  function fmtDate(d) { return d.toLocaleDateString(locale(), { weekday: 'long', month: 'long', day: 'numeric' }); }
  function fmtHM(hm) {
    if (CK.lang === 'zh') return hm;
    var p = hm.split(':'), h = +p[0];
    return ((h + 11) % 12 + 1) + ':' + p[1] + (h < 12 ? ' AM' : ' PM');
  }
  function dayName(dow, style) {
    var d = new Date(2026, 0, 4 + dow); // 2026-01-04 is a Sunday
    return d.toLocaleDateString(locale(), { weekday: style || 'short' });
  }
  function chip(s, big) {
    return CK.el('span', { class: 'sc-chip' + (big ? ' big' : ''), style: '--c:' + s.color }, [
      CK.el('span', { class: 'sc-chip-icon', text: s.icon || '' }), CK.el('span', { text: s.name })
    ]);
  }

  window.CKSchedule = {
    KEY: KEY,
    now: function () { return new Date(Date.now() + offset); },
    pad: pad, toSec: toSec, validTime: validTime, dkey: dkey, load: load,
    sortedPeriods: sortedPeriods, subjectById: subjectById, blocks: blocks, nextDay: nextDay, status: status,
    fmtLeft: fmtLeft, fmtClock: fmtClock, fmtDate: fmtDate, fmtHM: fmtHM, dayName: dayName, chip: chip
  };
})();
