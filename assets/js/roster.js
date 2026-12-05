/* Class rosters shared by the name picker and the group maker.
   Stored only in this browser (localStorage). "Absent today" resets automatically each day. */
(function () {
  'use strict';

  var KEY = 'rosters';
  var SAMPLE = {
    en: ['Ava', 'Ben', 'Chloe', 'Daniel', 'Emma', 'Felix', 'Grace', 'Henry', 'Isla', 'Jack', 'Lily', 'Mason', 'Noah', 'Olivia', 'Ryan', 'Sofia'],
    zh: ['王小明', '李华', '张欣怡', '刘子轩', '陈雨桐', '杨浩然', '赵思琪', '黄一鸣', '周可馨', '吴俊杰', '徐梓涵', '孙嘉怡', '马天宇', '朱语彤', '胡博文', '郭佳琪']
  };

  function today() {
    var d = new Date();
    return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
  }
  function uid() {
    return 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  function load() {
    var data = CK.store.get(KEY, null);
    if (!data || !data.classes || !data.classes.length) {
      var id = uid();
      data = {
        activeId: id,
        classes: [{ id: id, name: CK.t('roster.sampleClass'), students: SAMPLE[CK.lang] || SAMPLE.en }],
        absent: { date: today(), names: {} }
      };
      CK.store.set(KEY, data);
    }
    if (!data.absent || data.absent.date !== today()) data.absent = { date: today(), names: {} };
    return data;
  }

  var data = null;
  var subs = [];
  function save() {
    CK.store.set(KEY, data);
    subs.forEach(function (fn) { fn(); });
  }

  var Roster = {
    init: function () {
      data = load();
    },
    /** Re-read the lists after another tab changed them (storage event). Does not save, so two
        open tabs never bounce the same change back and forth. */
    reload: function () {
      data = load();
      subs.forEach(function (fn) { fn(); });
    },
    onChange: function (fn) {
      subs.push(fn);
    },
    classes: function () {
      return data.classes;
    },
    active: function () {
      return data.classes.filter(function (c) { return c.id === data.activeId; })[0] || data.classes[0];
    },
    select: function (id) {
      data.activeId = id;
      save();
    },
    /** Parse a textarea: one name per line, or comma / semicolon / 、 separated. Duplicates removed. */
    parse: function (text) {
      var seen = {};
      return text
        .split(/[\n,;，；、\t]+/)
        .map(function (s) { return s.trim(); })
        .filter(function (s) {
          if (!s || seen[s]) return false;
          seen[s] = true;
          return true;
        });
    },
    setStudents: function (names) {
      this.active().students = names;
      save();
    },
    addClass: function (name) {
      var c = { id: uid(), name: name, students: [] };
      data.classes.push(c);
      data.activeId = c.id;
      save();
    },
    renameActive: function (name) {
      this.active().name = name;
      save();
    },
    deleteActive: function () {
      if (data.classes.length <= 1) return false;
      var id = this.active().id;
      data.classes = data.classes.filter(function (c) { return c.id !== id; });
      data.activeId = data.classes[0].id;
      save();
      return true;
    },
    isAbsent: function (name) {
      var list = data.absent.names[this.active().id] || [];
      return list.indexOf(name) !== -1;
    },
    toggleAbsent: function (name) {
      var id = this.active().id;
      var list = data.absent.names[id] || [];
      var i = list.indexOf(name);
      if (i === -1) list.push(name);
      else list.splice(i, 1);
      data.absent.names[id] = list;
      save();
    },
    /** Students of the active class who are not marked absent today. */
    present: function () {
      var self = this;
      return this.active().students.filter(function (n) { return !self.isAbsent(n); });
    },

    /** Panel UI: class selector, class actions, names textarea, absent chips. */
    renderEditor: function (container) {
      var self = this;
      container.innerHTML = '';
      var select = CK.el('select', { class: 'input', 'aria-label': CK.t('roster.class') });
      var actions = CK.el('div', { class: 'row-btns' }, [
        CK.el('button', { type: 'button', class: 'btn btn-sm', 'data-act': 'new', 'data-i18n': 'roster.new' }),
        CK.el('button', { type: 'button', class: 'btn btn-sm', 'data-act': 'rename', 'data-i18n': 'roster.rename' }),
        CK.el('button', { type: 'button', class: 'btn btn-sm btn-ghost-danger', 'data-act': 'delete', 'data-i18n': 'roster.delete' })
      ]);
      var ta = CK.el('textarea', { class: 'input', rows: '7', spellcheck: 'false', 'data-i18n-attr': 'placeholder:roster.placeholder' });
      var count = CK.el('div', { class: 'hint' });
      var absentTitle = CK.el('div', { class: 'field-label', 'data-i18n': 'roster.absentTitle' });
      var absentHint = CK.el('div', { class: 'hint', 'data-i18n': 'roster.absentHint' });
      var chips = CK.el('div', { class: 'chips' });

      container.appendChild(CK.el('label', { class: 'field-label', 'data-i18n': 'roster.class' }));
      container.appendChild(select);
      container.appendChild(actions);
      container.appendChild(CK.el('label', { class: 'field-label', 'data-i18n': 'roster.names' }));
      container.appendChild(ta);
      container.appendChild(count);
      container.appendChild(absentTitle);
      container.appendChild(absentHint);
      container.appendChild(chips);

      function fill() {
        select.innerHTML = '';
        self.classes().forEach(function (c) {
          var o = CK.el('option', { value: c.id, text: c.name });
          if (c.id === self.active().id) o.selected = true;
          select.appendChild(o);
        });
        if (document.activeElement !== ta) ta.value = self.active().students.join('\n');
        count.textContent = CK.t('roster.count', { n: self.active().students.length, p: self.present().length });
        chips.innerHTML = '';
        self.active().students.forEach(function (n) {
          var b = CK.el('button', { type: 'button', class: 'chip' + (self.isAbsent(n) ? ' off' : ''), text: n });
          b.addEventListener('click', function () { self.toggleAbsent(n); });
          chips.appendChild(b);
        });
        CK.applyI18n(container);
      }

      select.addEventListener('change', function () { self.select(select.value); });
      var debounce;
      ta.addEventListener('input', function () {
        clearTimeout(debounce);
        debounce = setTimeout(function () { self.setStudents(self.parse(ta.value)); }, 350);
      });
      ta.addEventListener('blur', function () {
        clearTimeout(debounce);
        self.setStudents(self.parse(ta.value));
        ta.value = self.active().students.join('\n');
      });
      actions.addEventListener('click', function (e) {
        var act = e.target.getAttribute('data-act');
        if (act === 'new') {
          var name = prompt(CK.t('roster.newPrompt'), CK.t('roster.defaultName', { n: self.classes().length + 1 }));
          if (name && name.trim()) self.addClass(name.trim());
        } else if (act === 'rename') {
          var nn = prompt(CK.t('roster.renamePrompt'), self.active().name);
          if (nn && nn.trim()) self.renameActive(nn.trim());
        } else if (act === 'delete') {
          if (self.classes().length <= 1) return CK.toast(CK.t('roster.cantDelete'));
          if (confirm(CK.t('roster.deleteConfirm', { name: self.active().name }))) self.deleteActive();
        }
      });
      this.onChange(fill);
      document.addEventListener('ck:lang', fill);
      fill();
    }
  };

  window.Roster = Roster;
})();
