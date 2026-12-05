/* Countdown timer + stopwatch with five display styles: ring, pie, bar, water tank, scoreboard.
   When a countdown reaches zero the stage turns into the yellow "Time's up!" screen (all styles). */
(function () {
  'use strict';

  var C = 2 * Math.PI * 45; // ring circumference (r = 45 in the 100×100 viewBox)
  var PRESETS = [1, 2, 3, 5, 10, 15, 20, 30];
  var SVGNS = 'http://www.w3.org/2000/svg';

  function svg(tag, attrs) {
    var n = document.createElementNS(SVGNS, tag);
    Object.keys(attrs || {}).forEach(function (k) { n.setAttribute(k, attrs[k]); });
    return n;
  }

  /* Each style builds its DOM inside #display and exposes render(p, color). */
  var STYLES = {
    ring: function (box) {
      box.innerHTML =
        '<div class="ring-wrap"><svg viewBox="0 0 100 100" aria-hidden="true">' +
        '<circle class="ring-track" cx="50" cy="50" r="45" stroke-width="7"></circle>' +
        '<circle class="ring-bar" cx="50" cy="50" r="45" stroke-width="7"></circle></svg>' +
        '<div class="ring-inner"><div class="big-time" role="timer"></div><div class="ring-sub"></div></div></div>';
      var bar = box.querySelector('.ring-bar');
      bar.style.strokeDasharray = C;
      return function (p, color) {
        bar.style.strokeDashoffset = C * (1 - p);
        bar.style.stroke = color;
      };
    },

    // Classic "visual timer": a coloured disc that shrinks as time runs out.
    pie: function (box) {
      box.innerHTML = '<div class="pie-wrap"></div><div class="big-time pie-time" role="timer"></div><div class="ring-sub"></div>';
      var s = svg('svg', { viewBox: '-55 -55 110 110', 'aria-hidden': 'true' });
      s.appendChild(svg('circle', { r: '52', class: 'pie-face' }));
      for (var i = 0; i < 60; i++) {
        var a = (i / 60) * Math.PI * 2;
        var long = i % 5 === 0;
        var r1 = long ? 43 : 46.5;
        s.appendChild(svg('line', {
          x1: Math.sin(a) * r1, y1: -Math.cos(a) * r1, x2: Math.sin(a) * 49, y2: -Math.cos(a) * 49,
          class: 'pie-tick', 'stroke-width': long ? 1.4 : 0.6
        }));
      }
      var sector = svg('path', { class: 'pie-sector' });
      s.appendChild(sector);
      s.appendChild(svg('circle', { r: '5', class: 'pie-knob' }));
      box.querySelector('.pie-wrap').appendChild(s);
      return function (p, color) {
        var R = 41;
        sector.style.fill = color;
        if (p >= 0.9995) { sector.setAttribute('d', 'M0,-' + R + 'A' + R + ',' + R + ' 0 1 1 -0.01,-' + R + 'Z'); return; }
        if (p <= 0.0005) { sector.setAttribute('d', ''); return; }
        var ang = p * Math.PI * 2;
        var x = Math.sin(ang) * R, y = -Math.cos(ang) * R;
        sector.setAttribute('d', 'M0,0 L0,-' + R + ' A' + R + ',' + R + ' 0 ' + (p > 0.5 ? 1 : 0) + ' 1 ' + x.toFixed(3) + ',' + y.toFixed(3) + ' Z');
      };
    },

    bar: function (box) {
      box.innerHTML =
        '<div class="bar-wrap"><div class="big-time huge" role="timer"></div>' +
        '<div class="tbar"><div class="tbar-fill"></div></div><div class="ring-sub"></div></div>';
      var fill = box.querySelector('.tbar-fill');
      return function (p, color) {
        fill.style.width = p * 100 + '%';
        fill.style.background = color;
      };
    },

    // Scoreboard (direction D): dark digit cells with yellow digits and a 30-block "battery" bar.
    // paint(p, color, info) gets info = { mode, remaining, elapsed, duration, running, finished }.
    score: function (box) {
      var N = 30;
      var segs = '';
      for (var i = 0; i < N; i++) segs += '<i></i>';
      box.innerHTML =
        '<div class="board" data-state="idle"><div class="bd-h"><span class="slant"><i class="live"></i><span class="sb-state"></span></span>' +
        '<div class="bd-meta"><span class="sb-m1"></span><span class="sb-m2"></span></div></div>' +
        '<div class="digits" aria-hidden="true"></div><div class="big-time sr-only" role="timer"></div>' +
        '<div class="segbar" aria-hidden="true">' + segs + '</div>' +
        '<div class="seg-l" aria-hidden="true"><span class="sb-l1"></span><span class="sb-l2"></span></div></div><div class="ring-sub"></div>';
      var board = box.querySelector('.board');
      var digits = box.querySelector('.digits');
      var blocks = box.querySelectorAll('.segbar i');
      var shown = '';
      function fmtClock(d) {
        return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
      }
      return function (p, color, info) {
        var text = (box.querySelector('.big-time').textContent || '0:00').split('.')[0];
        if (/^\d:\d\d$/.test(text)) text = '0' + text;
        if (text !== shown) {
          shown = text;
          digits.textContent = '';
          var n = 0, m = 0;
          text.split('').forEach(function (ch) {
            if (ch === ':') { m++; digits.appendChild(CK.el('span', { class: 'colon' }, [CK.el('i'), CK.el('i')])); }
            else { n++; digits.appendChild(CK.el('span', { class: 'cell' }, [CK.el('b', { text: ch })])); }
          });
          board.style.setProperty('--n', n);
          board.style.setProperty('--m', m);
        }
        var down = info.mode === 'down';
        var warn = down && info.running && info.remaining <= 10000 && !info.finished;
        board.setAttribute('data-state', info.finished ? 'done' : warn ? 'warn' : info.running ? 'run' : 'idle');
        box.querySelector('.sb-state').textContent = CK.t(info.finished ? 'timer.sb.done' : !down ? 'timer.sb.stopwatch' : warn ? 'timer.sb.left' : info.running ? 'timer.sb.running' : 'timer.sb.paused', { n: Math.ceil(info.remaining / 1000) });
        // meta line: total + the clock time it ends (countdown) / nothing extra (stopwatch)
        var m1 = box.querySelector('.sb-m1'), m2 = box.querySelector('.sb-m2');
        if (down) {
          m1.textContent = CK.t('timer.sb.total') + ' ';
          m1.appendChild(CK.el('b', { text: UI.fmtTime(info.duration) }));
          m2.textContent = CK.t('timer.sb.endsAt') + ' ';
          m2.appendChild(CK.el('b', { text: info.running ? fmtClock(new Date(Date.now() + info.remaining)) : '--:--' }));
        } else {
          m1.textContent = '';
          m2.textContent = '';
        }
        // 30 blocks: countdown = share of the time left (each block = duration / 30); stopwatch = a 60 s lap
        var lit = Math.ceil(p * N - 0.0001);
        for (var i = 0; i < N; i++) {
          blocks[i].className = i < lit ? 'on' : '';
        }
        var per = down ? info.duration / N / 1000 : 2;
        box.querySelector('.sb-l1').textContent = down ? CK.t('timer.sb.remaining', { n: Math.round(p * 100) }) : CK.t('timer.sb.lap');
        box.querySelector('.sb-l2').textContent = CK.t('timer.sb.perBlock', { n: per < 10 ? Math.round(per * 10) / 10 : Math.round(per) });
      };
    },

    // Water draining from a tank, with two rotating "waves" on the surface.
    water: function (box) {
      box.innerHTML =
        '<div class="tank"><div class="wave"></div><div class="wave w2"></div>' +
        '<div class="tank-inner"><div class="big-time" role="timer"></div><div class="ring-sub"></div></div></div>';
      var tank = box.querySelector('.tank');
      return function (p, color) {
        tank.style.setProperty('--lvl', p);
        tank.style.setProperty('--water', color);
      };
    }
  };

  document.addEventListener('DOMContentLoaded', function () {
    var stage = document.getElementById('stage');
    var display = document.getElementById('display');
    var startBtn = document.getElementById('startBtn');
    var task = document.getElementById('task');
    var mins = document.getElementById('mins');
    var secs = document.getElementById('secs');

    var mode = 'down';
    var duration = CK.store.get('timer.duration', 5 * 60000);
    // Links like timer.html?minutes=5&task=Read%20quietly (used by the classroom assistant).
    var query = new URLSearchParams(location.search);
    var qMinutes = Number(query.get('minutes'));
    if (qMinutes > 0 && qMinutes <= 180) {
      duration = Math.round(qMinutes * 60) * 1000;
      CK.store.set('timer.duration', duration);
    }
    var remaining = duration;
    var elapsed = 0;
    var running = false;
    var anchor = 0; // countdown: end timestamp; stopwatch: start timestamp
    var finished = false;
    var endSound = 'chime';
    var flash = true;
    var lastMinBeep = false;
    var warned = false;
    var paint = function () {};
    var timeEl = null, sub = null;
    var up = null; // the "Time's up!" screen (built on first use)

    task.value = query.get('task') ? query.get('task').slice(0, 80) : CK.store.get('timer.task', '');
    if (query.get('task')) CK.store.set('timer.task', task.value);
    task.addEventListener('input', function () { CK.store.set('timer.task', task.value); });

    UI.stageBg(document.getElementById('bgPicker'), stage, 'timer');
    UI.seg(document.getElementById('styleSeg'), 'timer.style', 'ring', function (v) {
      paint = (STYLES[v] || STYLES.ring)(display);
      display.setAttribute('data-style', v);
      timeEl = display.querySelector('.big-time');
      sub = display.querySelector('.ring-sub');
      render();
    });

    /* ---------- Panel ---------- */
    var presets = document.getElementById('presets');
    PRESETS.forEach(function (m) {
      var b = CK.el('button', { type: 'button', class: 'btn', 'data-m': m });
      presets.appendChild(b);
      b.addEventListener('click', function () { setDuration(m * 60000); });
    });
    function labelPresets() {
      presets.querySelectorAll('button').forEach(function (b) {
        b.textContent = CK.t('timer.nMin', { n: b.getAttribute('data-m') });
      });
    }
    labelPresets();

    document.getElementById('setBtn').addEventListener('click', function () {
      var ms = (CK.clamp(+mins.value || 0, 0, 180) * 60 + CK.clamp(+secs.value || 0, 0, 59)) * 1000;
      if (ms > 0) setDuration(ms);
    });
    [mins, secs].forEach(function (inp) {
      inp.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') document.getElementById('setBtn').click();
      });
    });

    UI.seg(document.getElementById('modeSeg'), 'timer.mode', 'down', function (v) {
      mode = v;
      document.getElementById('downOpts').hidden = v !== 'down';
      document.getElementById('plusBtn').hidden = v !== 'down';
      reset();
    });
    UI.seg(document.getElementById('endSeg'), 'timer.endSound', 'chime', function (v) { endSound = v; });
    UI.check(document.getElementById('flash'), 'timer.flash', true, function (v) { flash = v; });
    UI.check(document.getElementById('lastMin'), 'timer.lastMin', false, function (v) { lastMinBeep = v; });

    /* ---------- State ---------- */
    function setDuration(ms) {
      duration = ms;
      CK.store.set('timer.duration', ms);
      mins.value = Math.floor(ms / 60000);
      secs.value = Math.floor((ms % 60000) / 1000);
      if (mode !== 'down') return;
      var wasRunning = running;
      reset();
      if (wasRunning) start();
    }

    function start() {
      CK.sound.unlock();
      if (mode === 'down') {
        if (finished || remaining <= 0) reset();
        anchor = performance.now() + remaining;
      } else {
        anchor = performance.now() - elapsed;
      }
      running = true;
      CK.keepAwake(true);
      CK.trackOnce('tool_start', { tool: 'timer', mode: mode });
      render();
    }
    function pause() {
      tick();
      running = false;
      render();
    }
    function reset() {
      running = false;
      finished = false;
      warned = false;
      remaining = duration;
      elapsed = 0;
      stage.classList.remove('time-up');
      dismissUp();
      render();
    }
    function toggle() {
      if (upShown()) return dismissUp(); // Space closes the "Time's up!" screen first
      running ? pause() : start();
    }

    /* ---------- "Time's up!" screen (every style) ---------- */
    var CONFETTI =
      '<rect x="70" y="70" width="12" height="22" rx="3" fill="#ff7a5c" transform="rotate(-24 76 81)"/>' +
      '<rect x="130" y="250" width="12" height="20" rx="3" fill="#44a8f5" transform="rotate(30 136 260)"/>' +
      '<circle cx="92" cy="170" r="7" fill="#fff"/>' +
      '<path d="M40 300q9-13 18 0t18 0" fill="none" stroke="#9b7df8" stroke-width="5" stroke-linecap="round"/>' +
      '<rect x="520" y="64" width="12" height="22" rx="3" fill="#2ec495" transform="rotate(38 526 75)"/>' +
      '<circle cx="566" cy="150" r="7" fill="#f468ae"/>' +
      '<rect x="540" y="250" width="12" height="20" rx="3" fill="#fff" transform="rotate(-30 546 260)"/>' +
      '<path d="M548 316q9-13 18 0t18 0" fill="none" stroke="#ff7a5c" stroke-width="5" stroke-linecap="round"/>' +
      '<circle cx="470" cy="40" r="6" fill="#44a8f5"/>' +
      '<rect x="200" y="30" width="10" height="18" rx="3" fill="#9b7df8" transform="rotate(50 205 39)"/>' +
      '<circle cx="420" cy="318" r="6" fill="#fff"/>' +
      '<rect x="230" y="316" width="11" height="19" rx="3" fill="#f468ae" transform="rotate(-40 235 325)"/>' +
      '<path d="M600 100l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" fill="#fff"/>' +
      '<path d="M30 120l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" fill="#fff"/>';
    function buildUp() {
      up = CK.el('div', { class: 'timesup', hidden: '' });
      up.innerHTML =
        '<i class="tu-ring tu-ring2"></i><i class="tu-ring tu-ring1"></i>' +
        '<svg class="tu-cf" viewBox="0 0 632 360" preserveAspectRatio="none" aria-hidden="true">' + CONFETTI + '</svg>' +
        '<div class="tu-in"><h3 class="tu-title" role="alert"></h3><div class="tu-cap"></div><div class="tu-muted" hidden></div>' +
        '<div class="tu-acts"><button type="button" class="btn tu-plus"></button><button type="button" class="btn btn-ink tu-ok"></button></div></div>';
      stage.appendChild(up);
      up.addEventListener('click', function (e) {
        if (e.target.closest('.tu-plus')) { dismissUp(true); plusMinute(); start(); return; }
        dismissUp(); // a click anywhere (or the "Got it" button) closes it
      });
    }
    function upShown() { return !!up && !up.hidden; }
    function labelUp() {
      if (!up) return;
      up.querySelector('.tu-title').textContent = CK.t('timer.timesUp');
      up.querySelector('.tu-cap').textContent = task.value.trim() || (CK.lang === 'zh' ? "TIME'S UP" : '');
      up.querySelector('.tu-plus').textContent = CK.t('timer.plus1');
      up.querySelector('.tu-ok').textContent = CK.t('timer.timesUpOk');
      var mh = up.querySelector('.tu-muted');
      mh.textContent = CK.t('timer.mutedHint');
    }
    function showUp(wasSilent) {
      if (!up) buildUp();
      labelUp();
      up.querySelector('.tu-muted').hidden = !wasSilent;
      up.hidden = false;
      up.classList.remove('tu-go');
      void up.offsetWidth;
      up.classList.add('tu-go'); // rays + rings pulse for ~3 s, then it rests (static under reduced motion)
      var ok = up.querySelector('.tu-ok');
      if (ok) ok.focus({ preventScroll: true });
    }
    function dismissUp(keepFocus) {
      if (!upShown()) return;
      up.hidden = true;
      if (!keepFocus && document.activeElement && up.contains(document.activeElement)) startBtn.focus({ preventScroll: true });
    }
    function plusMinute() {
      if (mode !== 'down') return;
      dismissUp(true);
      if (finished) { finished = false; remaining = 0; stage.classList.remove('time-up'); }
      remaining += 60000;
      duration = Math.max(duration, remaining);
      if (running) anchor += 60000;
      if (remaining > 60000) warned = false;
      render();
    }
    function finish() {
      running = false;
      finished = true;
      remaining = 0;
      CK.track('tool_complete', { tool: 'timer', min: Math.round(duration / 60000) });
      if (endSound === 'chime') { CK.sound.chime(); setTimeout(CK.sound.chime, 1300); }
      else if (endSound === 'alarm') CK.sound.alarm();
      // A silent ending (global mute or "Silent") must still be obvious, so the screen is always shown then,
      // whatever the "Time's up screen" checkbox says. CK.sound.* are no-ops while muted.
      var silent = endSound === 'off' || CK.sound.muted;
      if (CK.sound.muted && endSound !== 'off') CK.toast(CK.t('timer.mutedHint'), { duration: 5000 });
      if (flash || silent) {
        stage.classList.add('time-up');
        showUp(CK.sound.muted && endSound !== 'off');
        CK.confetti(3200);
      }
      render();
    }

    function tick() {
      if (!running) return;
      var now = performance.now();
      if (mode === 'down') {
        remaining = anchor - now;
        if (lastMinBeep && !warned && remaining <= 60000 && duration > 60000) {
          warned = true;
          CK.sound.beep();
        }
        if (remaining <= 0) return finish();
      } else {
        elapsed = now - anchor;
      }
      render();
    }

    function color(p) {
      if (mode === 'up') return CK.cssVar('--brand');
      if (p > 0.5) return CK.cssVar('--joy-leaf') || '#34c38f';
      if (p > 0.2) return CK.cssVar('--joy-sun') || '#ffbe2e';
      return CK.cssVar('--joy-coral') || '#ff7a5c';
    }

    function render() {
      if (!timeEl) return;
      var p, text;
      if (mode === 'down') {
        p = duration ? CK.clamp(remaining / duration, 0, 1) : 0;
        text = UI.fmtTime(remaining);
      } else {
        p = (elapsed % 60000) / 60000;
        text = UI.fmtTime(Math.floor(elapsed / 1000) * 1000) + '.' + Math.floor((elapsed % 1000) / 100);
      }
      timeEl.textContent = text;
      paint(p, color(p), { mode: mode, remaining: remaining, elapsed: elapsed, duration: duration, running: running, finished: finished });
      startBtn.textContent = CK.t(running ? 'timer.pause' : finished ? 'timer.again' : elapsed || remaining < duration ? 'timer.resume' : 'timer.start');
      sub.textContent = finished ? CK.t('timer.timesUp') : !running && mode === 'up' ? CK.t('timer.stopwatch') : '';
      sub.classList.toggle('alert', finished);
      document.title = (running ? text + ' · ' : '') + CK.t('tool.timer.name') + ' · ' + CK.t('site.name');
    }

    startBtn.addEventListener('click', toggle);
    document.getElementById('resetBtn').addEventListener('click', reset);
    document.getElementById('plusBtn').addEventListener('click', plusMinute);
    CK.onKey('Space', toggle);
    CK.onKey('r', reset);
    // Esc closes the "Time's up!" screen (CK.onKey ignores keys while a dialog or menu is open, which is what we want too)
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && upShown() && !document.querySelector('.fb-overlay, dialog[open], .topbar details[open]')) {
        e.preventDefault();
        dismissUp();
      }
    });
    document.addEventListener('ck:lang', function () { labelPresets(); labelUp(); render(); });
    document.addEventListener('ck:theme', render);

    // setInterval (not rAF) so the end sound still fires if the tab is in the background.
    setInterval(tick, 100);
    mins.value = Math.floor(duration / 60000);
    secs.value = Math.floor((duration % 60000) / 1000);
    render();
  });
})();
