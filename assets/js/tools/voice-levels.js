/* Voice level chart: show which voice level is expected right now (0–4). */
(function () {
  'use strict';

  var LEVELS = [
    { c: '#3b82f6', icon: '🤐' },
    { c: '#14b8a6', icon: '🤫' },
    { c: '#10b981', icon: '💬' },
    { c: '#f59e0b', icon: '🙋' },
    { c: '#ef4444', icon: '📣' }
  ];

  document.addEventListener('DOMContentLoaded', function () {
    var stage = document.getElementById('stage');
    var display = document.getElementById('display');
    var editor = document.getElementById('editor');
    var current = CK.store.get('vl.current', 0);
    var style = 'cards';
    // Custom text is saved per language so switching language doesn't mix them.
    function custom() { return CK.store.get('vl.custom.' + CK.lang, {}); }
    function text(i, field) {
      var c = custom()[i + '.' + field];
      return c ? c : CK.t('vl.' + i + '.' + field);
    }

    function render() {
      display.innerHTML = '';
      display.setAttribute('data-style', style);
      if (style === 'stairs') {
        var stairs = CK.el('div', { class: 'stairs' });
        LEVELS.forEach(function (L, i) {
          var b = CK.el('button', { type: 'button', class: 'stair' + (i === current ? ' on' : ''), style: '--c:' + L.c + ';--h:' + (28 + i * 18) + '%' }, [
            CK.el('span', { class: 'stair-label' }, [
              CK.el('span', { class: 'ico', text: L.icon }),
              CK.el('b', { text: text(i, 'title') }),
              CK.el('small', { text: i === current ? text(i, 'desc') : '' })
            ]),
            CK.el('span', { class: 'stair-bar' }, [CK.el('span', { class: 'num', text: String(i) })])
          ]);
          b.addEventListener('click', function () { set(i); });
          stairs.appendChild(b);
        });
        display.appendChild(stairs);
        return;
      }
      var L = LEVELS[current];
      var wrap = CK.el('div', { class: 'levels' }, [
        CK.el('div', { class: 'level-big', style: '--c:' + L.c }, [
          CK.el('div', { class: 'ico', text: L.icon }),
          CK.el('div', { class: 'num', text: String(current) }),
          CK.el('div', { class: 'ttl', text: text(current, 'title') }),
          CK.el('div', { class: 'desc', text: text(current, 'desc') })
        ]),
        CK.el('div', { class: 'level-list' }, LEVELS.map(function (Li, i) {
          var b = CK.el('button', { type: 'button', class: 'level-item' + (i === current ? ' on' : ''), style: '--c:' + Li.c }, [
            CK.el('span', { class: 'n', text: String(i) }),
            CK.el('span', {}, [CK.el('b', { text: Li.icon + ' ' + text(i, 'title') }), CK.el('small', { text: text(i, 'desc') })])
          ]);
          b.addEventListener('click', function () { set(i); });
          return b;
        }))
      ]);
      display.appendChild(wrap);
    }

    function set(i) {
      current = i;
      CK.trackOnce('tool_start', { tool: 'voice-levels' });
      CK.store.set('vl.current', i);
      render();
    }

    function buildEditor() {
      editor.innerHTML = '';
      LEVELS.forEach(function (L, i) {
        var title = CK.el('input', { class: 'input', value: text(i, 'title'), maxlength: '24' });
        var desc = CK.el('input', { class: 'input', value: text(i, 'desc'), maxlength: '70' });
        [['title', title], ['desc', desc]].forEach(function (p) {
          p[1].addEventListener('input', function () {
            var c = custom();
            c[i + '.' + p[0]] = p[1].value.trim();
            CK.store.set('vl.custom.' + CK.lang, c);
            render();
          });
        });
        editor.appendChild(CK.el('div', { class: 'vl-edit', style: '--c:' + L.c }, [
          CK.el('span', { class: 'n', text: String(i) }),
          CK.el('div', {}, [title, desc])
        ]));
      });
    }

    UI.stageBg(document.getElementById('bgPicker'), stage, 'vl');
    UI.seg(document.getElementById('styleSeg'), 'vl.style', 'cards', function (v) { style = v; render(); });
    document.getElementById('resetText').addEventListener('click', function () {
      CK.store.set('vl.custom.' + CK.lang, {});
      buildEditor();
      render();
    });
    ['0', '1', '2', '3', '4'].forEach(function (k) { CK.onKey(k, function () { set(+k); }); });
    document.addEventListener('ck:lang', function () { buildEditor(); render(); });
    buildEditor();
    render();
  });
})();
