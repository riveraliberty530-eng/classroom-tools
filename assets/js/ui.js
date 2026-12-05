/* Small helpers for wiring panel controls to saved settings. */
(function () {
  'use strict';

  var UI = (window.UI = {});

  /** Segmented control: buttons with data-v. Saves under `key`, calls onChange(value). */
  UI.seg = function (el, key, fallback, onChange) {
    var value = CK.store.get(key, fallback);
    function sync() {
      el.querySelectorAll('button').forEach(function (b) {
        b.classList.toggle('on', b.getAttribute('data-v') === String(value));
        b.setAttribute('aria-pressed', b.getAttribute('data-v') === String(value));
      });
    }
    el.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-v]');
      if (!b) return;
      value = b.getAttribute('data-v');
      CK.store.set(key, value);
      sync();
      if (onChange) onChange(value);
    });
    sync();
    if (onChange) onChange(value);
    return {
      get: function () { return value; },
      set: function (v) { value = v; CK.store.set(key, v); sync(); }
    };
  };

  /** Range slider with a value label. format(v) returns the label text. */
  UI.range = function (input, label, key, fallback, onChange, format) {
    var value = key ? CK.store.get(key, fallback) : fallback;
    input.value = value;
    function show() {
      if (label) label.textContent = format ? format(+input.value) : input.value;
    }
    input.addEventListener('input', function () {
      if (key) CK.store.set(key, +input.value);
      show();
      if (onChange) onChange(+input.value);
    });
    document.addEventListener('ck:lang', show);
    show();
    if (onChange) onChange(+input.value);
    return {
      set: function (v) { input.value = v; if (key) CK.store.set(key, +v); show(); if (onChange) onChange(+v); }
    };
  };

  /** Checkbox bound to storage. */
  UI.check = function (input, key, fallback, onChange) {
    input.checked = CK.store.get(key, fallback);
    input.addEventListener('change', function () {
      CK.store.set(key, input.checked);
      if (onChange) onChange(input.checked);
    });
    if (onChange) onChange(input.checked);
  };

  /** Sensitivity slider + calibrate button shared by mic tools. */
  UI.micControls = function (mic, sens, sensVal, calib) {
    var r = UI.range(sens, sensVal, null, mic.sensitivity, function (v) { mic.setSensitivity(v); });
    if (calib) {
      calib.addEventListener('click', function () {
        if (!mic.running) return CK.toast(CK.t('mic.startFirst'));
        calib.disabled = true;
        calib.textContent = CK.t('mic.calibrating');
        mic.calibrate().then(function (s) {
          r.set(s);
          calib.disabled = false;
          calib.textContent = CK.t('mic.calibrate');
          CK.toast(CK.t('mic.calibrated', { s: s }));
        });
      });
    }
  };

  /** Stage background picker (swatches). Each tool remembers its own choice. */
  UI.BGS = ['plain', 'chalk', 'night', 'sunset', 'grid'];
  UI.stageBg = function (container, stage, tool) {
    if (!container) return;
    var key = 'bg.' + tool;
    var current = CK.store.get(key, 'plain');
    container.appendChild(CK.el('div', { class: 'field-label', 'data-i18n': 'bg.title' }));
    var row = CK.el('div', { class: 'swatches', role: 'group' });
    UI.BGS.forEach(function (b) {
      var btn = CK.el('button', { type: 'button', class: 'swatch sw-' + b, 'data-v': b, 'data-i18n-attr': 'title:bg.' + b + ';aria-label:bg.' + b });
      row.appendChild(btn);
    });
    container.appendChild(row);
    function apply(v) {
      current = v;
      UI.BGS.forEach(function (b) { stage.classList.remove('bg-' + b); });
      stage.classList.add('bg-' + v);
      row.querySelectorAll('.swatch').forEach(function (s) { s.classList.toggle('on', s.getAttribute('data-v') === v); });
      document.dispatchEvent(new CustomEvent('ck:stagebg', { detail: v }));
    }
    row.addEventListener('click', function (e) {
      var b = e.target.closest('.swatch');
      if (!b) return;
      CK.store.set(key, b.getAttribute('data-v'));
      apply(b.getAttribute('data-v'));
    });
    CK.applyI18n(container);
    apply(current);
  };

  /** Let the user drag anywhere on a vertical meter to move its line (handy on touch boards).
      `ctl` is the object returned by UI.range for the matching slider. */
  UI.dragMark = function (meter, ctl, lo, hi) {
    function setFromPointer(e) {
      var r = meter.getBoundingClientRect();
      ctl.set(Math.round(CK.clamp((1 - (e.clientY - r.top) / r.height) * 100, lo, hi)));
    }
    meter.addEventListener('pointerdown', function (e) {
      meter.setPointerCapture(e.pointerId);
      meter.classList.add('dragging');
      setFromPointer(e);
    });
    meter.addEventListener('pointermove', function (e) {
      if (meter.hasPointerCapture(e.pointerId)) setFromPointer(e);
    });
    meter.addEventListener('pointerup', function () { meter.classList.remove('dragging'); });
    meter.addEventListener('pointercancel', function () { meter.classList.remove('dragging'); });
  };

  /** Sample the mic level for `ms` and resolve with a "background noise" level
      (80th percentile, so a cough during the measurement doesn't count as quiet). */
  UI.measureAmbient = function (mic, ms) {
    return new Promise(function (resolve) {
      var samples = [];
      var started = performance.now();
      (function grab() {
        samples.push(mic.level);
        if (performance.now() - started < (ms || 2000)) return setTimeout(grab, 50);
        samples.sort(function (a, b) { return a - b; });
        resolve(samples[Math.floor(samples.length * 0.8)]);
      })();
    });
  };

  /** Shared setup for the quiet tools (Quiet Challenge, Quiet Garden), which use the
      relative scale `mic.rel` (0 = the room's measured background noise).
      - measure(): measure the background now (also wired to `btn`)
      - warnIfLow(v): gentle warning when the allowed level is set very strict */
  UI.quietBaseline = function (mic, btn, onChange) {
    function measure() {
      if (!mic.running) return CK.toast(CK.t('mic.startFirst'));
      if (btn) btn.disabled = true;
      CK.toast(CK.t('quiet.measuring'));
      var done = mic.measureBase(2000); // sets mic.measuring right away
      if (onChange) onChange();
      done.then(function () {
        if (btn) btn.disabled = false;
        CK.toast(CK.t('quiet.measured'));
        if (onChange) onChange();
      });
    }
    if (btn) btn.addEventListener('click', measure);
    var warned = 0;
    return {
      measure: measure,
      ready: function () { return mic.running && mic.baseDb != null && !mic.measuring; },
      warnIfLow: function (v) {
        if (v >= 12 || performance.now() - warned < 8000) return;
        warned = performance.now();
        CK.toast(CK.t('quiet.lowWarn'));
      }
    };
  };

  /** Read a CSS variable as resolved on a given element (stage themes override tokens). */
  UI.varOn = function (el, name) {
    return getComputedStyle(el).getPropertyValue(name).trim();
  };

  UI.fmtTime = function (ms) {
    var total = Math.max(0, Math.ceil(ms / 1000));
    var h = Math.floor(total / 3600);
    var m = Math.floor((total % 3600) / 60);
    var s = total % 60;
    var mm = (h ? String(m).padStart(2, '0') : String(m)) + ':' + String(s).padStart(2, '0');
    return h ? h + ':' + mm : mm;
  };
})();
