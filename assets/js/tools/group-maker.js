/* Random group maker: split present students into balanced groups. */
(function () {
  'use strict';

  var COLORS = ['#ef4444', '#f59e0b', '#10b981', '#3b82f6', '#8b5cf6', '#ec4899', '#14b8a6', '#f97316', '#6366f1', '#84cc16', '#06b6d4', '#e11d48'];
  var ICONS = {
    animal: ['🦊', '🐼', '🐯', '🐧', '🦁', '🐨', '🐸', '🦉', '🐬', '🦄', '🐙', '🐝'],
    space: ['🌍', '🛰️', '🌙', '☀️', '⭐', '☄️', '🚀', '🛸', '🌌', '🌠', '🔭', '👽'],
    fruit: ['🍎', '🍊', '🍋', '🍉', '🍇', '🍓', '🍑', '🍍', '🥝', '🍒', '🥭', '🍐']
  };

  document.addEventListener('DOMContentLoaded', function () {
    Roster.init();
    var stage = document.getElementById('stage');
    var groupsEl = document.getElementById('groups');
    var summary = document.getElementById('summary');
    var numLabel = document.getElementById('numLabel');
    var mode = 'count', num = 4, naming = 'animal', leader = false;
    var last = CK.store.get('groups.last', null); // { classId, groups: [[names]] }

    UI.stageBg(document.getElementById('bgPicker'), stage, 'groups');
    UI.seg(document.getElementById('modeSeg'), 'groups.mode', 'count', function (v) { mode = v; labelNum(); });
    UI.range(document.getElementById('num'), document.getElementById('numVal'), 'groups.num', 4, function (v) { num = v; });
    UI.seg(document.getElementById('nameSeg'), 'groups.naming', 'animal', function (v) { naming = v; render(); });
    UI.check(document.getElementById('leader'), 'groups.leader', false, function (v) { leader = v; render(); });
    function labelNum() { numLabel.textContent = CK.t(mode === 'count' ? 'groups.numGroups' : 'groups.perGroup'); }

    function make() {
      var names = CK.shuffle(Roster.present());
      if (names.length < 2) return CK.toast(CK.t('groups.needNames'));
      var k = mode === 'count' ? Math.min(num, names.length) : Math.max(1, Math.round(names.length / num));
      var groups = [];
      for (var i = 0; i < k; i++) groups.push([]);
      // Deal like cards, so group sizes differ by at most one.
      names.forEach(function (n, i) { groups[i % k].push(n); });
      last = { classId: Roster.active().id, groups: groups };
      CK.store.set('groups.last', last);
      CK.trackOnce('tool_start', { tool: 'group-maker' });
      CK.sound.pop();
      render(true);
    }

    function groupTitle(i) {
      if (naming === 'number') return { icon: String(i + 1), name: CK.t('groups.groupN', { n: i + 1 }) };
      var icons = ICONS[naming];
      return { icon: icons[i % icons.length], name: CK.t('groups.' + naming + '.' + (i % icons.length)) };
    }

    function render(animate) {
      groupsEl.innerHTML = '';
      if (!last || last.classId !== Roster.active().id) {
        summary.textContent = CK.t('groups.hint', { n: Roster.present().length });
        groupsEl.appendChild(CK.el('div', { class: 'groups-empty muted', 'data-i18n': 'groups.empty' }));
        CK.applyI18n(groupsEl);
        return;
      }
      var total = last.groups.reduce(function (s, g) { return s + g.length; }, 0);
      summary.textContent = CK.t('groups.summary', { n: total, k: last.groups.length });
      last.groups.forEach(function (g, i) {
        var t = groupTitle(i);
        var card = CK.el('div', { class: 'group', style: '--c:' + COLORS[i % COLORS.length] + (animate ? ';animation-delay:' + i * 70 + 'ms' : ';animation:none') }, [
          CK.el('h3', {}, [
            CK.el('span', { class: 'g-title' }, [CK.el('span', { class: 'g-icon', text: t.icon }), CK.el('span', { text: t.name })]),
            CK.el('small', { text: CK.t('groups.count', { n: g.length }) })
          ]),
          CK.el('ul', {}, g.map(function (n, j) {
            return CK.el('li', { class: leader && j === 0 ? 'leader' : '' }, [
              CK.el('span', { text: n }),
              leader && j === 0 ? CK.el('span', { class: 'leader-tag', text: CK.t('groups.leaderTag') }) : CK.el('span')
            ]);
          }))
        ]);
        groupsEl.appendChild(card);
      });
    }

    document.getElementById('makeBtn').addEventListener('click', make);
    document.getElementById('printBtn').addEventListener('click', function () { window.print(); });
    CK.onKey('Space', make);
    Roster.renderEditor(document.getElementById('roster'));
    Roster.onChange(function () { render(); });
    document.addEventListener('ck:lang', function () { labelNum(); render(); });
    render();
  });
})();
