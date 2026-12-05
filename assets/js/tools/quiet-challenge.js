/* Quiet Challenge: stay under the noise limit until the goal time is reached. */
(function () {
  'use strict';

  var C = 2 * Math.PI * 45;
  var PRESETS = [1, 2, 3, 5, 8, 10, 15, 20];

  var ROCKET_SVG =
    '<svg viewBox="0 0 60 124" class="rocket-svg" aria-hidden="true">' +
    '<path class="flame" d="M21 92 Q30 126 39 92 Z"/>' +
    '<path class="flame inner" d="M25 92 Q30 112 35 92 Z"/>' +
    '<path d="M18 68 L5 94 L20 89 Z" fill="#ef4444"/><path d="M42 68 L55 94 L40 89 Z" fill="#ef4444"/>' +
    '<path d="M30 3 C47 20 47 62 42 91 L18 91 C13 62 13 20 30 3 Z" fill="#f8fafc" stroke="#94a3b8" stroke-width="2"/>' +
    '<path d="M30 3 C38 11 41 19 42.5 26 L17.5 26 C19 19 22 11 30 3 Z" fill="#ef4444"/>' +
    '<circle cx="30" cy="44" r="8.5" fill="#7dd3fc" stroke="#334155" stroke-width="3"/>' +
    '<circle cx="27" cy="41" r="2.4" fill="#fff" opacity=".85"/>' +
    '<rect x="26" y="66" width="8" height="22" rx="4" fill="#cbd5e1"/></svg>';

  var MOON_SVG =
    '<svg viewBox="0 0 100 100" class="moon-svg" aria-hidden="true">' +
    '<circle cx="50" cy="50" r="44" fill="#fde68a"/><circle cx="50" cy="50" r="44" fill="url(#mshade)"/>' +
    '<defs><radialGradient id="mshade" cx="35%" cy="30%"><stop offset="60%" stop-color="#fff" stop-opacity="0"/><stop offset="100%" stop-color="#b45309" stop-opacity=".35"/></radialGradient></defs>' +
    '<circle cx="34" cy="38" r="9" fill="#fcd34d"/><circle cx="62" cy="62" r="12" fill="#fcd34d"/><circle cx="64" cy="30" r="5" fill="#fcd34d"/><circle cx="36" cy="68" r="5" fill="#fcd34d"/></svg>';

  function flowerSvg() {
    var petals = '';
    for (var i = 0; i < 10; i++) {
      petals += '<ellipse cx="0" cy="-17" rx="8.5" ry="17" transform="rotate(' + i * 36 + ')" fill="' + (i % 2 ? '#f472b6' : '#ec4899') + '"/>';
    }
    return (
      '<svg viewBox="0 0 200 270" class="flower-svg" aria-hidden="true">' +
      '<g class="plant">' +
      '<path class="stem" fill="none" stroke="#16a34a" stroke-width="7" stroke-linecap="round"/>' +
      '<g class="leaf l1"><path d="M0 0 C 18 -18 42 -14 50 -4 C 36 6 16 8 0 0 Z" fill="#22c55e"/></g>' +
      '<g class="leaf l2"><path d="M0 0 C -18 -18 -42 -14 -50 -4 C -36 6 -16 8 0 0 Z" fill="#22c55e"/></g>' +
      '<g class="leaf l3"><path d="M0 0 C 14 -14 32 -12 38 -3 C 28 5 12 6 0 0 Z" fill="#4ade80"/></g>' +
      '<g class="head"><g class="petals">' + petals + '</g><circle r="12" fill="#facc15" stroke="#eab308" stroke-width="3"/>' +
      '<circle cx="-4" cy="-2" r="1.8" fill="#1c2230"/><circle cx="4" cy="-2" r="1.8" fill="#1c2230"/>' +
      '<path class="mouth" d="M-4 4 Q0 7 4 4" stroke="#1c2230" stroke-width="1.6" fill="none" stroke-linecap="round"/></g>' +
      '</g>' +
      '<path d="M58 214 L142 214 L132 262 L68 262 Z" fill="#d9734e"/><rect x="52" y="206" width="96" height="16" rx="5" fill="#c2603d"/>' +
      '<ellipse cx="100" cy="207" rx="42" ry="4" fill="#7c3f24"/></svg>'
    );
  }

  var STYLES = {
    ring: function (box) {
      box.innerHTML =
        '<div class="ring-wrap qc-ring"><svg viewBox="0 0 100 100" aria-hidden="true">' +
        '<circle class="ring-track" cx="50" cy="50" r="45" stroke-width="7"></circle>' +
        '<circle class="ring-bar" cx="50" cy="50" r="45" stroke-width="7"></circle></svg>' +
        '<div class="ring-inner"><div class="qc-emoji"></div><div class="big-time"></div></div></div>';
      var bar = box.querySelector('.ring-bar');
      var emo = box.querySelector('.qc-emoji');
      bar.style.strokeDasharray = C;
      return function (p, s) {
        bar.style.strokeDashoffset = C * (1 - p);
        bar.style.stroke = s.loud ? '#ef4444' : s.done ? '#f59e0b' : '#8b5cf6';
        emo.textContent = s.done ? '🏆' : s.loud ? '😮' : s.running ? '🤫' : '😊';
      };
    },

    rocket: function (box) {
      box.innerHTML =
        '<div class="rocket-scene"><div class="moon">' + MOON_SVG + '</div><div class="track"></div>' +
        '<div class="rocket">' + ROCKET_SVG + '</div><div class="planet"></div></div>' +
        '<div class="qc-side"><div class="big-time"></div></div>';
      var scene = box.querySelector('.rocket-scene');
      var rocket = box.querySelector('.rocket');
      return function (p, s) {
        rocket.style.setProperty('--p', p);
        scene.classList.toggle('flying', s.running && !s.loud && !s.done);
        scene.classList.toggle('shaking', s.loud);
        scene.classList.toggle('landed', s.done);
      };
    },

    flower: function (box) {
      box.innerHTML = '<div class="flower-scene">' + flowerSvg() + '</div><div class="qc-side"><div class="big-time"></div></div>';
      var root = box.querySelector('.flower-svg');
      var stem = root.querySelector('.stem');
      var head = root.querySelector('.head');
      var petals = root.querySelector('.petals');
      var plant = root.querySelector('.plant');
      var mouth = root.querySelector('.mouth');
      var leaves = [root.querySelector('.l1'), root.querySelector('.l2'), root.querySelector('.l3')];
      return function (p, s) {
        var baseY = 208;
        var len = 26 + p * 150;
        var topY = baseY - len;
        stem.setAttribute('d', 'M100 ' + baseY + ' C 92 ' + (baseY - len * 0.35) + ' 108 ' + (baseY - len * 0.7) + ' 100 ' + topY);
        [0.22, 0.42, 0.62].forEach(function (at, i) {
          var grown = CK.clamp((p - at) / 0.15, 0, 1);
          var y = baseY - len * (0.3 + i * 0.2);
          leaves[i].setAttribute('transform', 'translate(' + (100 + (i === 1 ? -2 : 2)) + ' ' + y + ') scale(' + grown + ')');
        });
        var bloom = 0.25 + CK.clamp((p - 0.55) / 0.45, 0, 1) * 0.75;
        head.setAttribute('transform', 'translate(100 ' + topY + ') scale(' + (0.7 + p * 0.5) + ')');
        petals.setAttribute('transform', 'scale(' + bloom + ')');
        mouth.setAttribute('d', s.loud ? 'M-4 6 Q0 2 4 6' : 'M-4 4 Q0 8 4 4');
        plant.classList.toggle('droop', s.loud);
        root.classList.toggle('done', s.done);
      };
    }
  };

  document.addEventListener('DOMContentLoaded', function () {
    var stage = document.getElementById('stage');
    var display = document.getElementById('display');
    var statusEl = document.getElementById('status');
    var starsEl = document.getElementById('stars');
    var meterFill = document.getElementById('meterFill');
    var meterMark = document.getElementById('meterMark');
    var startBtn = document.getElementById('startBtn');
    var hudAlerts = document.getElementById('hudAlerts');
    var hudDb = document.getElementById('hudDb');
    var minsInput = document.getElementById('mins');
    var mic = new Mic({ sensKey: 'quiet.sensitivity' }); // own setting, separate from Noise Balls

    var goal = CK.store.get('qc.goal', 3 * 60000);
    var earned = 0;
    var alerts = 0;
    var state = 'idle'; // idle | running | paused | done
    var threshold = 30;
    var penalty = 'pause';
    var alertSound = 'off';
    var isLoud = false, loudFor = 0, quietFor = 0, lastSound = 0, hudTick = 0;
    var paint = function () {};
    var timeEl = null;

    for (var i = 0; i < 5; i++) starsEl.appendChild(CK.el('span', { text: '⭐' }));

    UI.stageBg(document.getElementById('bgPicker'), stage, 'qc');
    UI.seg(document.getElementById('styleSeg'), 'qc.style', 'rocket', function (v) {
      paint = (STYLES[v] || STYLES.rocket)(display);
      display.setAttribute('data-style', v);
      timeEl = display.querySelector('.big-time');
      render();
    });

    var presets = document.getElementById('presets');
    PRESETS.forEach(function (m) {
      var b = CK.el('button', { type: 'button', class: 'btn', 'data-m': m });
      b.addEventListener('click', function () { setGoal(m * 60000); });
      presets.appendChild(b);
    });
    function labelPresets() {
      presets.querySelectorAll('button').forEach(function (b) {
        b.textContent = CK.t('timer.nMin', { n: b.getAttribute('data-m') });
        b.classList.toggle('btn-primary', +b.getAttribute('data-m') * 60000 === goal);
      });
    }
    document.getElementById('setBtn').addEventListener('click', function () {
      var m = CK.clamp(+minsInput.value || 0, 1, 60);
      setGoal(m * 60000);
    });
    function setGoal(ms) {
      goal = ms;
      CK.store.set('qc.goal', ms);
      minsInput.value = Math.round(ms / 60000);
      reset();
      labelPresets();
    }
    minsInput.value = Math.round(goal / 60000);
    labelPresets();

    // "Allowed volume" on the relative scale: 0 = the room's measured background noise.
    // (New storage key, so very strict values saved by older versions don't carry over.)
    var baseline = UI.quietBaseline(mic, document.getElementById('remeasure'), function () { render(); });
    UI.range(document.getElementById('thr'), document.getElementById('thrVal'), 'qc.allowed', 30, function (v) {
      threshold = v;
      meterMark.style.left = v + '%';
      if (baseline) baseline.warnIfLow(v);
    });
    UI.seg(document.getElementById('penaltySeg'), 'qc.penalty', 'pause', function (v) { penalty = v; });
    UI.seg(document.getElementById('soundSeg'), 'qc.sound', 'off', function (v) { alertSound = v; });
    UI.micControls(mic, document.getElementById('sens'), document.getElementById('sensVal'));

    function start() {
      if (!mic.running) return CK.toast(CK.t('mic.startFirst'));
      if (!baseline.ready()) return CK.toast(CK.t('quiet.waitMeasure'));
      CK.sound.unlock();
      if (state === 'done') reset();
      state = 'running';
      CK.trackOnce('tool_start', { tool: 'quiet-challenge' });
      render();
    }
    function pause() {
      state = 'paused';
      render();
    }
    function reset() {
      state = 'idle';
      earned = 0;
      alerts = 0;
      setLoud(false);
      render();
    }
    function toggle() { state === 'running' ? pause() : start(); }

    function setLoud(on) {
      isLoud = on;
      stage.classList.toggle('is-loud', on);
    }

    function onNoise() {
      alerts++;
      if (penalty === 'reset') earned = 0;
      else if (penalty === 'minus') earned = Math.max(0, earned - 10000);
      var now = performance.now();
      if (alertSound !== 'off' && now - lastSound > 4000) {
        lastSound = now;
        if (alertSound === 'shh') CK.sound.shh();
        else CK.sound.beep();
      }
    }

    function complete() {
      state = 'done';
      earned = goal;
      CK.track('tool_complete', { tool: 'quiet-challenge', min: Math.round(goal / 60000), alerts: alerts });
      // Pro members: record today's plant in the semester garden (see assets/js/semester.js).
      CKSemester.recordQuiet(function (r) { if (r === 'planted') CK.toast(CK.t('sg.recorded')); });
      setLoud(false);
      CK.sound.chime();
      CK.confetti(4500);
      render();
    }

    function render() {
      if (!timeEl) return;
      var p = CK.clamp(earned / goal, 0, 1);
      timeEl.textContent = UI.fmtTime(goal - earned);
      paint(p, { loud: isLoud && state === 'running', running: state === 'running', done: state === 'done' });
      var lit = Math.floor(p * 5 + 1e-6);
      starsEl.querySelectorAll('span').forEach(function (s, i) { s.classList.toggle('on', i < lit); });
      var key, cls = '';
      if (state === 'done') { key = 'qc.status.done'; cls = 'good'; }
      else if (state === 'running' && isLoud) { key = 'qc.status.loud.' + penalty; cls = 'bad'; }
      else if (state === 'running') { key = 'qc.status.quiet'; cls = 'good'; }
      else if (mic.measuring) key = 'quiet.status.measuring';
      else if (state === 'paused') key = 'qc.status.paused';
      else key = mic.running ? 'qc.status.ready' : 'qc.status.needMic';
      statusEl.textContent = CK.t(key);
      statusEl.className = 'qc-status ' + cls;
      startBtn.textContent = CK.t(state === 'running' ? 'timer.pause' : state === 'paused' ? 'timer.resume' : state === 'done' ? 'timer.again' : 'qc.start');
      hudAlerts.textContent = CK.t('qc.alerts', { n: alerts });
    }

    mic.onFrame(function (abs, dt) {
      // Judge "too loud" relative to the room's background noise, not the raw mic level.
      var level = mic.rel;
      meterFill.style.width = level + '%';
      if (level > threshold) { loudFor += dt; quietFor = 0; }
      else { quietFor += dt; loudFor = 0; }

      if (state === 'running') {
        if (!isLoud && loudFor > 0.4) { setLoud(true); onNoise(); }
        else if (isLoud && quietFor > 0.8) setLoud(false);
        if (!isLoud) earned += dt * 1000;
        if (earned >= goal) complete();
      } else if (isLoud) setLoud(false);

      hudTick += dt;
      if (hudTick > 0.1) {
        hudTick = 0;
        hudDb.textContent = CK.t('noise.volume', { v: Math.round(mic.rel) });
        render();
      }
    });

    startBtn.addEventListener('click', toggle);
    document.getElementById('resetBtn').addEventListener('click', reset);
    CK.onKey('Space', toggle);
    CK.onKey('r', reset);
    document.addEventListener('ck:lang', function () { labelPresets(); render(); });

    render();
    // Measure the room right after the mic starts (short delay so the reading has settled).
    mic.gate(stage, function () { render(); setTimeout(baseline.measure, 300); });
  });
})();
