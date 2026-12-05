/* Quiet Garden: plants sprout one by one while the class stays quiet.
   When it gets too loud a storm rolls in and growth stops (or the newest plant wilts).
   Everything is drawn on a canvas in "unit space" (1 unit ≈ the height of a big plant). */
(function () {
  'use strict';

  var PRESETS = [1, 2, 3, 5, 8, 10, 15, 20];
  var THEMES = {
    garden: { icon: '🌷', kinds: ['daisy', 'tulip', 'tulip', 'sunflower', 'bush', 'daisy'] },
    forest: { icon: '🌳', kinds: ['oak', 'pine', 'pine', 'autumn', 'oak', 'mushroom'] },
    ocean: { icon: '🐠', kinds: ['seaweed', 'coral', 'seaweed', 'fan', 'anemone', 'starfish'] }
  };
  var SIZE = { oak: 1.2, autumn: 1.2, pine: 1.25, sunflower: 1.05, seaweed: 1.05, coral: 1.1, fan: 1.1 };
  var FLOWER = ['#ef4444', '#f472b6', '#f59e0b', '#a855f7', '#fb7185', '#38bdf8'];
  var CORAL = ['#fb7185', '#f97316', '#f472b6', '#facc15', '#c084fc'];
  var FISH = ['#f97316', '#facc15', '#38bdf8', '#f472b6', '#a3e635'];
  var BUTTERFLY = ['#f472b6', '#facc15', '#60a5fa', '#c084fc', '#fb923c'];

  /* ---------- small helpers ---------- */
  function rng(seed) {
    return function () {
      seed = (seed + 0x6d2b79f5) | 0;
      var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function c01(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }
  function easeOutBack(x) {
    var c1 = 1.70158, c3 = c1 + 1;
    return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
  }
  function hexA(hex, a) {
    var n = parseInt(hex.slice(1), 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }
  function circle(g, x, y, r, fill) {
    g.fillStyle = fill;
    g.beginPath();
    g.arc(x, y, Math.max(0, r), 0, Math.PI * 2);
    g.fill();
  }
  function ellipse(g, x, y, rx, ry, rot, fill) {
    g.fillStyle = fill;
    g.beginPath();
    g.ellipse(x, y, Math.max(0, rx), Math.max(0, ry), rot || 0, 0, Math.PI * 2);
    g.fill();
  }
  function stem(g, s, w, bend) {
    g.strokeStyle = '#3f9b45';
    g.lineWidth = w;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(0, 0);
    g.quadraticCurveTo(bend * s, -s * 0.5, 0, -s);
    g.stroke();
  }
  function leaf(g, x, y, len, ang, fill) {
    if (len <= 0) return;
    g.save();
    g.translate(x, y);
    g.rotate(ang);
    ellipse(g, len / 2, 0, len / 2, len * 0.24, 0, fill);
    g.restore();
  }
  function cloudShape(g, x, y, s, fill) {
    g.fillStyle = fill;
    g.beginPath();
    g.arc(x - s * 0.9, y, s * 0.6, 0, Math.PI * 2);
    g.arc(x, y - s * 0.35, s * 0.85, 0, Math.PI * 2);
    g.arc(x + s * 0.9, y, s * 0.65, 0, Math.PI * 2);
    g.arc(x + s * 0.1, y + s * 0.2, s * 0.7, 0, Math.PI * 2);
    g.fill();
  }

  /* ---------- plant kinds (unit space: base at 0,0, up is -y; k = growth 0..1) ---------- */
  var KINDS = {
    daisy: function (g, k, p) {
      var s = 0.6 * c01(k / 0.6);
      stem(g, s, 0.028, p.bend);
      var lf = 0.1 * c01((k - 0.3) / 0.3);
      leaf(g, 0.005, -s * 0.38, lf, -0.6, '#4caf50');
      leaf(g, -0.005, -s * 0.24, lf, Math.PI + 0.6, '#4caf50');
      g.translate(0, -s);
      var bl = c01((k - 0.55) / 0.45);
      if (bl <= 0) return circle(g, 0, 0, 0.026, '#65a30d');
      for (var i = 0; i < 12; i++) {
        g.rotate(Math.PI / 6);
        ellipse(g, 0, -0.055 * bl, 0.02 * bl + 0.004, 0.052 * bl, 0, '#ffffff');
      }
      circle(g, 0, 0, 0.034 * (0.6 + 0.4 * bl), '#facc15');
    },

    tulip: function (g, k, p) {
      var s = 0.52 * c01(k / 0.6);
      var lf = c01((k - 0.15) / 0.4);
      g.fillStyle = '#4caf50';
      [-1, 1].forEach(function (side) {
        g.beginPath();
        g.moveTo(0, 0);
        g.quadraticCurveTo(side * 0.12, -0.1 * lf, side * 0.07 * lf, -0.3 * lf);
        g.quadraticCurveTo(side * 0.02, -0.12 * lf, 0, 0);
        g.fill();
      });
      stem(g, s, 0.026, p.bend);
      g.translate(0, -s);
      if (k < 0.35) return circle(g, 0, 0, 0.022, '#65a30d');
      var bl = 0.4 + 0.6 * c01((k - 0.45) / 0.55);
      var w = 0.07 * bl, ht = 0.11 * bl;
      g.fillStyle = p.color;
      g.beginPath();
      g.moveTo(-w, -ht);
      g.lineTo(-w * 0.45, -ht * 0.62);
      g.lineTo(0, -ht * 1.05);
      g.lineTo(w * 0.45, -ht * 0.62);
      g.lineTo(w, -ht);
      g.quadraticCurveTo(w * 1.05, ht * 0.1, 0, ht * 0.28);
      g.quadraticCurveTo(-w * 1.05, ht * 0.1, -w, -ht);
      g.fill();
      ellipse(g, -w * 0.35, -ht * 0.35, w * 0.16, ht * 0.4, 0.2, 'rgba(255,255,255,.28)');
    },

    sunflower: function (g, k, p) {
      var s = 0.9 * c01(k / 0.65);
      stem(g, s, 0.038, p.bend * 0.6);
      var lf = 0.16 * c01((k - 0.25) / 0.35);
      leaf(g, 0.01, -s * 0.32, lf, -0.4, '#43a047');
      leaf(g, -0.01, -s * 0.55, lf * 0.9, Math.PI + 0.4, '#43a047');
      g.translate(0, -s);
      var bl = c01((k - 0.6) / 0.4);
      if (bl <= 0) return circle(g, 0, 0, 0.04, '#65a30d');
      g.rotate(-0.15);
      for (var i = 0; i < 16; i++) {
        g.rotate(Math.PI / 8);
        ellipse(g, 0, -0.075 * bl, 0.022 * bl + 0.004, 0.05 * bl, 0, i % 2 ? '#fbbf24' : '#f59e0b');
      }
      circle(g, 0, 0, 0.05 * bl + 0.012, '#7c2d12');
      circle(g, -0.012 * bl, -0.012 * bl, 0.02 * bl, 'rgba(255,255,255,.12)');
    },

    bush: function (g, k, p) {
      var sc = easeOutBack(c01(k));
      var blobs = [[-0.11, -0.08, 0.1], [0.11, -0.09, 0.11], [0, -0.16, 0.12], [0, -0.07, 0.11]];
      blobs.forEach(function (b, i) { circle(g, b[0] * sc, b[1] * sc, b[2] * sc, i % 2 ? '#57b85c' : '#3f9b45'); });
      var bl = c01((k - 0.7) / 0.3);
      if (bl > 0) p.dots.forEach(function (d) { circle(g, d[0] * 0.2 * sc, -0.06 - d[1] * 0.16 * sc, 0.016 * bl, p.color); });
    },

    oak: function (g, k, p, t, storm, autumn) {
      var tg = c01(k / 0.45), th = 0.4 * tg;
      g.fillStyle = '#8b5a2b';
      g.beginPath();
      g.moveTo(-0.04, 0);
      g.lineTo(-0.024, -th);
      g.lineTo(0.024, -th);
      g.lineTo(0.04, 0);
      g.fill();
      var cg = easeOutBack(c01((k - 0.3) / 0.7));
      if (cg <= 0.001) return;
      g.translate(0, -th);
      var pal = autumn ? ['#c2410c', '#ea580c', '#f59e0b'] : ['#2f855a', '#38a169', '#48bb78'];
      [[0, -0.12, 0.17], [-0.13, -0.03, 0.12], [0.13, -0.03, 0.12], [-0.07, -0.22, 0.11], [0.08, -0.21, 0.11]].forEach(function (b, i) {
        circle(g, b[0] * cg, b[1] * cg, b[2] * cg, pal[i % 3]);
      });
      circle(g, -0.05 * cg, -0.18 * cg, 0.05 * cg, 'rgba(255,255,255,.12)');
      if (autumn && k >= 1) {
        // A couple of leaves drifting down
        for (var i = 0; i < 2; i++) {
          var f = ((t * 0.25 + p.seed * 0.13 + i * 0.5) % 1);
          ellipse(g, Math.sin(t * 2 + i * 3) * 0.08, -0.05 + f * 0.42, 0.014, 0.008, t * 3 + i, pal[i] );
        }
      }
    },

    autumn: function (g, k, p, t, storm) { KINDS.oak(g, k, p, t, storm, true); },

    pine: function (g, k) {
      var tg = c01(k / 0.3);
      g.fillStyle = '#7c4a24';
      g.fillRect(-0.02, -0.1 * tg, 0.04, 0.1 * tg);
      var cg = easeOutBack(c01((k - 0.15) / 0.85));
      for (var i = 0; i < 3; i++) {
        var base = -0.07 - i * 0.17 * cg;
        var w = (0.17 - i * 0.04) * cg;
        g.fillStyle = i % 2 ? '#25804d' : '#1f6f43';
        g.beginPath();
        g.moveTo(-w, base);
        g.lineTo(w, base);
        g.lineTo(0, base - 0.27 * cg);
        g.fill();
      }
    },

    mushroom: function (g, k, p) {
      var sc = easeOutBack(c01(k));
      g.scale(sc, sc);
      g.fillStyle = '#f5efe1';
      g.fillRect(-0.025, -0.09, 0.05, 0.09);
      g.fillStyle = p.color;
      g.beginPath();
      g.ellipse(0, -0.085, 0.085, 0.065, 0, Math.PI, Math.PI * 2);
      g.fill();
      circle(g, -0.04, -0.11, 0.012, '#fff');
      circle(g, 0.02, -0.13, 0.014, '#fff');
      circle(g, 0.05, -0.1, 0.01, '#fff');
    },

    seaweed: function (g, k, p, t, storm) {
      var len = (0.55 + p.h * 0.4) * (1 - Math.pow(1 - c01(k), 3));
      g.lineCap = 'round';
      g.lineJoin = 'round';
      for (var j = 0; j < 3; j++) {
        var off = (j - 1) * 0.035;
        var L = len * (1 - 0.15 * Math.abs(j - 1));
        g.strokeStyle = j % 2 ? '#15803d' : '#22c55e';
        g.lineWidth = 0.03;
        g.beginPath();
        for (var i = 0; i <= 12; i++) {
          var f = i / 12;
          var x = off + Math.sin(t * 1.4 + f * 3 + j * 1.7 + p.seed) * 0.05 * f * (1 + storm * 2);
          if (i === 0) g.moveTo(x, 0);
          else g.lineTo(x, -L * f);
        }
        g.stroke();
      }
    },

    coral: function (g, k, p) {
      var sc = easeOutBack(c01(k));
      g.scale(sc, sc);
      g.strokeStyle = p.color;
      g.lineCap = 'round';
      p.branches.forEach(function (b) {
        g.lineWidth = b.w;
        g.beginPath();
        g.moveTo(b.x1, b.y1);
        g.lineTo(b.x2, b.y2);
        g.stroke();
        if (b.tip) circle(g, b.x2, b.y2, b.w * 0.75, hexA(p.color, 0.7));
      });
    },

    fan: function (g, k, p) {
      var sc = easeOutBack(c01(k));
      g.scale(sc, sc);
      g.strokeStyle = p.color;
      g.lineWidth = 0.022;
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(0, -0.08);
      g.stroke();
      g.fillStyle = hexA(p.color, 0.45);
      g.beginPath();
      g.moveTo(0, -0.08);
      g.arc(0, -0.08, 0.2, Math.PI * 1.15, Math.PI * 1.85);
      g.closePath();
      g.fill();
      g.lineWidth = 0.008;
      for (var i = 0; i <= 8; i++) {
        var a = Math.PI * (1.15 + (0.7 * i) / 8);
        g.beginPath();
        g.moveTo(0, -0.08);
        g.lineTo(Math.cos(a) * 0.2, -0.08 + Math.sin(a) * 0.2);
        g.stroke();
      }
      g.lineWidth = 0.014;
      g.beginPath();
      g.arc(0, -0.08, 0.2, Math.PI * 1.15, Math.PI * 1.85);
      g.stroke();
    },

    anemone: function (g, k, p, t, storm) {
      var sc = easeOutBack(c01(k));
      g.scale(sc, sc);
      g.lineCap = 'round';
      for (var i = 0; i < 9; i++) {
        var a = Math.PI * (1.1 + (0.8 * i) / 8);
        var sx = Math.cos(a) * 0.06, sy = -0.03 + Math.sin(a) * 0.03;
        var tx = sx + Math.cos(a) * 0.08 + Math.sin(t * 2 + i + p.seed) * 0.02 * (1 + storm * 2);
        var ty = sy - 0.12;
        g.strokeStyle = hexA(p.color, 0.9);
        g.lineWidth = 0.02;
        g.beginPath();
        g.moveTo(sx, sy);
        g.quadraticCurveTo(sx + Math.cos(a) * 0.03, sy - 0.07, tx, ty);
        g.stroke();
        circle(g, tx, ty, 0.012, '#fde2f3');
      }
      ellipse(g, 0, -0.03, 0.075, 0.045, 0, p.color);
    },

    starfish: function (g, k, p) {
      var sc = easeOutBack(c01(k));
      g.translate(0, -0.03 * sc);
      g.scale(sc, sc);
      g.rotate(p.rot0);
      g.fillStyle = '#fb923c';
      g.beginPath();
      for (var i = 0; i < 10; i++) {
        var a = -Math.PI / 2 + (i * Math.PI) / 5;
        var r = i % 2 ? 0.032 : 0.075;
        g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      g.closePath();
      g.fill();
      for (var j = 0; j < 5; j++) {
        var b = -Math.PI / 2 + (j * 2 * Math.PI) / 5;
        circle(g, Math.cos(b) * 0.04, Math.sin(b) * 0.04, 0.007, '#fed7aa');
      }
    }
  };

  /* Pre-generate a branching coral in unit space so it looks the same every frame. */
  function makeCoral(r) {
    var out = [];
    (function grow(x, y, ang, len, depth) {
      var x2 = x + Math.cos(ang) * len, y2 = y + Math.sin(ang) * len;
      out.push({ x1: x, y1: y, x2: x2, y2: y2, w: 0.032 * (1 - depth * 0.2), tip: depth === 3 });
      if (depth >= 3) return;
      var spread = 0.35 + r() * 0.3;
      grow(x2, y2, ang - spread, len * (0.68 + r() * 0.1), depth + 1);
      grow(x2, y2, ang + spread, len * (0.68 + r() * 0.1), depth + 1);
    })(0, 0, -Math.PI / 2 + (r() - 0.5) * 0.3, 0.17, 0);
    return out;
  }

  document.addEventListener('DOMContentLoaded', function () {
    var stage = document.getElementById('stage');
    var canvas = document.getElementById('canvas');
    var g = canvas.getContext('2d');
    var statusEl = document.getElementById('status');
    var startBtn = document.getElementById('startBtn');
    var timeEl = document.getElementById('time');
    var countEl = document.getElementById('count');
    var countIco = document.getElementById('countIco');
    var countLabel = document.getElementById('countLabel');
    var barEl = document.getElementById('bar');
    var volEl = document.getElementById('vol');
    var meter = document.getElementById('meter');
    var meterFill = document.getElementById('meterFill');
    var meterMark = document.getElementById('meterMark');
    var minsInput = document.getElementById('mins');
    var mic = new Mic({ sensKey: 'quiet.sensitivity' }); // own setting, separate from Noise Balls

    var W = 0, H = 0, dpr = 1;
    var theme = 'garden';
    var goal = CK.store.get('qg.goal', 5 * 60000);
    var total = 24; // plants at the end of the challenge
    var threshold = 30;
    var penalty = 'pause';
    var alertSound = 'off';

    var state = 'idle'; // idle | running | paused | done
    var quiet = 0; // ms of quiet time earned
    var spawned = 0;
    var plants = [];
    var critters = [];
    var bubbles = [];
    var hills = [];
    var isLoud = false, loudFor = 0, quietFor = 0, lastSound = 0;
    var storm = 0, doneAmt = 0, t = 0, seedCounter = 1;

    /* ---------- settings ---------- */
    UI.seg(document.getElementById('themeSeg'), 'qg.theme', 'garden', function (v) {
      theme = THEMES[v] ? v : 'garden';
      countIco.textContent = THEMES[theme].icon;
      reset();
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
      setGoal(CK.clamp(+minsInput.value || 0, 1, 60) * 60000);
    });
    minsInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') document.getElementById('setBtn').click(); });
    function setGoal(ms) {
      goal = ms;
      CK.store.set('qg.goal', ms);
      minsInput.value = Math.round(ms / 60000);
      labelPresets();
      densityHint();
      reset();
    }
    minsInput.value = Math.round(goal / 60000);

    UI.seg(document.getElementById('densitySeg'), 'qg.density', '24', function (v) {
      total = +v;
      densityHint();
      reset();
    });
    function densityHint() {
      document.getElementById('densityHint').textContent = CK.t('qg.densityHint', { s: Math.round(goal / total / 1000), n: total });
    }

    // "Allowed volume" on the relative scale: 0 = the room's measured background noise.
    // (New storage key, so very strict values saved by older versions don't carry over.)
    var baseline = UI.quietBaseline(mic, document.getElementById('remeasure'), function () { render(); });
    var line = UI.range(document.getElementById('thr'), document.getElementById('thrVal'), 'qg.allowed', 30, function (v) {
      threshold = v;
      meterMark.style.bottom = v + '%';
      baseline.warnIfLow(v);
    });
    UI.dragMark(meter, line, 5, 95);
    function setMarkLabel() { meterMark.setAttribute('data-label', CK.t('qg.lineShort')); }
    setMarkLabel();
    UI.seg(document.getElementById('penaltySeg'), 'qg.penalty', 'pause', function (v) { penalty = v; render(); });
    UI.seg(document.getElementById('soundSeg'), 'qg.sound', 'off', function (v) { alertSound = v; });
    UI.micControls(mic, document.getElementById('sens'), document.getElementById('sensVal'));

    /* ---------- layout ---------- */
    function horizon() { return theme === 'ocean' ? H * 0.72 : H * 0.58; }
    function unit() { return H * 0.42; }

    function resize() {
      var r = stage.getBoundingClientRect();
      if (!r.width || !r.height) return;
      var oldW = W, oldH = H;
      dpr = window.devicePixelRatio || 1;
      W = r.width;
      H = r.height;
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      if (oldW && oldH) {
        plants.forEach(function (p) { p.x = (p.x / oldW) * W; p.y = (p.y / oldH) * H; });
        critters.forEach(function (c) { c.x = (c.x / oldW) * W; c.y = (c.y / oldH) * H; });
      }
      makeHills();
    }
    window.addEventListener('resize', resize);

    // Distant scenery for the forest: a row of small pine silhouettes on the horizon.
    function makeHills() {
      var r = rng(7);
      hills = [];
      for (var x = -20; x < W + 40; x += 18 + r() * 26) hills.push({ x: x, h: 24 + r() * 46 });
    }

    /* ---------- plants ---------- */
    function spawnPlant() {
      var hz = horizon();
      var ymin = hz + (H - hz) * 0.2, ymax = H * 0.97;
      // Best of several random spots: the one furthest from existing plants.
      var best = null, bestScore = -1;
      for (var i = 0; i < 14; i++) {
        var cx = W * (0.04 + Math.random() * 0.86);
        var cy = ymin + Math.random() * (ymax - ymin);
        var score = 1e9;
        plants.forEach(function (p) {
          var dx = (p.x - cx) / W, dy = ((p.y - cy) / H) * 2.2;
          score = Math.min(score, dx * dx + dy * dy);
        });
        if (score > bestScore) { bestScore = score; best = [cx, cy]; }
      }
      var seed = seedCounter++ * 9973 + Math.floor(Math.random() * 1e6);
      var r = rng(seed);
      var kinds = THEMES[theme].kinds;
      var kind = kinds[Math.floor(r() * kinds.length)];
      var d = (best[1] - ymin) / (ymax - ymin);
      var p = {
        kind: kind,
        x: best[0],
        y: best[1],
        depth: d,
        scale: (0.58 + 0.55 * d) * (SIZE[kind] || 0.9),
        born: seedCounter, // birth order, used by "wilt the newest"
        grow: 0,
        fade: 1,
        dying: false,
        seed: r() * 100,
        bend: (r() - 0.5) * 0.3,
        h: r(),
        rot0: r() * Math.PI,
        color: kind === 'mushroom' ? (r() < 0.7 ? '#e53e3e' : '#d97706')
          : theme === 'ocean' ? (kind === 'anemone' ? ['#f472b6', '#fb923c', '#a78bfa'][Math.floor(r() * 3)] : kind === 'fan' ? '#a855f7' : CORAL[Math.floor(r() * CORAL.length)])
          : kind === 'bush' ? ['#ef4444', '#ec4899', '#f8fafc'][Math.floor(r() * 3)]
          : FLOWER[Math.floor(r() * FLOWER.length)],
        dots: []
      };
      if (kind === 'coral') p.branches = makeCoral(r);
      for (var j = 0; j < 6; j++) p.dots.push([r() * 2 - 1, r()]);
      plants.push(p);
      plants.sort(function (a, b) { return a.y - b.y; }); // far plants first
      if (plants.length % 4 === 0 && critters.length < 8) spawnCritter();
    }

    function spawnCritter() {
      var hz = horizon();
      var dir = Math.random() < 0.5 ? -1 : 1;
      var c = {
        x: dir > 0 ? -40 : W + 40,
        y: theme === 'ocean' ? H * (0.25 + Math.random() * 0.4) : theme === 'forest' ? H * (0.12 + Math.random() * 0.25) : hz - H * (0.05 + Math.random() * 0.25),
        dir: dir,
        ph: Math.random() * 6,
        seed: Math.random() * 100,
        color: theme === 'ocean' ? FISH[Math.floor(Math.random() * FISH.length)] : BUTTERFLY[Math.floor(Math.random() * BUTTERFLY.length)],
        speed: 0.6 + Math.random() * 0.6
      };
      c.baseY = c.y;
      critters.push(c);
    }

    /* ---------- drawing ---------- */
    function drawSky() {
      var hz = horizon();
      var grd = g.createLinearGradient(0, 0, 0, hz);
      if (theme === 'ocean') {
        grd = g.createLinearGradient(0, 0, 0, H);
        grd.addColorStop(0, '#5cc8f2');
        grd.addColorStop(0.55, '#0e7cb8');
        grd.addColorStop(1, '#0b4f7d');
      } else if (theme === 'forest') {
        grd.addColorStop(0, '#8fd3c4');
        grd.addColorStop(1, '#e3f4ea');
      } else {
        grd.addColorStop(0, '#8fd0ff');
        grd.addColorStop(1, '#e6f6ff');
      }
      g.fillStyle = grd;
      g.fillRect(0, 0, W, H);

      if (theme === 'ocean') {
        // Light beams from the surface
        g.save();
        g.globalAlpha = 0.12 + 0.08 * doneAmt;
        g.fillStyle = '#ffffff';
        for (var i = 0; i < 4; i++) {
          var x = W * (0.15 + i * 0.24) + Math.sin(t * 0.3 + i) * W * 0.03;
          g.beginPath();
          g.moveTo(x, 0);
          g.lineTo(x + W * 0.06, 0);
          g.lineTo(x + W * 0.16, hz);
          g.lineTo(x + W * 0.04, hz);
          g.fill();
        }
        g.restore();
        return;
      }

      // Sun with slowly turning rays
      var sx = W * 0.84, sy = H * 0.16, sr = Math.min(W, H) * 0.065;
      g.save();
      g.translate(sx, sy);
      g.rotate(t * 0.15);
      g.fillStyle = 'rgba(253, 224, 71, .55)';
      for (var k = 0; k < 12; k++) {
        g.rotate(Math.PI / 6);
        g.fillRect(-sr * 0.08, sr * 1.2, sr * 0.16, sr * 0.45);
      }
      g.restore();
      circle(g, sx, sy, sr, '#facc15');

      // Drifting clouds
      for (var c = 0; c < 3; c++) {
        var cx = (((c * 0.41 + t * 0.008 * (1 + c * 0.4)) % 1.3) - 0.15) * W;
        cloudShape(g, cx, H * (0.1 + c * 0.07), H * (0.035 + c * 0.008), 'rgba(255,255,255,.9)');
      }

      // Rainbow when the challenge is complete
      if (doneAmt > 0.01) {
        var cols = ['#ef4444', '#f97316', '#facc15', '#22c55e', '#3b82f6', '#6366f1', '#a855f7'];
        g.save();
        g.globalAlpha = 0.55 * doneAmt;
        g.lineWidth = H * 0.022;
        cols.forEach(function (col, i) {
          g.strokeStyle = col;
          g.beginPath();
          g.arc(W * 0.5, hz + H * 0.12, W * 0.42 - i * H * 0.022, Math.PI, Math.PI * 2);
          g.stroke();
        });
        g.restore();
      }
    }

    function drawGround() {
      var hz = horizon();
      if (theme === 'ocean') {
        var sand = g.createLinearGradient(0, hz, 0, H);
        sand.addColorStop(0, '#f3dfae');
        sand.addColorStop(1, '#d2ae6a');
        g.fillStyle = sand;
        g.beginPath();
        g.moveTo(0, hz + H * 0.02);
        g.quadraticCurveTo(W * 0.25, hz - H * 0.03, W * 0.5, hz + H * 0.01);
        g.quadraticCurveTo(W * 0.78, hz + H * 0.04, W, hz - H * 0.01);
        g.lineTo(W, H);
        g.lineTo(0, H);
        g.fill();
        ellipse(g, W * 0.12, hz + H * 0.05, W * 0.05, H * 0.025, 0, '#94a3b8');
        ellipse(g, W * 0.7, hz + H * 0.08, W * 0.035, H * 0.018, 0, '#a1a1aa');
        return;
      }
      if (theme === 'forest') {
        g.fillStyle = 'rgba(47, 110, 80, .35)';
        hills.forEach(function (h) {
          g.beginPath();
          g.moveTo(h.x - h.h * 0.35, hz + 4);
          g.lineTo(h.x, hz + 4 - h.h);
          g.lineTo(h.x + h.h * 0.35, hz + 4);
          g.fill();
        });
      }
      g.fillStyle = theme === 'forest' ? '#8cc27a' : '#a6dc8f';
      g.beginPath();
      g.moveTo(0, hz + H * 0.02);
      g.quadraticCurveTo(W * 0.3, hz - H * 0.07, W * 0.6, hz);
      g.quadraticCurveTo(W * 0.85, hz + H * 0.04, W, hz - H * 0.03);
      g.lineTo(W, H);
      g.lineTo(0, H);
      g.fill();
      var grd = g.createLinearGradient(0, hz, 0, H);
      grd.addColorStop(0, theme === 'forest' ? '#6aa75a' : '#7cc96b');
      grd.addColorStop(1, theme === 'forest' ? '#3f7a3a' : '#4f9a46');
      g.fillStyle = grd;
      g.beginPath();
      g.moveTo(0, hz + H * 0.05);
      g.quadraticCurveTo(W * 0.5, hz - H * 0.01, W, hz + H * 0.06);
      g.lineTo(W, H);
      g.lineTo(0, H);
      g.fill();
    }

    function drawPlant(p, U) {
      var k = p.grow * (p.dying ? p.fade : 1);
      if (k <= 0.001) return;
      g.save();
      g.translate(p.x, p.y);
      var sway = Math.sin(t * 1.2 + p.seed) * 0.02 + storm * Math.sin(t * 9 + p.seed) * 0.07;
      if (p.kind === 'starfish' || p.kind === 'mushroom') sway *= 0.2;
      if (p.dying) { sway += (1 - p.fade) * 0.6; g.globalAlpha = p.fade; }
      g.rotate(sway);
      var s = U * p.scale;
      g.scale(s, s);
      KINDS[p.kind](g, k, p, t, storm);
      g.restore();
    }

    function drawCritters(U) {
      critters.forEach(function (c) {
        var s = U * 0.07;
        g.save();
        g.translate(c.x, c.y);
        if (theme === 'ocean') {
          g.scale(c.dir, 1);
          ellipse(g, 0, 0, s, s * 0.55, 0, c.color);
          g.fillStyle = c.color;
          g.beginPath();
          g.moveTo(-s * 0.85, 0);
          g.lineTo(-s * 1.5, -s * 0.5 + Math.sin(t * 8 + c.seed) * s * 0.1);
          g.lineTo(-s * 1.5, s * 0.5 + Math.sin(t * 8 + c.seed) * s * 0.1);
          g.fill();
          circle(g, s * 0.5, -s * 0.12, s * 0.16, '#fff');
          circle(g, s * 0.55, -s * 0.12, s * 0.08, '#1c2230');
        } else if (theme === 'forest') {
          // Bird: a flapping "V"
          var flap = Math.sin(t * 9 + c.seed);
          g.strokeStyle = '#334155';
          g.lineWidth = Math.max(2, s * 0.14);
          g.lineCap = 'round';
          g.beginPath();
          g.moveTo(-s, -flap * s * 0.5);
          g.quadraticCurveTo(-s * 0.4, -s * 0.35, 0, 0);
          g.quadraticCurveTo(s * 0.4, -s * 0.35, s, -flap * s * 0.5);
          g.stroke();
        } else {
          // Butterfly
          var f = 0.25 + Math.abs(Math.sin(t * 12 + c.seed)) * 0.75;
          g.rotate(Math.sin(c.ph) * 0.3);
          ellipse(g, -s * 0.45 * f, -s * 0.2, s * 0.5 * f, s * 0.38, -0.4, c.color);
          ellipse(g, s * 0.45 * f, -s * 0.2, s * 0.5 * f, s * 0.38, 0.4, c.color);
          ellipse(g, -s * 0.35 * f, s * 0.25, s * 0.32 * f, s * 0.24, 0.4, hexA(c.color, 0.8));
          ellipse(g, s * 0.35 * f, s * 0.25, s * 0.32 * f, s * 0.24, -0.4, hexA(c.color, 0.8));
          ellipse(g, 0, 0, s * 0.08, s * 0.4, 0, '#3f3f46');
        }
        g.restore();
      });
    }

    function drawWeather() {
      if (storm < 0.01) return;
      if (theme === 'ocean') {
        g.fillStyle = 'rgba(15, 23, 42, ' + 0.38 * storm + ')';
        g.fillRect(0, 0, W, H);
        return;
      }
      g.fillStyle = 'rgba(30, 41, 59, ' + 0.25 * storm + ')';
      g.fillRect(0, 0, W, H);
      // Storm cloud slides over the sun
      var cx = W * 0.82 + (1 - storm) * W * 0.4;
      g.save();
      g.globalAlpha = storm;
      cloudShape(g, cx, H * 0.15, H * 0.075, '#64748b');
      cloudShape(g, cx - W * 0.16, H * 0.2, H * 0.06, '#475569');
      g.restore();
      // Rain
      g.strokeStyle = 'rgba(191, 219, 254, ' + 0.6 * storm + ')';
      g.lineWidth = 2;
      g.beginPath();
      for (var i = 0; i < 70; i++) {
        var x = (i * 97.3 + t * 60) % W;
        var y = (i * 53.7 + t * H * 1.3) % H;
        g.moveTo(x, y);
        g.lineTo(x - 5, y + 16);
      }
      g.stroke();
    }

    function drawBubbles() {
      g.strokeStyle = 'rgba(255,255,255,.65)';
      g.lineWidth = 1.5;
      bubbles.forEach(function (b) {
        g.beginPath();
        g.arc(b.x + Math.sin(t * 3 + b.seed) * 3, b.y, b.r, 0, Math.PI * 2);
        g.stroke();
      });
    }

    function draw() {
      if (!W) return;
      var U = unit();
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawSky();
      drawGround();
      for (var i = 0; i < plants.length; i++) drawPlant(plants[i], U);
      if (theme === 'ocean') drawBubbles();
      drawCritters(U);
      drawWeather();
    }

    /* ---------- simulation ---------- */
    function interval() { return goal / total; }
    function growDur() { return CK.clamp((interval() / 1000) * 0.9, 1.2, 8); }

    function update(dt, level) {
      // Loud detection with a little hysteresis, so a single cough doesn't count.
      if (level > threshold) { loudFor += dt; quietFor = 0; }
      else { quietFor += dt; loudFor = 0; }

      if (state === 'running') {
        if (!isLoud && loudFor > 0.4) { isLoud = true; onNoise(); }
        else if (isLoud && quietFor > 0.8) isLoud = false;
        if (!isLoud) {
          quiet += dt * 1000;
          while (spawned < total && quiet >= spawned * interval()) { spawned++; spawnPlant(); }
          if (quiet >= goal) complete();
        }
      } else if (isLoud) isLoud = false;

      var growing = state === 'done' || (state === 'running' && !isLoud);
      plants.forEach(function (p) {
        if (growing && p.grow < 1 && !p.dying) p.grow = Math.min(1, p.grow + dt / growDur());
        if (p.dying) p.fade -= dt * 1.2;
      });
      plants = plants.filter(function (p) { return !p.dying || p.fade > 0; });

      var targetStorm = state === 'running' && isLoud ? 1 : 0;
      storm += (targetStorm - storm) * Math.min(1, dt * 3);
      doneAmt += ((state === 'done' ? 1 : 0) - doneAmt) * Math.min(1, dt * 1.5);

      var calm = 1 - storm * 0.7;
      critters.forEach(function (c) {
        if (theme === 'garden') {
          c.ph += (Math.random() - 0.5) * dt * 4;
          c.x += (Math.cos(c.ph) * 0.5 + c.dir * 0.6) * W * 0.05 * c.speed * dt * calm;
          c.y = c.baseY + Math.sin(t * 1.3 + c.seed) * H * 0.05;
        } else {
          c.x += c.dir * W * 0.06 * c.speed * dt * calm;
          c.y = c.baseY + Math.sin(t * 1.5 + c.seed) * H * 0.015;
        }
        if (c.x > W + 60) { c.dir = -1; } else if (c.x < -60) { c.dir = 1; }
      });

      if (theme === 'ocean') {
        if (state === 'running' && !isLoud && Math.random() < dt * 4) {
          var weeds = plants.filter(function (p) { return p.kind === 'seaweed' && p.grow > 0.5; });
          if (weeds.length) {
            var w = weeds[Math.floor(Math.random() * weeds.length)];
            bubbles.push({ x: w.x, y: w.y - unit() * w.scale * 0.5, r: 2 + Math.random() * 4, seed: Math.random() * 10 });
          }
        }
        bubbles.forEach(function (b) { b.y -= H * 0.12 * dt; });
        bubbles = bubbles.filter(function (b) { return b.y > -10; });
      }
    }

    function onNoise() {
      if (penalty === 'wilt') {
        // The newest plant wilts, and its quiet time has to be earned again.
        var newest = null;
        plants.forEach(function (p) { if (!p.dying && (!newest || p.born > newest.born)) newest = p; });
        if (newest) {
          newest.dying = true;
          spawned = Math.max(0, spawned - 1);
          // Plant #n appears at n × interval, so step back one more interval:
          // the class must stay quiet that long again to regrow it.
          quiet = Math.max(0, Math.min(quiet, (spawned - 1) * interval()));
        }
      }
      var now = performance.now();
      if (alertSound !== 'off' && now - lastSound > 4000) {
        lastSound = now;
        if (alertSound === 'shh') CK.sound.shh();
        else CK.sound.beep();
      }
    }

    function complete() {
      state = 'done';
      quiet = goal;
      CK.track('tool_complete', { tool: 'quiet-garden', min: Math.round(goal / 60000), theme: theme });
      // Pro members: record today's plant in the semester garden (see assets/js/semester.js).
      CKSemester.recordQuiet(function (r) { if (r === 'planted') CK.toast(CK.t('sg.recorded')); });
      while (spawned < total) { spawned++; spawnPlant(); }
      CK.sound.chime();
      CK.confetti(4500);
      render();
    }

    /* ---------- state + HUD ---------- */
    function start() {
      if (!mic.running) return CK.toast(CK.t('mic.startFirst'));
      if (!baseline.ready()) return CK.toast(CK.t('quiet.waitMeasure'));
      CK.sound.unlock();
      if (state === 'done') reset();
      state = 'running';
      CK.trackOnce('tool_start', { tool: 'quiet-garden', theme: theme });
      CK.keepAwake(true);
      render();
    }
    function pause() { state = 'paused'; render(); }
    function reset() {
      state = 'idle';
      quiet = 0;
      spawned = 0;
      plants = [];
      critters = [];
      bubbles = [];
      isLoud = false;
      render();
    }
    function toggle() { state === 'running' ? pause() : start(); }

    function render() {
      var alive = plants.filter(function (p) { return !p.dying; }).length;
      countEl.textContent = alive;
      countLabel.textContent = CK.t('qg.unit');
      timeEl.textContent = UI.fmtTime(goal - quiet);
      barEl.style.width = CK.clamp(quiet / goal, 0, 1) * 100 + '%';
      volEl.textContent = mic.running ? CK.t('noise.volume', { v: Math.round(mic.rel) }) : '';
      var key, cls = '';
      if (state === 'done') { key = 'qg.status.done'; cls = 'done'; }
      else if (state === 'running' && isLoud) { key = 'qg.status.loud.' + penalty; cls = 'bad'; }
      else if (state === 'running') { key = 'qc.status.quiet'; cls = 'good'; }
      else if (mic.measuring) key = 'quiet.status.measuring';
      else if (state === 'paused') key = 'qc.status.paused';
      else key = mic.running ? 'qc.status.ready' : 'qc.status.needMic';
      statusEl.textContent = CK.t(key, { n: alive });
      statusEl.className = 'qg-status ' + cls;
      startBtn.textContent = CK.t(state === 'running' ? 'timer.pause' : state === 'paused' ? 'timer.resume' : state === 'done' ? 'timer.again' : 'qc.start');
    }

    var last = performance.now(), hudTick = 0, wasLoud = false;
    function frame(now) {
      var dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      t += dt;
      // Judge "too loud" relative to the room's background noise, not the raw mic level.
      var level = mic.running ? mic.rel : 0;
      update(dt, level);
      draw();
      meterFill.style.height = level + '%';
      hudTick += dt;
      if (hudTick > 0.2 || wasLoud !== isLoud) { hudTick = 0; wasLoud = isLoud; render(); }
      requestAnimationFrame(frame);
    }

    startBtn.addEventListener('click', toggle);
    document.getElementById('resetBtn').addEventListener('click', reset);
    CK.onKey('Space', toggle);
    CK.onKey('r', reset);
    document.addEventListener('ck:lang', function () { labelPresets(); densityHint(); setMarkLabel(); render(); });

    // Test mode only (?fakemic=1): fast-forward the simulation from the console.
    if (/[?&]fakemic=1/.test(location.search)) {
      window.qgDebug = {
        skip: function (sec, level) {
          for (var i = 0; i < sec * 30; i++) { t += 1 / 30; update(1 / 30, level || 0); }
          draw();
          render();
        }
      };
    }

    labelPresets();
    densityHint();
    resize();
    render();
    requestAnimationFrame(frame);
    // Measure the room right after the mic starts (short delay so the reading has settled).
    mic.gate(stage, function () { render(); setTimeout(baseline.measure, 300); });
  });
})();
