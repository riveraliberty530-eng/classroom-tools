/* Noise Balls: read aloud and the balls jump — the louder, the higher. Cheers at the target line, nudges when too quiet. */
(function () {
  'use strict';

  var COLORS = ['#ef4444', '#f59e0b', '#10b981', '#3b82f6', '#8b5cf6', '#ec4899', '#14b8a6', '#f97316', '#eab308', '#6366f1'];
  var FRUITS = ['🍎', '🍊', '🍋', '🍉', '🍇', '🍓', '🍑', '🥝', '🍒', '🍍'];
  var emojiCache = {};

  /** Emoji are slow to draw every frame, so render each one once to an offscreen canvas. */
  function emojiImg(ch, px) {
    var key = ch + '@' + px;
    if (emojiCache[key]) return emojiCache[key];
    var c = document.createElement('canvas');
    c.width = c.height = px;
    var x = c.getContext('2d');
    x.font = Math.round(px * 0.86) + 'px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText(ch, px / 2, px / 2 + px * 0.05);
    emojiCache[key] = c;
    return c;
  }

  document.addEventListener('DOMContentLoaded', function () {
    var stage = document.getElementById('stage');
    var canvas = document.getElementById('canvas');
    var g = canvas.getContext('2d');
    var meterFill = document.getElementById('meterFill');
    var meterMark = document.getElementById('meterMark');
    var hudDb = document.getElementById('hudDb');
    var mic = new Mic();

    var W = 0, H = 0, dpr = 1;
    var balls = [];
    var style = 'balls';
    var count = 36;
    var threshold = 45; // the "target line": reading at or above it counts as loud enough
    var promptSound = 'off';
    var lowPrompt = true;
    var lowDelay = 3;
    var cheerOn = true;
    var cheerEl = document.getElementById('cheer');
    var hudGoal = document.getElementById('hudGoal');

    /* ---------- Settings ---------- */
    UI.stageBg(document.getElementById('bgPicker'), stage, 'balls');
    UI.seg(document.getElementById('styleSeg'), 'balls.style', 'balls', function (v) {
      style = v;
      if (W && !mic.running) draw(0, t);
    });
    UI.range(document.getElementById('count'), document.getElementById('countVal'), 'balls.count', 36, function (v) {
      count = v;
      if (W) makeBalls();
    });
    UI.micControls(mic, document.getElementById('sens'), document.getElementById('sensVal'));

    /* Background-noise filter: everything below `gate` (fans, air con, the mic's own hiss)
       is ignored by the balls. Measured automatically when the mic starts. */
    var gate = 100; // balls stay still until the first measurement finishes
    var meterGate = document.getElementById('meterGate');
    var measureBtn = document.getElementById('measure');
    var gateCtl = UI.range(document.getElementById('gate'), document.getElementById('gateVal'), null, 15, function (v) {
      gate = v;
      meterGate.style.height = v + '%';
    });
    gate = 100;

    function measureAmbient() {
      if (!mic.running) return CK.toast(CK.t('mic.startFirst'));
      measureBtn.disabled = true;
      measureBtn.textContent = CK.t('balls.measuring');
      CK.toast(CK.t('balls.measuringToast'));
      gate = 100;
      UI.measureAmbient(mic, 2000).then(function (ambient) {
        gateCtl.set(Math.round(CK.clamp(ambient + 8, 8, 60)));
        measureBtn.disabled = false;
        measureBtn.textContent = CK.t('balls.measure');
        // The target line must sit above the filtered zone, or the goal is reached by silence.
        if (threshold < gate + 10) {
          target.set(Math.min(95, gate + 10));
          CK.toast(CK.t('balls.measuredRaised', { n: gate, t: threshold }));
        } else {
          CK.toast(CK.t('balls.measured', { n: gate }));
        }
      });
    }
    measureBtn.addEventListener('click', measureAmbient);
    var target = UI.range(document.getElementById('thr'), document.getElementById('thrVal'), 'balls.target', 45, function (v) {
      threshold = v;
      meterMark.style.bottom = v + '%';
    });
    UI.check(document.getElementById('lowPrompt'), 'balls.lowPrompt', true, function (v) { lowPrompt = v; });
    UI.range(document.getElementById('lowDelay'), document.getElementById('lowDelayVal'), 'balls.lowDelay', 3, function (v) { lowDelay = v; }, function (v) {
      return CK.t('balls.seconds', { n: v });
    });
    UI.check(document.getElementById('cheerOn'), 'balls.cheer', true, function (v) { cheerOn = v; });
    UI.seg(document.getElementById('soundSeg'), 'balls.sound', 'off', function (v) {
      promptSound = v;
      CK.sound.unlock();
    });
    function setMarkLabel() { meterMark.setAttribute('data-label', CK.t('balls.targetShort')); }
    setMarkLabel();
    document.addEventListener('ck:lang', setMarkLabel);

    var meter = document.getElementById('meter');
    UI.dragMark(meter, target, 5, 95);

    /* ---------- Canvas sizing ---------- */
    function resize() {
      var r = stage.getBoundingClientRect();
      if (!r.width || !r.height) return; // hidden tab / zero-size window: wait for a real size
      dpr = window.devicePixelRatio || 1;
      var oldW = W, oldH = H;
      W = r.width;
      H = r.height;
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      if (!balls.length || !oldW) makeBalls();
      else {
        // Keep balls but rescale positions and sizes to the new stage.
        var base = baseRadius();
        balls.forEach(function (b) {
          b.x = (b.x / oldW) * W;
          b.y = (b.y / oldH) * H;
          b.r = base * b.k;
        });
        if (!mic.running) draw(0, 0);
      }
    }
    function baseRadius() {
      return CK.clamp(Math.sqrt((W * H * 0.28) / (count * Math.PI)), 12, 90);
    }
    function makeBalls() {
      var base = baseRadius();
      balls = [];
      for (var i = 0; i < count; i++) {
        var k = 0.8 + Math.random() * 0.4;
        var r = base * k;
        balls.push({
          x: r + Math.random() * (W - 2 * r),
          y: H - r - Math.random() * H * 0.6,
          vx: 0, vy: 0, r: r, k: k,
          c: COLORS[i % COLORS.length],
          blink: Math.random() * 5,
          rot: Math.random() * Math.PI * 2,
          fruit: FRUITS[i % FRUITS.length],
          grounded: false
        });
      }
      // Let them settle on the floor before the first frame is shown.
      for (var s = 0; s < 240; s++) step(1 / 60, 0);
      if (!mic.running) draw(0, 0);
    }
    window.addEventListener('resize', resize);

    /* ---------- Physics ---------- */
    function step(dt, level) {
      var grav = H * 2.6;
      // Only the part of the sound above the background-noise filter makes balls move.
      var e = level > gate ? (level - gate) / (100 - gate) : 0;
      var i, j, b;
      for (i = 0; i < balls.length; i++) {
        b = balls[i];
        b.vy += grav * dt;
        // Resting balls get kicked upward. Louder = more often and much higher;
        // near full volume they can reach the top of the screen.
        if (b.grounded && e > 0.03 && Math.random() < (2 + 16 * e) * e * dt) {
          // Soft voices = small hops; full volume = up to the top of the screen.
          var h = (H - 2 * b.r) * Math.min(1.05, Math.pow(e, 0.9) * (0.7 + Math.random() * 0.5));
          b.vy = -Math.sqrt(2 * grav * h);
          b.vx += (Math.random() - 0.5) * e * W * 1.1;
        }
        b.grounded = false;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.rot += (b.vx * dt) / b.r;
        b.vx *= Math.pow(0.55, dt);
        if (b.x - b.r < 0) { b.x = b.r; b.vx = Math.abs(b.vx) * 0.8; }
        if (b.x + b.r > W) { b.x = W - b.r; b.vx = -Math.abs(b.vx) * 0.8; }
        if (b.y - b.r < 0) { b.y = b.r; b.vy = Math.abs(b.vy) * 0.5; }
        if (b.y + b.r > H) {
          b.y = H - b.r;
          b.vy = -b.vy * (0.45 + 0.3 * e); // bouncier when it's loud
          if (Math.abs(b.vy) < 60) b.vy = 0;
          b.vx *= Math.pow(0.15, dt);
          b.grounded = true;
        }
      }
      // Ball–ball collisions (n <= 80, so the simple O(n²) pass is fine).
      for (i = 0; i < balls.length; i++) {
        var a = balls[i];
        for (j = i + 1; j < balls.length; j++) {
          b = balls[j];
          var dx = b.x - a.x, dy = b.y - a.y;
          var min = a.r + b.r;
          var d2 = dx * dx + dy * dy;
          if (d2 >= min * min || d2 === 0) continue;
          var d = Math.sqrt(d2);
          var nx = dx / d, ny = dy / d;
          var overlap = min - d;
          var ma = a.r * a.r, mb = b.r * b.r, mt = ma + mb;
          a.x -= nx * overlap * (mb / mt);
          a.y -= ny * overlap * (mb / mt);
          b.x += nx * overlap * (ma / mt);
          b.y += ny * overlap * (ma / mt);
          var rv = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
          if (rv < 0) {
            var jimp = (-(1 + 0.5) * rv) / (1 / ma + 1 / mb);
            a.vx -= (jimp / ma) * nx; a.vy -= (jimp / ma) * ny;
            b.vx += (jimp / mb) * nx; b.vy += (jimp / mb) * ny;
          }
          // A ball sitting on another counts as resting, so stacks can jump too.
          if (ny > 0.5) a.grounded = a.grounded || Math.abs(a.vy) < 120;
          if (ny < -0.5) b.grounded = b.grounded || Math.abs(b.vy) < 120;
        }
      }
    }

    /* ---------- Drawing ---------- */
    function drawBall(b) {
      var grd = g.createRadialGradient(b.x - b.r * 0.35, b.y - b.r * 0.4, b.r * 0.1, b.x, b.y, b.r);
      grd.addColorStop(0, '#ffffff');
      grd.addColorStop(0.18, b.c);
      grd.addColorStop(1, shade(b.c, -0.25));
      g.fillStyle = grd;
      g.beginPath();
      g.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      g.fill();
    }
    function drawBubble(b) {
      g.fillStyle = hexA(b.c, 0.18);
      g.strokeStyle = hexA(b.c, 0.85);
      g.lineWidth = Math.max(2, b.r * 0.08);
      g.beginPath();
      g.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.strokeStyle = 'rgba(255,255,255,0.8)';
      g.lineWidth = Math.max(2, b.r * 0.1);
      g.lineCap = 'round';
      g.beginPath();
      g.arc(b.x, b.y, b.r * 0.68, Math.PI * 1.1, Math.PI * 1.45);
      g.stroke();
    }
    function drawFace(b, level, t) {
      g.fillStyle = b.c;
      g.beginPath();
      g.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      g.fill();
      // Reading-aloud mood: sleepy when quiet, smiling near the target, laughing above it.
      var r = b.r;
      var ex = r * 0.34, ey = -r * 0.18, er = r * 0.17;
      var blinking = ((t + b.blink) % 4.5) < 0.12;
      var happy = level >= threshold;
      var sleepy = level < threshold * 0.5;
      g.fillStyle = '#fff';
      [-1, 1].forEach(function (s) {
        g.beginPath();
        if (blinking) g.ellipse(b.x + s * ex, b.y + ey, er, er * 0.15, 0, 0, Math.PI * 2);
        else if (sleepy) g.ellipse(b.x + s * ex, b.y + ey + er * 0.35, er, er * 0.45, 0, 0, Math.PI); // drooping lids
        else g.arc(b.x + s * ex, b.y + ey, er * (happy ? 1.2 : 1), 0, Math.PI * 2);
        g.fill();
        if (!blinking) {
          g.fillStyle = '#1c2230';
          g.beginPath();
          if (sleepy) g.arc(b.x + s * ex, b.y + ey + er * 0.5, er * 0.32, 0, Math.PI * 2);
          // Pupils look the way the ball moves, but always stay inside the eye.
          else g.arc(b.x + s * ex + CK.clamp(b.vx * 0.001, -0.45, 0.45) * er, b.y + ey + CK.clamp(b.vy * 0.001, -0.45, 0.45) * er, er * 0.5, 0, Math.PI * 2);
          g.fill();
          g.fillStyle = '#fff';
        }
      });
      g.strokeStyle = '#1c2230';
      g.fillStyle = '#1c2230';
      g.lineWidth = Math.max(2, r * 0.08);
      g.lineCap = 'round';
      var my = b.y + r * 0.32;
      g.beginPath();
      if (happy) {
        // Big open laugh: a "D" shape with a tongue
        g.moveTo(b.x - r * 0.3, my - r * 0.08);
        g.quadraticCurveTo(b.x, my + r * 0.5, b.x + r * 0.3, my - r * 0.08);
        g.closePath();
        g.fill();
        g.fillStyle = '#f87171';
        g.beginPath();
        g.ellipse(b.x, my + r * 0.13, r * 0.12, r * 0.06, 0, 0, Math.PI * 2);
        g.fill();
      } else if (!sleepy) {
        g.arc(b.x, my - r * 0.18, r * 0.3, Math.PI * 0.2, Math.PI * 0.8); // smile
        g.stroke();
      } else {
        g.ellipse(b.x, my, r * 0.07, r * 0.09, 0, 0, Math.PI * 2); // small yawn
        g.fill();
      }
    }

    function drawFruit(b) {
      // Bucket sizes to the nearest 8px so the cache stays small.
      var px = Math.ceil((b.r * 2.3 * dpr) / 8) * 8;
      var img = emojiImg(b.fruit, px);
      var s = (b.r * 2.3);
      g.save();
      g.translate(b.x, b.y);
      g.rotate(b.rot);
      g.drawImage(img, -s / 2, -s / 2, s, s);
      g.restore();
    }

    function drawMonster(b, level, t) {
      var r = b.r, loud = level > threshold;
      g.save();
      g.translate(b.x, b.y);
      // Horns
      g.fillStyle = shade(b.c, -0.3);
      [-1, 1].forEach(function (s) {
        g.beginPath();
        g.moveTo(s * r * 0.35, -r * 0.8);
        g.lineTo(s * r * 0.62, -r * 1.25);
        g.lineTo(s * r * 0.72, -r * 0.6);
        g.closePath();
        g.fill();
      });
      // Fuzzy body: a wobbly outline
      g.fillStyle = b.c;
      g.beginPath();
      for (var k = 0; k <= 24; k++) {
        var a = (k / 24) * Math.PI * 2;
        var rr = r * (1 + 0.06 * Math.sin(a * 6 + t * 3 + b.blink));
        if (k === 0) g.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
        else g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      g.fill();
      // One big eye (half-closed and sleepy when the room is quiet)
      var sleepy = level < threshold * 0.5;
      var eyeR = r * (loud ? 0.42 : 0.36);
      var blinking = ((t + b.blink) % 5) < 0.14;
      g.fillStyle = '#fff';
      g.beginPath();
      if (blinking) g.ellipse(0, -r * 0.18, eyeR, eyeR * 0.12, 0, 0, Math.PI * 2);
      else g.arc(0, -r * 0.18, eyeR, 0, Math.PI * 2);
      g.fill();
      if (sleepy && !blinking) {
        g.fillStyle = shade(b.c, -0.15); // eyelid
        g.beginPath();
        g.arc(0, -r * 0.18, eyeR * 1.04, Math.PI, Math.PI * 2);
        g.fill();
      }
      if (!blinking) {
        g.fillStyle = '#1c2230';
        g.beginPath();
        g.arc(CK.clamp(b.vx * 0.003, -0.15, 0.15) * r, -r * 0.18 + CK.clamp(b.vy * 0.0008, -0.12, 0.12) * r, eyeR * (loud ? 0.35 : 0.5), 0, Math.PI * 2);
        g.fill();
      }
      // Mouth with two little teeth; opens wide when loud.
      var mh = loud ? r * 0.32 : level > threshold * 0.5 ? r * 0.16 : r * 0.08;
      g.fillStyle = '#3b0d1a';
      g.beginPath();
      g.ellipse(0, r * 0.42, r * 0.36, mh, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#fff';
      [-1, 1].forEach(function (s) {
        g.beginPath();
        g.moveTo(s * r * 0.08, r * 0.42 - mh);
        g.lineTo(s * r * 0.2, r * 0.42 - mh);
        g.lineTo(s * r * 0.14, r * 0.42 - mh + r * 0.13);
        g.closePath();
        g.fill();
      });
      g.restore();
    }

    function drawStar(b, level) {
      var r = b.r * 1.08;
      g.save();
      g.translate(b.x, b.y);
      g.rotate(b.rot * 0.6);
      g.shadowColor = hexA(b.c, 0.7);
      g.shadowBlur = level > threshold ? r * 0.8 : r * 0.3;
      g.fillStyle = b.c;
      g.beginPath();
      for (var k = 0; k < 10; k++) {
        var a = -Math.PI / 2 + (k * Math.PI) / 5;
        var rr = k % 2 ? r * 0.48 : r;
        g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      g.closePath();
      g.fill();
      g.shadowBlur = 0;
      g.fillStyle = 'rgba(255,255,255,.45)';
      g.beginPath();
      g.arc(-r * 0.14, -r * 0.16, r * 0.14, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }

    function draw(level, t) {
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, W, H);
      for (var i = 0; i < balls.length; i++) {
        var b = balls[i];
        if (style === 'faces') drawFace(b, level, t);
        else if (style === 'bubbles') drawBubble(b);
        else if (style === 'fruits') drawFruit(b);
        else if (style === 'monsters') drawMonster(b, level, t);
        else if (style === 'stars') drawStar(b, level);
        else drawBall(b);
      }
    }

    function shade(hex, amt) {
      var n = parseInt(hex.slice(1), 16);
      var r = (n >> 16) & 255, gg = (n >> 8) & 255, bb = n & 255;
      var f = function (c) { return Math.round(CK.clamp(c + c * amt, 0, 255)); };
      return 'rgb(' + f(r) + ',' + f(gg) + ',' + f(bb) + ')';
    }
    function hexA(hex, a) {
      var n = parseInt(hex.slice(1), 16);
      return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
    }

    /* ---------- Reading prompts: cheer at/above the target line, nudge when it stays too quiet ---------- */
    var CHEERS = 6;
    var aboveFor = 0, belowFor = 0, mood = 'idle', lastSound = 0, hudTick = 0, t = 0;
    var goalMs = 0, cheerIdx = 0, cheerSwap = 0, shown = '';

    function showCheer(kind, text) {
      var key = kind + '|' + text;
      if (shown === key) return;
      shown = key;
      cheerEl.textContent = text;
      cheerEl.className = 'cheer ' + kind;
      void cheerEl.offsetWidth; // restart the pop animation for each new message
      cheerEl.classList.add('show');
    }
    function hideCheer() {
      if (!shown) return;
      shown = '';
      cheerEl.classList.remove('show');
    }

    function updatePrompts(level, dt) {
      if (level >= threshold) { aboveFor += dt; belowFor = 0; goalMs += dt * 1000; }
      else { belowFor += dt; aboveFor = 0; }
      var now = performance.now();

      if (aboveFor > 0.5) {
        if (mood !== 'good') {
          mood = 'good';
          cheerIdx = Math.floor(Math.random() * CHEERS);
          cheerSwap = 0;
          if (promptSound === 'on' && now - lastSound > 8000) { lastSound = now; CK.sound.chime(); }
        }
        cheerSwap += dt;
        if (cheerSwap > 4) { cheerSwap = 0; cheerIdx = (cheerIdx + 1) % CHEERS; }
        if (cheerOn) showCheer('good', CK.t('balls.cheer.' + cheerIdx));
        else hideCheer();
      } else if (belowFor > lowDelay) {
        if (mood !== 'low') {
          mood = 'low';
          if (promptSound === 'on' && now - lastSound > 8000) { lastSound = now; CK.sound.beep(); }
        }
        if (lowPrompt) showCheer('low', CK.t('balls.low'));
        else hideCheer();
      } else if (mood === 'good' && belowFor > 1.2) {
        // Short pauses between sentences shouldn't flicker the banner.
        mood = 'idle';
        hideCheer();
      }
    }

    function renderHud() {
      hudDb.textContent = CK.t('noise.volume', { v: Math.round(mic.level) });
      hudGoal.textContent = CK.t('balls.goalTime', { t: UI.fmtTime(Math.floor(goalMs / 1000) * 1000) });
    }

    document.getElementById('resetGoal').addEventListener('click', function () {
      goalMs = 0;
      renderHud();
    });
    document.addEventListener('ck:lang', function () { shown = ''; if (mic.running) renderHud(); });

    mic.onFrame(function (level, dt) {
      t += dt;
      step(dt, level);
      draw(level, t);
      meterFill.style.height = level + '%';
      meter.classList.toggle('on-target', level >= threshold);
      updatePrompts(level, dt);
      hudTick += dt;
      if (hudTick > 0.25) {
        hudTick = 0;
        renderHud();
      }
    });

    resize();
    draw(0, 0);
    document.addEventListener('ck:theme', function () { draw(mic.level, t); });
    // Measure the room as soon as the mic is on (short delay so the level meter has settled).
    mic.gate(stage, function () {
      CK.trackOnce('tool_start', { tool: 'noise-balls', style: style });
      setTimeout(measureAmbient, 300);
    });
  });
})();
