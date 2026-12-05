/* Class schedule: a projector board ("next class starts in 01:45", what's next, today's list) and
   a printable weekly timetable. One schedule per class of the shared class list (Roster).
   Stored only in this browser (localStorage key ck.schedule).

   Per class: periods  [{ id, label, start: 'HH:MM', end: 'HH:MM' }]   (the bell schedule, every day)
              subjects [{ id, name, icon, color, bring }]
              grid     { '<weekday 0-6>': { '<periodId>': '<subjectId>' } }   empty cell = no class
   Time logic and formatting: assets/js/schedule-core.js (shared with the class board). */
(function () {
  'use strict';

  var KEY = window.CKSchedule.KEY;
  var COLORS = ['#ef4444', '#3b82f6', '#8b5cf6', '#10b981', '#f59e0b', '#ec4899', '#14b8a6', '#84cc16', '#6366f1', '#f97316', '#06b6d4', '#e11d48'];
  var store, view, editing = false;
  var body, stage;
  var boardKey = null, lastSecondKey = null;

  var SC = window.CKSchedule;
  var now = SC.now, pad = SC.pad, toSec = SC.toSec, validTime = SC.validTime;
  var sortedPeriods = SC.sortedPeriods, subjectById = SC.subjectById, nextDay = SC.nextDay, status = SC.status;
  var fmtLeft = SC.fmtLeft, fmtClock = SC.fmtClock, fmtDate = SC.fmtDate, fmtHM = SC.fmtHM, dayName = SC.dayName, chip = SC.chip;
  var load = SC.load;
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(store));
    } catch (e) {
      CK.toast(CK.t('cp.saveFailed'));
    }
  }
  function S() { return store.settings; }

  /** A filled-in example, so the board shows something the first time. Marked sample until edited. */
  function sample() {
    var zh = CK.lang === 'zh';
    var subj = (zh ? [
      ['语文', '📖', '语文书、练习本'], ['数学', '🔢', '数学书、尺子'], ['英语', '🔤', '英语书'], ['科学', '🔬', ''],
      ['体育', '⚽', '运动鞋、水杯'], ['音乐', '🎵', ''], ['美术', '🎨', '画笔、颜料'], ['道德与法治', '🌱', ''], ['班会', '🏫', '']
    ] : [
      ['Reading', '📖', 'Reading book'], ['Math', '🔢', 'Math notebook, pencil'], ['Writing', '✏️', 'Writing journal'],
      ['Science', '🔬', ''], ['Social Studies', '🌎', ''], ['PE', '⚽', 'Sneakers, water bottle'], ['Music', '🎵', ''],
      ['Art', '🎨', ''], ['Lunch', '🍎', 'Lunch box'], ['Recess', '🤸', '']
    ]).map(function (x, i) { return { id: 's' + i + uid(), name: x[0], icon: x[1], color: COLORS[i % COLORS.length], bring: x[2] }; });
    var times = zh
      ? [['08:00', '08:40'], ['08:50', '09:30'], ['09:50', '10:30'], ['10:40', '11:20'], ['14:00', '14:40'], ['14:50', '15:30'], ['15:40', '16:20']]
      : [['08:15', '09:00'], ['09:05', '09:50'], ['09:55', '10:40'], ['10:45', '11:30'], ['11:30', '12:10'], ['12:15', '13:00'], ['13:05', '13:50'], ['13:55', '14:40']];
    var periods = times.map(function (t, i) {
      return { id: 'p' + i + uid(), label: zh ? '第' + (i + 1) + '节' : (i === 4 ? 'Lunch' : 'Period ' + (i < 4 ? i + 1 : i)), start: t[0], end: t[1] };
    });
    // Subject index per weekday (1..5) and period
    var plan = zh ? {
      1: [0, 1, 2, 4, 3, 0, 8], 2: [1, 0, 2, 5, 1, 6, 7], 3: [0, 1, 2, 3, 4, 0, 5], 4: [1, 0, 2, 6, 7, 1, 4], 5: [0, 1, 2, 4, 3, 5, 8]
    } : {
      1: [0, 1, 2, 5, 8, 3, 4, 9], 2: [0, 1, 2, 6, 8, 4, 3, 9], 3: [0, 1, 2, 7, 8, 3, 4, 9], 4: [0, 1, 2, 5, 8, 4, 3, 9], 5: [0, 1, 2, 6, 8, 3, 7, 9]
    };
    var grid = {};
    Object.keys(plan).forEach(function (d) {
      grid[d] = {};
      plan[d].forEach(function (si, pi) { grid[d][periods[pi].id] = subj[si].id; });
    });
    return { sample: true, periods: periods, subjects: subj, grid: grid };
  }

  function C() {
    var id = Roster.active().id;
    return store.classes[id] || (store.classes[id] = sample());
  }
  function edited() {
    C().sample = false;
    save();
  }
  function tidy() {
    var ids = {};
    Roster.classes().forEach(function (c) { ids[c.id] = 1; });
    Object.keys(store.classes).forEach(function (id) { if (!ids[id]) delete store.classes[id]; });
  }

  /* ---------- board ---------- */
  function renderBoard(force) {
    var c = C(), d = now();
    var st = status(c, d);
    var key = [st.kind, st.i, d.toDateString(), CK.lang].join('|');
    if (!force && key === boardKey && body.querySelector('.sc-board')) return tickBoard(st, d);
    // Sounds on changes (not on first draw or when the teacher edits)
    if (!force && boardKey && S().sound) {
      var prev = boardKey.split('|')[0];
      if (prev !== st.kind) CK.sound.chime();
    }
    boardKey = key;
    body.innerHTML = '';

    var main = CK.el('div', { class: 'sc-main' });
    var label = CK.el('div', { class: 'sc-label' });
    var big = CK.el('div', { class: 'sc-count', id: 'scCount' });
    main.appendChild(label);
    main.appendChild(big);

    if (st.kind === 'before' || st.kind === 'break') {
      label.textContent = CK.t('sc.untilClass');
      main.appendChild(CK.el('div', { class: 'sc-next' }, [CK.el('span', { class: 'muted', text: CK.t('sc.nextIs') }), chip(st.b.s, true)]));
      main.appendChild(CK.el('div', { class: 'sc-bring', id: 'scBring', text: st.b.s.bring ? CK.t('sc.bring', { x: st.b.s.bring }) : CK.t('sc.bringDefault') }));
    } else if (st.kind === 'class') {
      label.textContent = CK.t('sc.inClass');
      main.insertBefore(CK.el('div', { class: 'sc-next now' }, [chip(st.b.s, true)]), big);
      main.insertBefore(CK.el('div', { class: 'sc-sub', text: CK.t('sc.untilEnd') }), big);
      main.appendChild(CK.el('div', { class: 'sc-progress' }, [CK.el('i', { id: 'scProg' })]));
      var after = st.list[st.i + 1];
      if (after) main.appendChild(CK.el('div', { class: 'sc-after' }, [CK.el('span', { class: 'muted', text: CK.t('sc.thenNext', { t: fmtHM(after.p.start) }) }), chip(after.s)]));
    } else {
      big.remove();
      label.textContent = CK.t(st.kind === 'done' ? 'sc.doneToday' : 'sc.noClass');
      label.classList.add('big');
      var nd = nextDay(c, d);
      if (nd) {
        main.appendChild(CK.el('div', { class: 'sc-after' }, [
          CK.el('span', { class: 'muted', text: CK.t('sc.nextDay', { d: dayName(nd.date.getDay(), 'long'), t: fmtHM(nd.first.p.start) }) }),
          chip(nd.first.s)
        ]));
      }
    }

    // Today's list
    var side = CK.el('div', { class: 'sc-today' }, [CK.el('h3', { text: CK.t('sc.today') })]);
    if (!st.list.length) side.appendChild(CK.el('div', { class: 'muted', text: CK.t('sc.noClass') }));
    var sec = d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds();
    st.list.forEach(function (b, i) {
      var cls = sec >= b.end ? 'past' : (st.kind === 'class' && st.i === i) ? 'now' : ((st.kind === 'break' || st.kind === 'before') && st.i === i) ? 'next' : '';
      side.appendChild(CK.el('div', { class: 'sc-item ' + cls, style: '--c:' + b.s.color }, [
        CK.el('span', { class: 'sc-item-time', text: fmtHM(b.p.start) + '–' + fmtHM(b.p.end) }),
        CK.el('span', { class: 'sc-item-icon', text: b.s.icon || '' }),
        CK.el('span', { class: 'sc-item-name', text: b.s.name }),
        cls === 'now' || cls === 'next' ? CK.el('span', { class: 'sc-tag', text: CK.t(cls === 'now' ? 'sc.tagNow' : 'sc.tagNext') }) : CK.el('span')
      ]));
    });

    var top = CK.el('div', { class: 'sc-top' }, [
      CK.el('div', {}, [CK.el('div', { class: 'sc-class', text: Roster.active().name }), CK.el('div', { class: 'sc-date', id: 'scDate' })]),
      CK.el('div', { class: 'sc-clock', id: 'scClock' })
    ]);
    var board = CK.el('div', { class: 'sc-board' }, [top, main, side]);
    if (C().sample) board.appendChild(CK.el('div', { class: 'sc-sample', text: CK.t('sc.sampleNote') }));
    body.appendChild(board);
    tickBoard(st, d);
  }

  function tickBoard(st, d) {
    var clock = document.getElementById('scClock');
    if (clock) clock.textContent = fmtClock(d);
    var date = document.getElementById('scDate');
    if (date) date.textContent = fmtDate(d);
    var count = document.getElementById('scCount');
    if (count && st.left != null) count.textContent = fmtLeft(st.left);
    var prog = document.getElementById('scProg');
    if (prog) prog.style.width = (st.done * 100).toFixed(2) + '%';
    var warn = (st.kind === 'break' || st.kind === 'before') && st.left <= S().warn * 60;
    body.querySelector('.sc-board').classList.toggle('soon', !!warn && S().warn > 0);
    // One beep when the warning starts
    var sk = st.kind + st.i;
    if (warn && S().warn > 0 && S().sound && lastSecondKey !== sk && st.left === S().warn * 60) CK.sound.beep();
    if (warn) lastSecondKey = sk;
  }

  /* ---------- week table ---------- */
  function days() { return S().weekend ? [1, 2, 3, 4, 5, 6, 0] : [1, 2, 3, 4, 5]; }
  function renderWeek() {
    boardKey = null;
    var c = C(), d = now();
    var st = status(c, d);
    body.innerHTML = '';
    var wrap = CK.el('div', { class: 'sc-week' + (editing ? ' editing' : '') });
    wrap.appendChild(CK.el('h2', { class: 'sc-week-title', text: CK.t('sc.weekTitle', { name: Roster.active().name }) }));
    var table = CK.el('table', { class: 'sc-table' });
    var head = CK.el('tr', {}, [CK.el('th', { text: '' })]);
    days().forEach(function (dow) {
      head.appendChild(CK.el('th', { class: dow === d.getDay() ? 'today' : '', text: dayName(dow, 'short') }));
    });
    table.appendChild(CK.el('thead', {}, [head]));
    var tb = CK.el('tbody');
    var periods = sortedPeriods(c);
    periods.forEach(function (p) {
      var tr = CK.el('tr', {}, [CK.el('th', { class: 'sc-ptime' }, [CK.el('b', { text: p.label }), CK.el('small', { text: fmtHM(p.start) + '–' + fmtHM(p.end) })])]);
      days().forEach(function (dow) {
        var sid = (c.grid[dow] || {})[p.id];
        var s = subjectById(c, sid);
        var isNow = dow === d.getDay() && st.kind === 'class' && st.b.p.id === p.id;
        var td = CK.el('td', { class: (dow === d.getDay() ? 'today' : '') + (isNow ? ' now' : '') });
        if (editing) {
          var sel = CK.el('select', { class: 'input', 'aria-label': dayName(dow, 'long') + ' ' + p.label });
          sel.appendChild(CK.el('option', { value: '', text: '—' }));
          c.subjects.forEach(function (x) {
            var o = CK.el('option', { value: x.id, text: (x.icon ? x.icon + ' ' : '') + x.name });
            if (x.id === sid) o.selected = true;
            sel.appendChild(o);
          });
          sel.addEventListener('change', function () {
            var row = c.grid[dow] || (c.grid[dow] = {});
            if (sel.value) row[p.id] = sel.value; else delete row[p.id];
            edited();
          });
          td.appendChild(sel);
        } else if (s) {
          td.appendChild(chip(s));
        }
        tr.appendChild(td);
      });
      tb.appendChild(tr);
    });
    table.appendChild(tb);
    if (!periods.length) wrap.appendChild(CK.el('div', { class: 'cp-empty muted', text: CK.t('sc.noPeriods') }));
    else wrap.appendChild(table);
    if (editing) wrap.appendChild(CK.el('div', { class: 'hint', text: CK.t('sc.editHint') }));
    body.appendChild(wrap);
  }

  function render(force) {
    document.getElementById('editBtn').hidden = view !== 'week';
    document.getElementById('printBtn').hidden = view !== 'week';
    document.getElementById('editBtn').textContent = CK.t(editing ? 'cp.doneEdit' : 'sc.editGrid');
    document.getElementById('editBtn').classList.toggle('btn-primary', editing);
    if (view === 'board') renderBoard(force !== false);
    else renderWeek();
    CK.keepAwake(view === 'board');
  }

  /* ---------- panel ---------- */
  function field(attrs, onchange) {
    var i = CK.el('input', attrs);
    i.addEventListener('change', function () { onchange(i.value, i); edited(); render(); });
    return i;
  }
  function renderPeriods() {
    var c = C();
    var box = document.getElementById('periods');
    box.innerHTML = '';
    c.periods.slice().sort(function (a, b) { return toSec(a.start) - toSec(b.start); }).forEach(function (p) {
      var bad = !(validTime(p.start) && validTime(p.end) && toSec(p.end) > toSec(p.start));
      box.appendChild(CK.el('div', { class: 'sc-prow' + (bad ? ' bad' : '') }, [
        field({ class: 'input', value: p.label, maxlength: '20', 'aria-label': CK.t('sc.periodName') }, function (v) { p.label = v.trim() || p.label; }),
        field({ class: 'input', type: 'time', value: p.start, 'aria-label': CK.t('sc.start') }, function (v) { if (validTime(v)) p.start = v; renderPeriods(); }),
        field({ class: 'input', type: 'time', value: p.end, 'aria-label': CK.t('sc.end') }, function (v) { if (validTime(v)) p.end = v; renderPeriods(); }),
        CK.el('button', {
          type: 'button', class: 'icon-btn', 'aria-label': CK.t('cp.delete'), text: '✕',
          onclick: function () {
            if (!confirm(CK.t('sc.deletePeriod', { name: p.label }))) return;
            c.periods = c.periods.filter(function (x) { return x !== p; });
            Object.keys(c.grid).forEach(function (d) { delete c.grid[d][p.id]; });
            edited(); renderPeriods(); render();
          }
        })
      ]));
    });
    var overlap = sortedPeriods(c).some(function (p, i, arr) { return i && toSec(p.start) < toSec(arr[i - 1].end); });
    if (overlap) box.appendChild(CK.el('div', { class: 'hint sc-warn', text: CK.t('sc.overlap') }));
    if (c.periods.some(function (p) { return !(validTime(p.start) && validTime(p.end) && toSec(p.end) > toSec(p.start)); })) {
      box.appendChild(CK.el('div', { class: 'hint sc-warn', text: CK.t('sc.badTime') }));
    }
    box.appendChild(CK.el('div', { class: 'row-btns' }, [CK.el('button', {
      type: 'button', class: 'btn btn-sm', text: CK.t('sc.addPeriod'),
      onclick: function () {
        var list = sortedPeriods(c), last = list[list.length - 1];
        var start = last ? toSec(last.end) + 600 : 8 * 3600;
        start = Math.min(start, 23 * 3600);
        var end = Math.min(start + 40 * 60, 23 * 3600 + 59 * 60);
        var hm = function (s) { return pad(Math.floor(s / 3600)) + ':' + pad(Math.floor(s % 3600 / 60)); };
        c.periods.push({ id: 'p' + uid(), label: CK.t('sc.periodN', { n: c.periods.length + 1 }), start: hm(start), end: hm(end) });
        edited(); renderPeriods(); render();
      }
    })]));
  }

  function renderSubjects() {
    var c = C();
    var box = document.getElementById('subjects');
    box.innerHTML = '';
    c.subjects.forEach(function (s) {
      box.appendChild(CK.el('div', { class: 'sc-srow', style: '--c:' + s.color }, [
        field({ class: 'input cp-in-icon', value: s.icon, maxlength: '4', 'aria-label': CK.t('cp.icon') }, function (v) { s.icon = v.trim(); }),
        field({ class: 'input', value: s.name, maxlength: '20', 'aria-label': CK.t('sc.subjectName') }, function (v) { s.name = v.trim() || s.name; }),
        field({ class: 'sc-color', type: 'color', value: s.color, 'aria-label': CK.t('sc.color') }, function (v) { s.color = v; renderSubjects(); }),
        CK.el('button', {
          type: 'button', class: 'icon-btn', 'aria-label': CK.t('cp.delete'), text: '✕',
          onclick: function () {
            if (!confirm(CK.t('sc.deleteSubject', { name: s.name }))) return;
            c.subjects = c.subjects.filter(function (x) { return x !== s; });
            Object.keys(c.grid).forEach(function (d) {
              Object.keys(c.grid[d]).forEach(function (pid) { if (c.grid[d][pid] === s.id) delete c.grid[d][pid]; });
            });
            edited(); renderSubjects(); render();
          }
        }),
        field({ class: 'input sc-bring-in', value: s.bring || '', maxlength: '60', placeholder: CK.t('sc.bringPh'), 'aria-label': CK.t('sc.bringLabel') }, function (v) { s.bring = v.trim(); })
      ]));
    });
    box.appendChild(CK.el('div', { class: 'row-btns' }, [CK.el('button', {
      type: 'button', class: 'btn btn-sm', text: CK.t('sc.addSubject'),
      onclick: function () {
        c.subjects.push({ id: 's' + uid(), name: CK.t('sc.newSubject'), icon: '📘', color: COLORS[c.subjects.length % COLORS.length], bring: '' });
        edited(); renderSubjects(); render();
      }
    })]));
  }

  function renderClassSel() {
    var sel = document.getElementById('classSel');
    sel.innerHTML = '';
    Roster.classes().forEach(function (c) {
      var o = CK.el('option', { value: c.id, text: c.name });
      if (c.id === Roster.active().id) o.selected = true;
      sel.appendChild(o);
    });
  }

  function renderAll() {
    renderClassSel();
    renderPeriods();
    renderSubjects();
    render();
  }

  /* ---------- backup ---------- */
  function exportJson() {
    var data = { type: 'classkit-schedule', v: 1, exported: new Date().toISOString(), schedule: store };
    var url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
    var a = CK.el('a', { href: url, download: 'classkit-schedule-' + new Date().toISOString().slice(0, 10) + '.json' });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    CK.toast(CK.t('cp.exported'));
  }
  function importJson(file) {
    var fr = new FileReader();
    fr.onload = function () {
      var data = null;
      try { data = JSON.parse(fr.result); } catch (e) {}
      if (!data || data.type !== 'classkit-schedule' || !data.schedule || !data.schedule.classes) return CK.toast(CK.t('sc.badFile'));
      if (!confirm(CK.t('sc.importConfirm'))) return;
      // Keep the schedules of classes that exist here; the backup's classes are matched by id.
      Object.keys(data.schedule.classes).forEach(function (id) { store.classes[id] = data.schedule.classes[id]; });
      if (data.schedule.settings) store.settings = Object.assign(store.settings, data.schedule.settings);
      var known = Roster.classes().some(function (c) { return data.schedule.classes[c.id]; });
      if (!known) {
        // A backup from another computer: use its first schedule for the class shown now.
        var first = data.schedule.classes[Object.keys(data.schedule.classes)[0]];
        if (first) store.classes[Roster.active().id] = first;
      }
      tidy();
      save();
      renderAll();
      CK.toast(CK.t('sc.imported'));
    };
    fr.readAsText(file);
  }

  /* ---------- wiring ---------- */
  document.addEventListener('DOMContentLoaded', function () {
    Roster.init();
    store = load();
    tidy();
    body = document.getElementById('body');
    stage = document.getElementById('stage');

    UI.stageBg(document.getElementById('bgPicker'), stage, 'schedule');
    UI.seg(document.getElementById('viewSeg'), 'schedule.view', 'board', function (v) { view = v; editing = false; if (body.isConnected) render(); });

    var weekend = document.getElementById('weekendChk');
    weekend.checked = S().weekend;
    weekend.addEventListener('change', function () { S().weekend = weekend.checked; save(); render(); });
    var sound = document.getElementById('soundChk');
    sound.checked = S().sound;
    sound.addEventListener('change', function () { S().sound = sound.checked; save(); if (sound.checked) CK.sound.unlock(); });
    UI.range(document.getElementById('warn'), document.getElementById('warnVal'), null, S().warn, function (v) {
      S().warn = v;
      if (store) save();
    }, function (v) { return v ? CK.t('sc.warnMin', { n: v }) : CK.t('sc.warnOff'); });

    document.getElementById('classSel').addEventListener('change', function (e) { Roster.select(e.target.value); });
    document.getElementById('editBtn').addEventListener('click', function () { editing = !editing; render(); });
    document.getElementById('printBtn').addEventListener('click', function () {
      editing = false;
      render();
      window.print();
    });
    document.getElementById('exportBtn').addEventListener('click', exportJson);
    var file = document.getElementById('importFile');
    file.addEventListener('change', function () { if (file.files[0]) importJson(file.files[0]); file.value = ''; });
    document.getElementById('resetBtn').addEventListener('click', function () {
      if (!confirm(CK.t('sc.resetConfirm', { name: Roster.active().name }))) return;
      store.classes[Roster.active().id] = sample();
      save();
      renderAll();
    });

    CK.onKey('b', function () { document.querySelector('#viewSeg [data-v="board"]').click(); });
    CK.onKey('w', function () { document.querySelector('#viewSeg [data-v="week"]').click(); });

    Roster.onChange(function () { tidy(); renderAll(); });
    document.addEventListener('ck:lang', renderAll);
    window.addEventListener('storage', function (e) {
      if (e.key === KEY) { store = load(); renderAll(); }
      if (e.key === 'ck.rosters') Roster.reload();
    });
    // Browsers drop the screen wake lock when the tab is hidden; ask again when it is back.
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible' && view === 'board') CK.keepAwake(true);
    });
    // Sound only plays after the page has been clicked once (browser rule).
    document.addEventListener('pointerdown', function () { CK.sound.unlock(); }, { once: true });
    // Keep the "now" cell of the weekly table up to date (not while editing).
    setInterval(function () { if (view === 'week' && !editing) renderWeek(); }, 60000);

    renderAll();
    CK.trackOnce('tool_start', { tool: 'schedule' });
    // setInterval (not rAF): the board keeps counting even when the tab is in the background.
    setInterval(function () { if (view === 'board') renderBoard(false); }, 250);
  });
})();
