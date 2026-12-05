/* Class board: one projector screen for the whole day. Clock and the next-class countdown (from the
   Class Schedule tool), today's list, today's duty, homework and notices, this week's point stars and
   the class jar (from Class Points), and day countdowns ("12 days to the final exam").
   Its own data is stored only in this browser (localStorage key ck.board), per class of the Roster:
     jobs      [{ id, icon, name }]
     duty      { '<weekday 1-6,0>': { '<jobId>': 'names' } }
     homework  { text, day }   notice { text, day }    (day = YYYY-MM-DD it was last changed)
     events    [{ id, name, date: 'YYYY-MM-DD' }] */
(function () {
  'use strict';

  var KEY = 'ck.board';
  var SC = window.CKSchedule;
  var store, body, stage, overlay;
  var boardKey = null, warnKey = null, lastKind = null;

  /* ---------- storage ---------- */
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function load() {
    var v = null;
    try { v = JSON.parse(localStorage.getItem(KEY)); } catch (e) {}
    if (!v || typeof v !== 'object' || !v.classes) v = { v: 1, classes: {}, settings: {} };
    var s = v.settings || (v.settings = {});
    s.show = Object.assign({ duty: true, homework: true, notice: true, points: true, events: true }, s.show || {});
    return v;
  }
  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(store));
    } catch (e) {
      CK.toast(CK.t('cp.saveFailed'));
    }
  }
  function defaultJobs() {
    return (CK.lang === 'zh'
      ? [['🧽', '擦黑板'], ['🧹', '扫地'], ['💧', '拖地'], ['🗑️', '倒垃圾'], ['📚', '整理讲台'], ['💡', '关灯关窗']]
      : [['🚶', 'Line leader'], ['🚪', 'Door holder'], ['📄', 'Paper passer'], ['🧽', 'Board cleaner'], ['🌱', 'Plant waterer'], ['💡', 'Lights & windows']]
    ).map(function (j, i) { return { id: 'j' + i + uid(), icon: j[0], name: j[1] }; });
  }
  /** Everyone once a week: the class list is split over Monday–Friday, then over the jobs of each day. */
  function autoDuty(c) {
    var names = Roster.active().students;
    var days = [1, 2, 3, 4, 5];
    var duty = {};
    days.forEach(function (d) { duty[d] = {}; });
    if (!c.jobs.length) return duty;
    var sep = CK.lang === 'zh' ? '、' : ', ';
    days.forEach(function (d, di) {
      // Balanced groups (16 students: 4, 3, 3, 3, 3), so no day is left empty
      var group = names.filter(function (n, k) { return Math.floor(k * days.length / names.length) === di; });
      c.jobs.forEach(function (j, ji) {
        var who = group.filter(function (n, k) { return k % c.jobs.length === ji; });
        if (who.length) duty[d][j.id] = who.join(sep);
      });
    });
    return duty;
  }
  function C() {
    var id = Roster.active().id;
    var c = store.classes[id] || (store.classes[id] = {});
    // The Classroom Assistant can post homework / a notice before this page ever ran: fill the rest.
    if (!Array.isArray(c.jobs)) { c.jobs = defaultJobs(); c.duty = autoDuty(c); }
    if (!c.duty || typeof c.duty !== 'object') c.duty = {};
    if (!c.homework || typeof c.homework.text !== 'string') c.homework = { text: '', day: '' };
    if (!c.notice || typeof c.notice.text !== 'string') c.notice = { text: '', day: '' };
    if (!Array.isArray(c.events)) c.events = [];
    return c;
  }
  function tidy() {
    var ids = {};
    Roster.classes().forEach(function (c) { ids[c.id] = 1; });
    Object.keys(store.classes).forEach(function (id) { if (!ids[id]) delete store.classes[id]; });
  }
  function S() { return store.settings; }

  /* ---------- data from the other tools (read only) ---------- */
  function scheduleOf() {
    var sc = SC.load();
    return { cls: sc.classes[Roster.active().id] || null, settings: sc.settings };
  }
  /** This week's top students and the class jar, from Class Points (ck.points). */
  function pointsOf() {
    var p = null;
    try { p = JSON.parse(localStorage.getItem('ck.points')); } catch (e) {}
    var c = p && p.classes && p.classes[Roster.active().id];
    if (!c) return null;
    var d = SC.now();
    d.setDate(d.getDate() - ((d.getDay() - (CK.lang === 'zh' ? 1 : 0) + 7) % 7));
    var start = SC.dkey(d), totals = {};
    Object.keys(c.daily || {}).forEach(function (day) {
      if (day < start) return;
      Object.keys(c.daily[day]).forEach(function (k) { totals[k] = (totals[k] || 0) + c.daily[day][k]; });
    });
    var names = Roster.active().students;
    var stars = names.map(function (n) { return { name: n, pts: totals['s:' + n] || 0 }; })
      .filter(function (r) { return r.pts > 0; })
      .sort(function (a, b) { return b.pts - a.pts || a.name.localeCompare(b.name); })
      .slice(0, 3);
    var goals = (c.rewards || []).filter(function (r) { return r.scope === 'c'; });
    var goal = goals.filter(function (r) { return r.id === c.goalId; })[0] || goals[0] || null;
    return { stars: stars, jar: (c.balances && c.balances.c) || 0, goal: goal };
  }

  /* ---------- board ---------- */
  function card(cls, icon, title, children) {
    return CK.el('section', { class: 'cb-card ' + cls }, [
      CK.el('h3', {}, [CK.el('span', { text: icon }), CK.el('span', { text: title })])
    ].concat(children));
  }
  function textBlock(t) {
    var box = CK.el('div', { class: 'cb-text' });
    t.split('\n').forEach(function (line) { box.appendChild(CK.el('div', { text: line })); });
    return box;
  }
  function daysUntil(date, today) {
    var p = date.split('-').map(Number);
    var a = new Date(p[0], p[1] - 1, p[2]);
    var b = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    return Math.round((a - b) / 86400000);
  }

  function render(force) {
    var d = SC.now();
    var sch = scheduleOf();
    var st = sch.cls ? SC.status(sch.cls, d) : { kind: 'nosched', list: [] };
    var key = [st.kind, st.i, d.toDateString(), CK.lang].join('|');
    if (!force && key === boardKey && body.firstChild) return tick(st, d, sch);
    // Class starts / ends. Checked on forced redraws too, so the minute refresh cannot swallow it.
    if (lastKind && lastKind !== st.kind && sch.settings.sound) CK.sound.chime();
    lastKind = st.kind;
    boardKey = key;
    body.innerHTML = '';
    var c = C(), show = S().show;

    // Top
    var top = CK.el('div', { class: 'sc-top cb-top' }, [
      CK.el('div', {}, [CK.el('div', { class: 'sc-class', text: Roster.active().name }), CK.el('div', { class: 'sc-date', id: 'cbDate' })]),
      CK.el('div', { class: 'sc-clock', id: 'cbClock' })
    ]);

    // Countdown
    var main = CK.el('div', { class: 'sc-main cb-main' });
    var label = CK.el('div', { class: 'sc-label' });
    var big = CK.el('div', { class: 'sc-count', id: 'cbCount' });
    main.appendChild(label);
    main.appendChild(big);
    if (st.kind === 'nosched') {
      big.remove();
      label.textContent = CK.t('cb.noSchedule');
      main.appendChild(CK.el('a', { class: 'btn btn-primary', href: 'schedule.html', text: CK.t('cb.goSchedule') }));
    } else if (st.kind === 'before' || st.kind === 'break') {
      label.textContent = CK.t('sc.untilClass');
      main.appendChild(CK.el('div', { class: 'sc-next' }, [CK.el('span', { class: 'muted', text: CK.t('sc.nextIs') }), SC.chip(st.b.s, true)]));
      main.appendChild(CK.el('div', { class: 'sc-bring', text: st.b.s.bring ? CK.t('sc.bring', { x: st.b.s.bring }) : CK.t('sc.bringDefault') }));
    } else if (st.kind === 'class') {
      label.textContent = CK.t('sc.inClass');
      main.insertBefore(CK.el('div', { class: 'sc-next now' }, [SC.chip(st.b.s, true)]), big);
      main.insertBefore(CK.el('div', { class: 'sc-sub', text: CK.t('sc.untilEnd') }), big);
      main.appendChild(CK.el('div', { class: 'sc-progress' }, [CK.el('i', { id: 'cbProg' })]));
    } else {
      big.remove();
      label.textContent = CK.t(st.kind === 'done' ? 'sc.doneToday' : 'sc.noClass');
      label.classList.add('big');
      var nd = SC.nextDay(sch.cls, d);
      if (nd) main.appendChild(CK.el('div', { class: 'sc-after' }, [
        CK.el('span', { class: 'muted', text: CK.t('sc.nextDay', { d: SC.dayName(nd.date.getDay(), 'long'), t: SC.fmtHM(nd.first.p.start) }) }), SC.chip(nd.first.s)
      ]));
    }

    // Today's classes
    var side = CK.el('div', { class: 'sc-today cb-today' }, [CK.el('h3', { text: CK.t('sc.today') })]);
    if (!st.list.length) side.appendChild(CK.el('div', { class: 'muted', text: CK.t(st.kind === 'nosched' ? 'cb.noScheduleShort' : 'sc.noClass') }));
    st.list.forEach(function (b, i) {
      var cls = st.sec >= b.end ? 'past' : (st.kind === 'class' && st.i === i) ? 'now' : ((st.kind === 'break' || st.kind === 'before') && st.i === i) ? 'next' : '';
      side.appendChild(CK.el('div', { class: 'sc-item ' + cls, style: '--c:' + b.s.color }, [
        CK.el('span', { class: 'sc-item-time', text: SC.fmtHM(b.p.start) }),
        CK.el('span', { class: 'sc-item-icon', text: b.s.icon || '' }),
        CK.el('span', { class: 'sc-item-name', text: b.s.name }),
        cls === 'now' || cls === 'next' ? CK.el('span', { class: 'sc-tag', text: CK.t(cls === 'now' ? 'sc.tagNow' : 'sc.tagNext') }) : CK.el('span')
      ]));
    });

    // Bottom cards
    var cards = CK.el('div', { class: 'cb-cards' });
    var today = d.getDay();
    if (show.duty) {
      var row = (c.duty && c.duty[today]) || {};
      var items = c.jobs.filter(function (j) { return row[j.id]; }).map(function (j) {
        var names = CK.el('span', { class: 'cb-names' });
        row[j.id].split(/[,，、;；\n]+/).map(function (n) { return n.trim(); }).filter(Boolean).forEach(function (n) {
          names.appendChild(CK.el('span', { class: Roster.isAbsent(n) ? 'absent' : '', text: n }));
        });
        return CK.el('div', { class: 'cb-duty' }, [CK.el('span', { class: 'cb-job', text: (j.icon ? j.icon + ' ' : '') + j.name }), names]);
      });
      cards.appendChild(card('duty', '🧹', CK.t('cb.dutyToday'), items.length ? items : [CK.el('div', { class: 'muted', text: CK.t('cb.noDuty') })]));
    }
    if (show.homework && c.homework.text.trim()) {
      var hw = [textBlock(c.homework.text.trim())];
      if (c.homework.day && c.homework.day !== SC.dkey(d)) hw.push(CK.el('div', { class: 'cb-meta', text: CK.t('cb.setOn', { d: c.homework.day.slice(5).replace('-', '/') }) }));
      cards.appendChild(card('homework', '📝', CK.t('cb.homework'), hw));
    }
    if (show.notice && c.notice.text.trim()) {
      cards.appendChild(card('notice', '📢', CK.t('cb.notice'), [textBlock(c.notice.text.trim())]));
    }
    if (show.points) {
      var pts = pointsOf();
      var kids = [];
      if (pts && pts.stars.length) {
        var list = CK.el('div', { class: 'cb-stars' });
        pts.stars.forEach(function (r, i) {
          list.appendChild(CK.el('div', {}, [CK.el('span', { text: ['🥇', '🥈', '🥉'][i] }), CK.el('b', { text: r.name }), CK.el('span', { class: 'cb-pts', text: '+' + r.pts })]));
        });
        kids.push(list);
      } else {
        kids.push(CK.el('div', { class: 'muted', text: CK.t('cb.noStars') }));
      }
      if (pts && pts.goal) {
        var pct = Math.min(1, pts.jar / pts.goal.cost);
        kids.push(CK.el('div', { class: 'cb-jar' }, [
          CK.el('div', { class: 'cb-jar-label' }, [CK.el('span', { text: pts.goal.icon + ' ' + pts.goal.name }), CK.el('b', { text: pts.jar + ' / ' + pts.goal.cost })]),
          CK.el('div', { class: 'sc-progress' }, [CK.el('i', { style: 'width:' + (pct * 100).toFixed(1) + '%' })])
        ]));
      }
      cards.appendChild(card('points', '⭐', CK.t('cb.stars'), kids));
    }
    if (show.events) {
      var upcoming = c.events.filter(function (e) { return /^\d{4}-\d{2}-\d{2}$/.test(e.date) && daysUntil(e.date, d) >= 0; })
        .sort(function (a, b) { return a.date < b.date ? -1 : 1; }).slice(0, 3);
      if (upcoming.length) {
        cards.appendChild(card('events', '📆', CK.t('cb.events'), upcoming.map(function (e) {
          var n = daysUntil(e.date, d);
          return CK.el('div', { class: 'cb-event' }, [
            CK.el('span', { text: e.name }),
            n === 0 ? CK.el('b', { class: 'cb-today-tag', text: CK.t('cb.isToday') }) : CK.el('b', {}, [CK.el('span', { class: 'cb-days', text: String(n) }), CK.el('span', { text: ' ' + CK.t('cb.days') })])
          ]);
        })));
      }
    }

    var board = CK.el('div', { class: 'cb-board' + (cards.children.length ? '' : ' no-cards') }, [top, main, side, cards]);
    body.appendChild(board);
    tick(st, d, sch);
  }

  function tick(st, d, sch) {
    var el = document.getElementById('cbClock');
    if (el) el.textContent = SC.fmtClock(d);
    el = document.getElementById('cbDate');
    if (el) el.textContent = SC.fmtDate(d);
    el = document.getElementById('cbCount');
    if (el && st.left != null) el.textContent = SC.fmtLeft(st.left);
    el = document.getElementById('cbProg');
    if (el) el.style.width = (st.done * 100).toFixed(2) + '%';
    var warnMin = sch.settings.warn;
    var warn = (st.kind === 'break' || st.kind === 'before') && warnMin > 0 && st.left <= warnMin * 60;
    var board = body.querySelector('.cb-board');
    if (board) board.classList.toggle('soon', warn);
    var wk = st.kind + st.i;
    if (warn && sch.settings.sound && warnKey !== wk && st.left === warnMin * 60) CK.sound.beep();
    if (warn) warnKey = wk;
  }

  /* ---------- duty table (overlay) ---------- */
  function closeOverlay() { overlay.hidden = true; overlay.innerHTML = ''; }
  function openDuty() {
    var c = C();
    var days = SC.load().settings.weekend ? [1, 2, 3, 4, 5, 6, 0] : [1, 2, 3, 4, 5];
    var dlg = CK.el('div', { class: 'cp-dialog wide cb-duty-dialog', role: 'dialog', 'aria-modal': 'true' });
    dlg.appendChild(CK.el('div', { class: 'cp-dhead' }, [
      CK.el('div', { class: 'cp-dtitle', text: CK.t('cb.dutyTitle') }),
      CK.el('button', { type: 'button', class: 'icon-btn', 'aria-label': CK.t('cp.close'), text: '✕', onclick: function () { closeOverlay(); render(true); } })
    ]));
    dlg.appendChild(CK.el('div', { class: 'hint', text: CK.t('cb.dutyEditHint') }));
    var table = CK.el('table', { class: 'sc-table cb-duty-table' });
    var head = CK.el('tr', {}, [CK.el('th', { text: CK.t('cb.job') })]);
    days.forEach(function (dow) { head.appendChild(CK.el('th', { text: SC.dayName(dow, 'short') })); });
    head.appendChild(CK.el('th', { class: 'cb-del' }));
    table.appendChild(CK.el('thead', {}, [head]));
    var tb = CK.el('tbody');
    c.jobs.forEach(function (j) {
      var icon = CK.el('input', { class: 'input cp-in-icon', value: j.icon, maxlength: '4', 'aria-label': CK.t('cp.icon') });
      icon.addEventListener('change', function () { j.icon = icon.value.trim(); save(); });
      var name = CK.el('input', { class: 'input', value: j.name, maxlength: '20', 'aria-label': CK.t('cb.job') });
      name.addEventListener('change', function () { j.name = name.value.trim() || j.name; save(); });
      var tr = CK.el('tr', {}, [CK.el('th', {}, [CK.el('div', { class: 'cb-jobedit' }, [icon, name])])]);
      days.forEach(function (dow) {
        var ta = CK.el('textarea', { class: 'input', rows: '2', maxlength: '200', 'aria-label': j.name + ' ' + SC.dayName(dow, 'long') });
        ta.value = ((c.duty[dow] || {})[j.id]) || '';
        ta.addEventListener('change', function () {
          var row = c.duty[dow] || (c.duty[dow] = {});
          if (ta.value.trim()) row[j.id] = ta.value.trim(); else delete row[j.id];
          save();
        });
        tr.appendChild(CK.el('td', {}, [ta]));
      });
      tr.appendChild(CK.el('td', { class: 'cb-del' }, [CK.el('button', {
        type: 'button', class: 'icon-btn', 'aria-label': CK.t('cp.delete'), text: '✕',
        onclick: function () {
          if (!confirm(CK.t('cb.deleteJob', { name: j.name }))) return;
          c.jobs = c.jobs.filter(function (x) { return x !== j; });
          Object.keys(c.duty).forEach(function (dw) { delete c.duty[dw][j.id]; });
          save(); openDuty();
        }
      })]));
      tb.appendChild(tr);
    });
    table.appendChild(tb);
    dlg.appendChild(CK.el('div', { class: 'cb-table-wrap' }, [table]));
    dlg.appendChild(CK.el('div', { class: 'row-btns' }, [
      CK.el('button', { type: 'button', class: 'btn btn-sm', text: CK.t('cb.addJob'), onclick: function () {
        c.jobs.push({ id: 'j' + uid(), icon: '⭐', name: CK.t('cb.newJob') });
        save(); openDuty();
      } }),
      CK.el('button', { type: 'button', class: 'btn btn-sm', text: CK.t('cb.autoDuty'), onclick: function () {
        if (!confirm(CK.t('cb.autoConfirm', { n: Roster.active().students.length }))) return;
        c.duty = autoDuty(c);
        save(); openDuty();
      } }),
      CK.el('button', { type: 'button', class: 'btn btn-sm btn-ghost-danger', text: CK.t('cb.clearDuty'), onclick: function () {
        if (!confirm(CK.t('cb.clearConfirm'))) return;
        c.duty = {};
        save(); openDuty();
      } }),
      CK.el('span', { class: 'spacer' }),
      CK.el('button', { type: 'button', class: 'btn btn-sm btn-primary', text: CK.t('cp.doneEdit'), onclick: function () { closeOverlay(); render(true); } })
    ]));
    overlay.innerHTML = '';
    overlay.appendChild(dlg);
    overlay.hidden = false;
  }

  /* ---------- panel ---------- */
  function renderEvents() {
    var c = C();
    var box = document.getElementById('events');
    box.innerHTML = '';
    c.events.slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; }).forEach(function (e) {
      var name = CK.el('input', { class: 'input', value: e.name, maxlength: '30', 'aria-label': CK.t('cb.eventName') });
      name.addEventListener('change', function () { e.name = name.value.trim() || e.name; save(); render(true); });
      var date = CK.el('input', { class: 'input', type: 'date', value: e.date, 'aria-label': CK.t('cb.eventDate') });
      date.addEventListener('change', function () { if (/^\d{4}-\d{2}-\d{2}$/.test(date.value)) { e.date = date.value; save(); render(true); } });
      box.appendChild(CK.el('div', { class: 'cb-erow' }, [name, date, CK.el('button', {
        type: 'button', class: 'icon-btn', 'aria-label': CK.t('cp.delete'), text: '✕',
        onclick: function () { c.events = c.events.filter(function (x) { return x !== e; }); save(); renderEvents(); render(true); }
      })]));
    });
    box.appendChild(CK.el('div', { class: 'row-btns' }, [CK.el('button', {
      type: 'button', class: 'btn btn-sm', text: CK.t('cb.addEvent'),
      onclick: function () {
        var t = SC.now();
        t.setDate(t.getDate() + 14);
        c.events.push({ id: 'e' + uid(), name: CK.t('cb.newEvent'), date: SC.dkey(t) });
        save(); renderEvents(); render(true);
      }
    })]));
  }

  function renderPanel() {
    var c = C();
    var sel = document.getElementById('classSel');
    sel.innerHTML = '';
    Roster.classes().forEach(function (k) {
      var o = CK.el('option', { value: k.id, text: k.name });
      if (k.id === Roster.active().id) o.selected = true;
      sel.appendChild(o);
    });
    ['homework', 'notice'].forEach(function (f) {
      var ta = document.getElementById(f);
      if (document.activeElement !== ta) ta.value = c[f].text;
    });
    renderEvents();
  }

  function renderAll() {
    lastKind = null; // a class switch is not a bell
    closeOverlay();
    renderPanel();
    render(true);
  }

  /* ---------- backup ---------- */
  function exportJson() {
    var data = { type: 'classkit-board', v: 1, exported: new Date().toISOString(), board: store };
    var url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
    var a = CK.el('a', { href: url, download: 'classkit-board-' + SC.dkey(new Date()) + '.json' });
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
      if (!data || data.type !== 'classkit-board' || !data.board || !data.board.classes) return CK.toast(CK.t('cb.badFile'));
      if (!confirm(CK.t('cb.importConfirm'))) return;
      Object.keys(data.board.classes).forEach(function (id) { store.classes[id] = data.board.classes[id]; });
      var known = Roster.classes().some(function (k) { return data.board.classes[k.id]; });
      if (!known) {
        var first = data.board.classes[Object.keys(data.board.classes)[0]];
        if (first) store.classes[Roster.active().id] = first;
      }
      if (data.board.settings && data.board.settings.show) S().show = Object.assign(S().show, data.board.settings.show);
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
    overlay = document.getElementById('overlay');
    UI.stageBg(document.getElementById('bgPicker'), stage, 'class-board');

    ['homework', 'notice'].forEach(function (f) {
      var ta = document.getElementById(f);
      var timer;
      function commit() {
        var c = C();
        if (c[f].text === ta.value) return;
        c[f] = { text: ta.value, day: SC.dkey(SC.now()) };
        save();
        render(true);
      }
      ta.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(commit, 500); });
      ta.addEventListener('blur', commit);
    });
    document.querySelectorAll('[data-show]').forEach(function (chk) {
      var k = chk.getAttribute('data-show');
      chk.checked = S().show[k] !== false;
      chk.addEventListener('change', function () { S().show[k] = chk.checked; save(); render(true); });
    });
    document.getElementById('classSel').addEventListener('change', function (e) { Roster.select(e.target.value); });
    document.getElementById('dutyBtn').addEventListener('click', openDuty);
    document.getElementById('exportBtn').addEventListener('click', exportJson);
    var file = document.getElementById('importFile');
    file.addEventListener('change', function () { if (file.files[0]) importJson(file.files[0]); file.value = ''; });

    overlay.addEventListener('click', function (e) { if (e.target === overlay) { closeOverlay(); render(true); } });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !overlay.hidden) { closeOverlay(); render(true); } });
    CK.onKey('d', function () { overlay.hidden ? openDuty() : (closeOverlay(), render(true)); });

    Roster.onChange(function () { tidy(); renderAll(); });
    document.addEventListener('ck:lang', renderAll);
    // The schedule, the points and this board can change in other tabs (e.g. Class Points open next to it).
    window.addEventListener('storage', function (e) {
      if (e.key === KEY) { store = load(); renderAll(); }
      else if (e.key === 'ck.rosters') Roster.reload(); // re-renders through Roster.onChange
      else if (e.key === SC.KEY || e.key === 'ck.points') render(true);
    });
    // Browsers drop the screen wake lock when the tab is hidden; ask again when it is back.
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') CK.keepAwake(true);
    });
    // Sound only plays after the page has been clicked once (browser rule).
    document.addEventListener('pointerdown', function () { CK.sound.unlock(); }, { once: true });

    renderAll();
    CK.keepAwake(true);
    CK.trackOnce('tool_start', { tool: 'class-board' });
    setInterval(function () { render(false); }, 250);
    // Points and absences change during the day: redraw the cards once a minute.
    setInterval(function () { if (overlay.hidden) render(true); }, 60000);
  });
})();
