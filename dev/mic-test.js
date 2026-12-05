// Mic logic test (not part of the website). Run from the project folder: node dev/mic-test.js
// Drives assets/js/mic.js with fake time and a controlled sound level.
const fs = require('fs'), vm = require('vm');
let now = 0, rafQ = [];
const ctx = {
  window: {}, location: { search: '' }, performance: { now: () => now },
  requestAnimationFrame: cb => { rafQ.push(cb); return rafQ.length; }, cancelAnimationFrame() {},
  setTimeout: (fn, ms) => setTimeout(() => { now += ms || 0; fn(); }, 0), // timers advance fake time
  Promise, Math, Float32Array,
  CK: { store: { get: (k, d) => d, set() {} }, clamp: (v, a, b) => Math.max(a, Math.min(b, v)) }
};
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync('assets/js/mic.js', 'utf8'), ctx);
const mic = new ctx.window.Mic({ sensKey: 'quiet.sensitivity' });
let db = -40;
mic._measureDb = () => db;
mic.running = true;
mic._loop();
function run(sec) { for (let i = 0; i < sec * 60; i++) { now += 1000 / 60; const q = rafQ; rafQ = []; q.forEach(cb => cb(now)); } }
const fmt = x => x == null ? 'null' : x.toFixed(1);
(async () => {
  run(0.5);
  // 1) Someone is talking (-40 dBFS) while the room is being measured
  const p = mic.measureBase(2000);

  await p;
  console.log('baseline measured while talking:', fmt(mic.baseDb), 'dBFS');
  // 2) Room becomes truly quiet (-60) for 8 s
  db = -60; run(8);
  console.log('after 8 s of real quiet, baseline:', fmt(mic.baseDb), 'rel =', fmt(mic.rel));
  // 3) Normal talking, 12 dB above the quiet room
  db = -48; run(1);
  console.log('talking +12 dB:', 'rel =', fmt(mic.rel), '(allowed line default 30)');
  // 4) Loud fan case: quiet room at -32, baseline measured correctly
  db = -32; mic.baseDb = null; run(1); await mic.measureBase(200); run(2);
  console.log('loud-fan room, quiet: rel =', fmt(mic.rel));
  db = -20; run(1);
  console.log('loud-fan room, talking +12 dB: rel =', fmt(mic.rel));
})();
