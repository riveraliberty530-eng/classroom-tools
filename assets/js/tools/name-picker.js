/* Random name picker with three styles: wheel, slot machine, flip cards.
   The winner is always chosen first with a fair random pick; the animation just reveals it. */
(function () {
  'use strict';

  var COLORS = ['#44a8f5', '#9b7df8', '#f468ae', '#ff7a5c', '#34c38f', '#ffbe2e', '#44a8f5', '#9b7df8', '#f468ae', '#ff7a5c']; // direction D joy colours; labels are ink for contrast

  function today() {
    var d = new Date();
    return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
  }
  function easeOut(t) { return 1 - Math.pow(1 - t, 4); }

  document.addEventListener('DOMContentLoaded', function () {
    Roster.init();
    var stage = document.getElementById('stage');
    var display = document.getElementById('display');
    var hudLeft = document.getElementById('hudLeft');
    var historyEl = document.getElementById('history');

    var removeAfter = true;
    var soundOn = true;
    var busy = false;
    var history = [];
    var view = null; // current style object: { build(), pick(name, done), destroy() }
    var styleName = 'wheel';

    /* ---------- Picked list (per class, resets daily) ---------- */
    function pickedState() {
      var s = CK.store.get('picker.picked', null);
      if (!s || s.date !== today()) s = { date: today(), byClass: {} };
      return s;
    }
    function picked() { return pickedState().byClass[Roster.active().id] || []; }
    function markPicked(name) {
      var s = pickedState();
      var list = s.byClass[Roster.active().id] || [];
      if (list.indexOf(name) === -1) list.push(name);
      s.byClass[Roster.active().id] = list;
      CK.store.set('picker.picked', s);
    }
    function restore() {
      var s = pickedState();
      s.byClass[Roster.active().id] = [];
      CK.store.set('picker.picked', s);
      rebuild();
    }
    function pool() {
      var done = removeAfter ? picked() : [];
      return Roster.present().filter(function (n) { return done.indexOf(n) === -1; });
    }

    /* ---------- Result popup ---------- */
    function showResult(name) {
      var pop = CK.el('div', { class: 'result-pop' }, [
        CK.el('div', { class: 'result-card' }, [
          CK.el('span', { class: 'rib', 'data-i18n': 'picker.itsYou' }),
          CK.el('div', { class: 'name', text: name }),
          CK.el('div', { class: 'row-btns', style: 'justify-content:center' }, [
            CK.el('button', { type: 'button', class: 'btn btn-primary btn-lg', 'data-act': 'again', 'data-i18n': 'picker.again' }),
            CK.el('button', { type: 'button', class: 'btn btn-lg', 'data-act': 'close', 'data-i18n': 'common.close' })
          ])
        ])
      ]);
      CK.applyI18n(pop);
      stage.appendChild(pop);
      pop.addEventListener('click', function (e) {
        var act = e.target.getAttribute('data-act');
        if (act === 'again') { closeResult(); pick(); }
        else if (act === 'close' || e.target === pop) closeResult();
      });
    }
    function closeResult() {
      var p = stage.querySelector('.result-pop');
      if (p) { p.remove(); return true; }
      return false;
    }

    function finish(name, popup) {
      busy = false;
      history.unshift(name);
      if (removeAfter) markPicked(name);
      if (soundOn) CK.sound.pop();
      renderHistory();
      updateHud();
      if (popup) { showResult(name); CK.confetti(2800); }
      if (view.after) view.after();
    }

    function pick() {
      if (busy) return;
      closeResult();
      CK.sound.unlock();
      var p = pool();
      if (!p.length) {
        CK.toast(CK.t(Roster.present().length ? 'picker.allPicked' : 'picker.noNames'));
        return;
      }
      busy = true;
      CK.trackOnce('tool_start', { tool: 'name-picker', style: styleName });
      var winner = p[Math.floor(Math.random() * p.length)];
      view.pick(winner, p, function (popup) { finish(winner, popup !== false); });
    }

    function renderHistory() {
      historyEl.innerHTML = '';
      if (!history.length) {
        historyEl.appendChild(CK.el('span', { class: 'hint', 'data-i18n': 'picker.historyEmpty' }));
        CK.applyI18n(historyEl);
      }
      history.slice(0, 30).forEach(function (n) { historyEl.appendChild(CK.el('span', { class: 'chip', text: n })); });
    }
    function updateHud() {
      hudLeft.textContent = CK.t('picker.left', { n: pool().length, total: Roster.present().length });
    }

    /* ---------- Style: wheel ---------- */
    function Wheel() {
      var wrap, canvas, g, hub, names = [], angle = 0, dpr = 1, size = 0;
      function build() {
        display.innerHTML = '';
        wrap = CK.el('div', { class: 'wheel-wrap' }, [
          CK.el('div', { class: 'wheel-pointer' }),
          (canvas = CK.el('canvas', { 'aria-hidden': 'true' })),
          (hub = CK.el('button', { type: 'button', class: 'wheel-hub', 'data-i18n': 'picker.spin' }))
        ]);
        display.appendChild(wrap);
        CK.applyI18n(wrap);
        g = canvas.getContext('2d');
        hub.addEventListener('click', pick);
        canvas.addEventListener('click', pick);
        names = pool();
        resize();
      }
      function resize() {
        if (!wrap) return;
        dpr = window.devicePixelRatio || 1;
        size = wrap.getBoundingClientRect().width;
        if (!size) return; // hidden tab / zero-size window: wait for a real size
        canvas.width = canvas.height = Math.round(size * dpr);
        draw();
      }
      function draw() {
        if (!size) return;
        var n = names.length;
        var R = size / 2;
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.clearRect(0, 0, size, size);
        if (!n) {
          g.fillStyle = UI.varOn(stage, '--surface-2');
          g.beginPath(); g.arc(R, R, R - 4, 0, Math.PI * 2); g.fill();
          return;
        }
        var seg = (Math.PI * 2) / n;
        var fontPx = CK.clamp(Math.min(seg * R * 0.55, R * 0.11), 9, 40);
        for (var i = 0; i < n; i++) {
          var a0 = angle + i * seg;
          g.beginPath();
          g.moveTo(R, R);
          g.arc(R, R, R - 4, a0, a0 + seg);
          g.closePath();
          g.fillStyle = COLORS[i % COLORS.length];
          if (n % COLORS.length === 1 && i === n - 1) g.fillStyle = COLORS[4]; // avoid two equal neighbours
          g.fill();
          g.strokeStyle = 'rgba(255,255,255,.7)';
          g.lineWidth = n > 40 ? 1 : 2;
          g.stroke();
          g.save();
          g.translate(R, R);
          g.rotate(a0 + seg / 2);
          g.fillStyle = '#1a1d24';
          g.font = '700 ' + fontPx + 'px ' + CK.cssVar('--font');
          g.textAlign = 'right';
          g.textBaseline = 'middle';
          var label = names[i];
          var maxW = R * 0.62;
          while (g.measureText(label).width > maxW && label.length > 2) label = label.slice(0, -2) + '…';
          g.fillText(label, R - 18, 0);
          g.restore();
        }
        g.beginPath();
        g.arc(R, R, R - 3, 0, Math.PI * 2);
        g.lineWidth = 6;
        g.strokeStyle = UI.varOn(stage, '--ink');
        g.stroke();
      }
      function indexAt(a) {
        var n = names.length, seg = (Math.PI * 2) / n;
        var rel = (((-Math.PI / 2 - a) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
        return Math.floor(rel / seg) % n;
      }
      return {
        build: build,
        resize: resize,
        refresh: function () { if (!busy) { names = pool(); draw(); } },
        pick: function (winner, p, done) {
          names = p;
          var n = names.length, seg = (Math.PI * 2) / n;
          var w = names.indexOf(winner);
          var jitter = (Math.random() - 0.5) * seg * 0.7;
          var want = -Math.PI / 2 - (w + 0.5) * seg + jitter;
          var delta = (((want - angle) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
          var from = angle;
          var to = angle + delta + Math.PI * 2 * (5 + Math.floor(Math.random() * 3));
          var dur = 4800 + Math.random() * 1200;
          var t0 = performance.now();
          var lastIdx = indexAt(angle);
          (function frame(now) {
            var t = Math.min(1, (now - t0) / dur);
            angle = from + (to - from) * easeOut(t);
            draw();
            var idx = indexAt(angle);
            if (idx !== lastIdx) { lastIdx = idx; if (soundOn) CK.sound.tick(); }
            if (t < 1) requestAnimationFrame(frame);
            else done();
          })(t0);
        },
        after: function () { setTimeout(function () { if (!busy) { names = pool(); draw(); } }, 50); }
      };
    }

    /* ---------- Style: slot machine ---------- */
    function Slot() {
      var reel, win, itemH = 0;
      function build() {
        display.innerHTML = '';
        var machine = CK.el('div', { class: 'slot' }, [
          CK.el('div', { class: 'slot-lights', 'aria-hidden': 'true' }),
          (win = CK.el('div', { class: 'slot-window' }, [(reel = CK.el('div', { class: 'slot-reel' }))])),
          CK.el('button', { type: 'button', class: 'btn btn-primary btn-xl slot-btn', 'data-i18n': 'picker.pull' })
        ]);
        var lights = machine.querySelector('.slot-lights');
        for (var i = 0; i < 14; i++) lights.appendChild(CK.el('i'));
        machine.querySelector('.slot-btn').addEventListener('click', pick);
        display.appendChild(machine);
        CK.applyI18n(machine);
        fill(pool().slice(0, 3), 1);
      }
      function fill(list, centerIdx) {
        reel.innerHTML = '';
        list.forEach(function (n) { reel.appendChild(CK.el('div', { class: 'slot-item', text: n })); });
        itemH = win.getBoundingClientRect().height / 3;
        reel.style.setProperty('--h', itemH + 'px');
        reel.style.transform = 'translateY(' + (itemH * (1 - centerIdx)) + 'px)';
      }
      return {
        build: build,
        resize: function () { if (!busy) fill(pool().slice(0, 3), Math.min(1, pool().length - 1)); },
        refresh: function () { if (!busy) fill(pool().slice(0, 3), Math.min(1, pool().length - 1)); },
        pick: function (winner, p, done) {
          var list = [];
          var reps = Math.max(3, Math.ceil(40 / p.length));
          for (var r = 0; r < reps; r++) list = list.concat(CK.shuffle(p));
          list.push(winner, CK.shuffle(p)[0] || winner);
          var target = list.length - 2;
          win.parentNode.classList.add('spinning');
          fill(list, 1);
          var start = itemH * (1 - 1), end = itemH * (1 - target);
          var dur = 3600 + Math.random() * 800, t0 = performance.now(), lastI = 1;
          (function frame(now) {
            var t = Math.min(1, (now - t0) / dur);
            var y = start + (end - start) * easeOut(t);
            reel.style.transform = 'translateY(' + y + 'px)';
            var i = Math.round(1 - y / itemH);
            if (i !== lastI) { lastI = i; if (soundOn) CK.sound.tick(); }
            if (t < 1) requestAnimationFrame(frame);
            else {
              win.parentNode.classList.remove('spinning');
              reel.children[target].classList.add('win');
              done();
            }
          })(t0);
        }
      };
    }

    /* ---------- Style: flip cards (click any card; the name is drawn fairly at flip time) ---------- */
    function Cards() {
      var grid;
      function build() {
        display.innerHTML = '';
        grid = CK.el('div', { class: 'cards' });
        display.appendChild(CK.el('div', { class: 'cards-wrap' }, [
          CK.el('div', { class: 'cards-hint muted', 'data-i18n': 'picker.cardsHint' }),
          grid,
          CK.el('div', { class: 'row-btns', style: 'justify-content:center;margin-top:14px' }, [
            CK.el('button', { type: 'button', class: 'btn btn-primary btn-lg', 'data-act': 'pick', 'data-i18n': 'picker.flipRandom' }),
            CK.el('button', { type: 'button', class: 'btn btn-lg', 'data-act': 'deal', 'data-i18n': 'picker.deal' })
          ])
        ]));
        CK.applyI18n(display);
        display.querySelector('[data-act=pick]').addEventListener('click', pick);
        display.querySelector('[data-act=deal]').addEventListener('click', deal);
        deal();
      }
      var target = null;
      function deal() {
        if (busy) return;
        grid.innerHTML = '';
        var n = Math.min(pool().length, 48);
        var cols = Math.ceil(Math.sqrt(n * 1.6));
        grid.style.setProperty('--cols', Math.max(1, cols));
        for (var i = 0; i < n; i++) {
          var c = CK.el('button', { type: 'button', class: 'flip', style: '--c:' + COLORS[i % COLORS.length] + ';animation-delay:' + i * 18 + 'ms' }, [
            CK.el('span', { class: 'flip-inner' }, [
              CK.el('span', { class: 'flip-back', text: String(i + 1) }),
              CK.el('span', { class: 'flip-front' })
            ])
          ]);
          c.addEventListener('click', onCard);
          grid.appendChild(c);
        }
      }
      function onCard(e) {
        var card = e.currentTarget;
        if (card.classList.contains('open') || busy) return;
        target = card;
        pick();
      }
      return {
        build: build,
        resize: function () {},
        refresh: function () { if (!busy) deal(); },
        pick: function (winner, p, done) {
          var closed = grid.querySelectorAll('.flip:not(.open)');
          if (!target || target.classList.contains('open')) target = closed[Math.floor(Math.random() * closed.length)];
          if (!target) { deal(); target = grid.querySelector('.flip'); }
          var card = target;
          target = null;
          card.querySelector('.flip-front').textContent = winner;
          card.classList.add('open', 'hot');
          setTimeout(function () { card.classList.remove('hot'); }, 1600);
          setTimeout(function () { done(false); }, 450);
        },
        after: function () {}
      };
    }

    var STYLES = { wheel: Wheel, slot: Slot, cards: Cards };

    function rebuild() {
      if (view) view.build();
      updateHud();
    }

    UI.stageBg(document.getElementById('bgPicker'), stage, 'picker');
    UI.check(document.getElementById('removeAfter'), 'picker.removeAfter', true, function (v) {
      removeAfter = v;
      if (view) view.refresh();
      updateHud();
    });
    UI.check(document.getElementById('sound'), 'picker.sound', true, function (v) { soundOn = v; });
    UI.seg(document.getElementById('styleSeg'), 'picker.style', 'wheel', function (v) {
      if (busy) return;
      styleName = v;
      view = STYLES[v]();
      closeResult();
      rebuild();
    });
    document.getElementById('restore').addEventListener('click', restore);
    Roster.renderEditor(document.getElementById('roster'));
    Roster.onChange(function () { if (view) view.refresh(); updateHud(); });

    CK.onKey('Space', function () { if (!closeResult()) pick(); else pick(); });
    CK.onKey('Escape', closeResult);
    window.addEventListener('resize', function () { if (view) view.resize(); });
    document.addEventListener('ck:lang', function () { renderHistory(); updateHud(); });
    document.addEventListener('ck:theme', function () { if (view && styleName === 'wheel') view.refresh(); });
    document.addEventListener('ck:stagebg', function () { if (view && styleName === 'wheel') view.refresh(); });
    renderHistory();
    updateHud();
  });
})();
