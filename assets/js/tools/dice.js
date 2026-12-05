/* Classroom dice: 1–6 dice, d6 with pips or d8/d10/d12/d20 shapes. */
(function () {
  'use strict';

  var PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
  var CANDY = ['#ef4444', '#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899'];
  var SHAPES = {
    8: '<polygon points="50,3 97,50 50,97 3,50" class="face"/><polyline points="3,50 97,50" class="edge"/><polyline points="50,3 28,50 50,97 72,50 50,3" class="edge"/>',
    10: '<polygon points="50,3 95,40 50,97 5,40" class="face"/><polyline points="5,40 50,58 95,40" class="edge"/><polyline points="50,58 50,97" class="edge"/>',
    12: '<polygon points="50,3 96,36 78,92 22,92 4,36" class="face"/><polygon points="50,22 73,40 64,70 36,70 27,40" class="edge"/>',
    20: '<polygon points="50,2 93,26 93,74 50,98 7,74 7,26" class="face"/><polygon points="50,20 80,70 20,70" class="edge"/><polyline points="50,2 50,20 M93,26 80,70 M7,26 20,70 M50,98 20,70 M50,98 80,70 M7,74 20,70 M93,74 80,70 M7,26 50,20 93,26" class="edge"/>'
  };

  document.addEventListener('DOMContentLoaded', function () {
    var stage = document.getElementById('stage');
    var row = document.getElementById('dice');
    var totalEl = document.getElementById('total');
    var historyEl = document.getElementById('history');
    var count = 1, sides = 6, palette = 'classic', rolling = false;
    var values = [];
    var history = [];

    function dieColor(i) {
      if (palette === 'candy') return { body: CANDY[i % CANDY.length], ink: '#fff' };
      if (palette === 'mono') return { body: '#1c2230', ink: '#fff' };
      return { body: '#ffffff', ink: '#1c2230' };
    }

    function build() {
      row.innerHTML = '';
      row.style.setProperty('--dsize', count <= 2 ? 'min(34vmin, 260px)' : count <= 3 ? 'min(26vmin, 220px)' : 'min(19vmin, 170px)');
      for (var i = 0; i < count; i++) {
        if (values[i] == null || values[i] > sides) values[i] = 1 + Math.floor(Math.random() * sides);
        var c = dieColor(i);
        var d = CK.el('button', { type: 'button', class: 'die d' + (sides === 6 ? '6' : 'n'), style: '--body:' + c.body + ';--pip:' + c.ink, 'data-i18n-attr': 'aria-label:dice.roll' });
        d.addEventListener('click', roll);
        row.appendChild(d);
      }
      values.length = count;
      CK.applyI18n(row);
      paint();
    }

    function paint() {
      Array.prototype.forEach.call(row.children, function (d, i) {
        var v = values[i];
        if (sides === 6) {
          d.innerHTML = '';
          for (var k = 0; k < 9; k++) {
            var on = PIPS[v].indexOf(k) !== -1;
            d.appendChild(CK.el('span', { class: on ? 'pip' + (v === 1 && palette === 'classic' ? ' red' : '') : '' }));
          }
        } else {
          d.innerHTML = '<svg viewBox="0 0 100 100" aria-hidden="true">' + SHAPES[sides] +
            '<text x="50" y="' + (sides === 10 ? 46 : sides === 20 ? 57 : 54) + '" class="num">' + v + '</text></svg>';
        }
      });
      var sum = values.reduce(function (a, b) { return a + b; }, 0);
      totalEl.innerHTML = '';
      if (count > 1) {
        totalEl.appendChild(document.createTextNode(CK.t('dice.total') + ' '));
        totalEl.appendChild(CK.el('b', { text: String(sum) }));
      }
    }

    function roll() {
      if (rolling) return;
      rolling = true;
      CK.sound.unlock();
      CK.trackOnce('tool_start', { tool: 'dice' });
      Array.prototype.forEach.call(row.children, function (d) {
        d.classList.remove('rolling');
        void d.offsetWidth;
        d.classList.add('rolling');
      });
      var t0 = performance.now();
      (function spin() {
        for (var i = 0; i < count; i++) values[i] = 1 + Math.floor(Math.random() * sides);
        paint();
        CK.sound.tick();
        if (performance.now() - t0 < 600) setTimeout(spin, 70);
        else {
          rolling = false;
          var sum = values.reduce(function (a, b) { return a + b; }, 0);
          history.unshift(count > 1 ? values.join('+') + '=' + sum : String(sum));
          renderHistory();
          CK.sound.pop();
        }
      })();
    }

    function renderHistory() {
      historyEl.innerHTML = '';
      history.slice(0, 15).forEach(function (h) { historyEl.appendChild(CK.el('span', { class: 'chip', text: h })); });
    }

    UI.stageBg(document.getElementById('bgPicker'), stage, 'dice');
    UI.range(document.getElementById('count'), document.getElementById('countVal'), 'dice.count', 1, function (v) { count = v; build(); });
    UI.seg(document.getElementById('typeSeg'), 'dice.sides', '6', function (v) { sides = +v; values = []; build(); });
    UI.seg(document.getElementById('colorSeg'), 'dice.palette', 'classic', function (v) { palette = v; build(); });
    document.getElementById('rollBtn').addEventListener('click', roll);
    CK.onKey('Space', roll);
    document.addEventListener('ck:lang', paint);
  });
})();
