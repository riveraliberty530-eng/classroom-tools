/* Shared microphone level meter.
   Audio is analysed in memory only: nothing is recorded, stored or sent anywhere. */
(function () {
  'use strict';

  var FLOOR_DB = -65; // dBFS mapped to level 0 at sensitivity 5
  var RANGE_DB = 55; // dB span mapped to 0..100

  /** opts.sensKey: where to save sensitivity, so tools with a different scale
      (the quiet tools) don't share a setting tuned for another tool. */
  function Mic(opts) {
    this.sensKey = (opts && opts.sensKey) || 'mic.sensitivity';
    this.level = 0; // smoothed 0..100, after sensitivity (absolute scale)
    this.rawDb = -100; // unsmoothed dBFS
    // Relative scale for the quiet tools: 0 = the room's measured background noise,
    // so a noisy mic or a loud PC fan doesn't count as "too loud".
    this.smoothDb = -100;
    this.baseDb = null; // measured background noise (dBFS); null until measured
    this.rel = 0; // 0..100, how far above the background the room is
    this.measuring = false;
    this.sensitivity = CK.store.get(this.sensKey, 5); // 1..10
    this.running = false;
    this.listeners = [];
    this._fake = /[?&]fakemic=1/.test(location.search);
  }

  Mic.prototype.gainDb = function () {
    return (this.sensitivity - 5) * 5;
  };

  Mic.prototype.setSensitivity = function (s) {
    this.sensitivity = CK.clamp(+s, 1, 10);
    CK.store.set(this.sensKey, this.sensitivity);
  };

  Mic.prototype.onFrame = function (fn) {
    this.listeners.push(fn);
  };

  Mic.prototype.start = function () {
    var self = this;
    if (this.running) return Promise.resolve();
    if (this._fake) {
      this.running = true;
      this._t0 = performance.now();
      this._loop();
      return Promise.resolve();
    }
    if (!window.isSecureContext) return Promise.reject({ code: 'insecure' });
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return Promise.reject({ code: 'unsupported' });
    return navigator.mediaDevices
      .getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } })
      .then(function (stream) {
        var AC = window.AudioContext || window.webkitAudioContext;
        self.stream = stream;
        self.ctx = new AC();
        var src = self.ctx.createMediaStreamSource(stream);
        self.analyser = self.ctx.createAnalyser();
        self.analyser.fftSize = 2048;
        src.connect(self.analyser);
        self.buf = new Float32Array(self.analyser.fftSize);
        self.running = true;
        self._loop();
      })
      .catch(function (err) {
        var name = err && err.name;
        if (name === 'NotAllowedError' || name === 'SecurityError') throw { code: 'denied' };
        if (name === 'NotFoundError' || name === 'OverconstrainedError') throw { code: 'nomic' };
        if (name === 'NotReadableError') throw { code: 'busy' };
        throw { code: 'error' };
      });
  };

  Mic.prototype.stop = function () {
    this.running = false;
    cancelAnimationFrame(this._raf);
    if (this.stream) this.stream.getTracks().forEach(function (t) { t.stop(); });
    if (this.ctx) this.ctx.close();
    this.stream = this.ctx = this.analyser = null;
    this.level = 0;
  };

  Mic.prototype._measureDb = function () {
    if (this._fake) {
      // Demo signal for testing without a microphone: calm with periodic noisy bursts.
      var t = (performance.now() - this._t0) / 1000;
      // &fakebase=-32 simulates a noisy mic / loud PC fan (default: a quiet room at -58 dBFS).
      var m = /[?&]fakebase=(-?\d+)/.exec(location.search);
      var base = m ? +m[1] : -58;
      var burst = Math.max(0, Math.sin(t * 0.45)) ** 6;
      return base + burst * 30 + Math.random() * 4;
    }
    this.analyser.getFloatTimeDomainData(this.buf);
    var sum = 0;
    for (var i = 0; i < this.buf.length; i++) sum += this.buf[i] * this.buf[i];
    var rms = Math.sqrt(sum / this.buf.length);
    return 20 * Math.log10(rms + 1e-9);
  };

  Mic.prototype._loop = function () {
    var self = this;
    var last = performance.now();
    function frame(now) {
      if (!self.running) return;
      var dt = CK.clamp((now - last) / 1000, 0, 0.1);
      last = now;
      var db = self._measureDb();
      self.rawDb = db;
      var target = CK.clamp(((db + self.gainDb() - FLOOR_DB) / RANGE_DB) * 100, 0, 100);
      // Fast attack, slow release: spikes register at once, calm returns gently.
      var k = target > self.level ? 1 - Math.pow(0.002, dt) : 1 - Math.pow(0.25, dt);
      self.level += (target - self.level) * k;
      var kd = db > self.smoothDb ? 1 - Math.pow(0.002, dt) : 1 - Math.pow(0.25, dt);
      self.smoothDb = self.smoothDb < -99 ? db : self.smoothDb + (db - self.smoothDb) * kd;
      // Self-correct a baseline measured while someone was talking: if the room stays clearly
      // quieter than the baseline for 3 s, ease the baseline down. It never moves up, so the
      // challenge can't quietly get easier over time.
      if (self.baseDb != null && !self.measuring && self.smoothDb < self.baseDb - 3) {
        self._belowBase = (self._belowBase || 0) + dt;
        if (self._belowBase > 3) self.baseDb += (self.smoothDb + 2 - self.baseDb) * Math.min(1, dt * 0.5);
      } else {
        self._belowBase = 0;
      }
      self.rel = self.baseDb == null ? 0 : CK.clamp(((self.smoothDb - self.baseDb) / self.relRangeDb()) * 100, 0, 100);
      for (var i = 0; i < self.listeners.length; i++) self.listeners[i](self.level, dt);
      self._raf = requestAnimationFrame(frame);
    }
    this._raf = requestAnimationFrame(frame);
  };

  /** dB above the background that fills the relative scale. Higher sensitivity = smaller span,
      so quieter sounds move the meter more. Sensitivity 1 → 42 dB, 5 → 30 dB, 10 → 15 dB.
      (At 5, the default allowed level of 35 ≈ 10 dB above the quiet room: normal talking.) */
  Mic.prototype.relRangeDb = function () {
    return 30 - (this.sensitivity - 5) * 3;
  };

  /** Measure the room's background noise for ~2 s and use it as the 0 point of `rel`.
      Uses the median, so one cough during the measurement doesn't spoil it. */
  Mic.prototype.measureBase = function (ms) {
    var self = this;
    self.measuring = true;
    return new Promise(function (resolve) {
      var samples = [];
      var started = performance.now();
      (function grab() {
        // Read the mic directly (not the per-frame value), so this works even if the
        // tab isn't drawing frames right now (e.g. hidden or in the background).
        if (self.running) samples.push(self._measureDb());
        if (performance.now() - started < (ms || 2000) || samples.length < 5) return setTimeout(grab, 50);
        samples.sort(function (a, b) { return a - b; });
        // +2 dB headroom so normal flicker of a steady fan stays at ~0.
        self.baseDb = samples[Math.floor(samples.length / 2)] + 2;
        self.measuring = false;
        resolve(self.baseDb);
      })();
    });
  };

  /** Listen for ~3 s and pick a sensitivity so the current room noise sits low on the scale. */
  Mic.prototype.calibrate = function (ms) {
    var self = this;
    ms = ms || 3000;
    return new Promise(function (resolve) {
      var samples = [];
      var started = performance.now();
      function grab() {
        samples.push(self.rawDb);
        if (performance.now() - started < ms) setTimeout(grab, 50);
        else {
          samples.sort(function (a, b) { return a - b; });
          var median = samples[Math.floor(samples.length / 2)];
          // Want: (median + gain - FLOOR) / RANGE = 0.15
          var gain = 0.15 * RANGE_DB + FLOOR_DB - median;
          var s = Math.round((5 + gain / 5) * 2) / 2;
          self.setSensitivity(CK.clamp(s, 1, 10));
          resolve(self.sensitivity);
        }
      }
      grab();
    });
  };

  /** Full-stage overlay asking for the mic (browsers need a click before audio starts). */
  Mic.prototype.gate = function (container, onReady) {
    var self = this;
    var box = CK.el('div', { class: 'mic-gate' }, [
      CK.el('div', { class: 'mic-gate-card' }, [
        CK.el('div', { class: 'mic-gate-icon', text: '🎤' }),
        CK.el('h2', { 'data-i18n': 'mic.title' }),
        CK.el('p', { class: 'muted', 'data-i18n': 'mic.privacy' }),
        CK.el('button', { type: 'button', class: 'btn btn-primary btn-lg', 'data-i18n': 'mic.start' }),
        CK.el('p', { class: 'mic-gate-err', role: 'alert' })
      ])
    ]);
    container.appendChild(box);
    CK.applyI18n(box);
    var btn = box.querySelector('button');
    var err = box.querySelector('.mic-gate-err');
    btn.addEventListener('click', function () {
      CK.sound.unlock();
      btn.disabled = true;
      err.textContent = '';
      self
        .start()
        .then(function () {
          box.remove();
          CK.keepAwake(true);
          CK.track('mic_ok', { tool: document.body.getAttribute('data-page') });
          if (onReady) onReady();
        })
        .catch(function (e) {
          btn.disabled = false;
          err.textContent = CK.t('mic.err.' + ((e && e.code) || 'error'));
          CK.track('mic_error', { tool: document.body.getAttribute('data-page'), code: (e && e.code) || 'error' });
        });
    });
  };

  window.Mic = Mic;
})();
