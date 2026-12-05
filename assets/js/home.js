/* Home page: search, categories, "my tools" (favourites), recently used, tool cards + a small animated hero. */
(function () {
  'use strict';

  var GROUPS = ['noise', 'time', 'people', 'fun', 'create'];
  var MUST = { 'noise-balls': 1, timer: 1, 'quiet-challenge': 1, 'name-picker': 1 };
  var query = '';
  var cat = 'all';

  function known(id) { return CK.TOOLS.some(function (t) { return t.id === id; }); }
  function byId(id) { return CK.TOOLS.filter(function (t) { return t.id === id; })[0]; }
  function list(key) {
    var v = CK.store.get(key, []);
    return Array.isArray(v) ? v.filter(known) : [];
  }
  function favs() { return list('favorites'); }
  function toggleFav(id) {
    var f = favs();
    var i = f.indexOf(id);
    if (i === -1) f.push(id); else f.splice(i, 1);
    CK.store.set('favorites', f);
    render();
  }

  /** Search both languages, so "timer" works on the Chinese page and "计时" on the English one. */
  function haystack(t) {
    var parts = [t.id];
    ['en', 'zh'].forEach(function (l) {
      var d = (window.I18N && window.I18N[l]) || {};
      ['name', 'desc', 'kw'].forEach(function (k) { if (d['tool.' + t.id + '.' + k]) parts.push(d['tool.' + t.id + '.' + k]); });
      if (d['group.' + t.group]) parts.push(d['group.' + t.group]);
    });
    return parts.join(' ').toLowerCase();
  }
  function matches(t, q) {
    var h = haystack(t);
    return q.split(/\s+/).filter(Boolean).every(function (w) { return h.indexOf(w) !== -1; });
  }

  function tags(t) {
    var out = [];
    if (t.isNew) out.push(['tag-new', 'home.new']);
    if (MUST[t.id]) out.push(['tag-pop', 'home.popular']);
    if (t.pro) out.push(['tag-pro', 'home.pro']);
    else if (t.path && CK.account.state === 'none') out.push(['tag-online', 'nav.tag.online']); // offline copy: needs the website
    else if (t.login) out.push(['tag-login', 'home.loginCredits']);
    else out.push(['tag-free', 'home.free']);
    return CK.el('span', { class: 'card-tags' }, out.map(function (x) { return CK.el('span', { class: 'tag ' + x[0], 'data-i18n': x[1] }); }));
  }

  function cardAttrs(t) {
    var a = { class: 'card', href: CK.toolHref(t.id) };
    if (t.path) a['data-online'] = '1';
    return a;
  }
  function card(t) {
    var fav = favs().indexOf(t.id) !== -1;
    var label = fav ? 'home.favRemove' : 'home.favAdd';
    var star = CK.el('button', {
      type: 'button', class: 'fav-btn' + (fav ? ' on' : ''), 'aria-pressed': String(fav),
      'data-i18n-attr': 'title:' + label + ';aria-label:' + label
    }, [CK.icon('i-star', 'ic')]);
    star.addEventListener('click', function () { toggleFav(t.id); });
    return CK.el('div', { class: 'card-wrap c-' + t.group }, [
      CK.el('a', cardAttrs(t), [
        CK.el('span', { class: 'card-pv', 'aria-hidden': 'true' }),
        CK.el('span', { class: 'tile', 'aria-hidden': 'true' }, [CK.icon(t.icon)]),
        CK.el('span', { class: 'card-b' }, [
          CK.el('h3', { 'data-i18n': 'tool.' + t.id + '.name' }),
          tags(t),
          CK.el('p', { 'data-i18n': 'tool.' + t.id + '.desc' })
        ])
      ]),
      star
    ]);
  }
  function grid(tools) { return CK.el('div', { class: 'grid' }, tools.map(card)); }
  function section(titleKey, children, vars, group) {
    // The AI group needs an account and credits; say so once, right under its title.
    var note = titleKey === 'group.create' ? [CK.el('p', { class: 'hint ai-note', 'data-i18n': 'home.aiNote' })] : [];
    var head;
    if (group) {
      // Category header: colour tile + title + English name + rule + count (direction D).
      var en = window.I18N && window.I18N.en && window.I18N.en['group.' + group];
      var n = CK.TOOLS.filter(function (t) { return t.group === group; }).length;
      head = CK.el('div', { class: 'sec-h c-' + group }, [
        CK.el('span', { class: 'ti', 'aria-hidden': 'true' }, [CK.icon('g-' + group)]),
        CK.el('h2', { text: CK.t(titleKey) }),
        CK.lang === 'zh' && en ? CK.el('span', { class: 'en', text: en }) : null,
        CK.el('span', { class: 'rule', 'aria-hidden': 'true' }),
        CK.el('span', { class: 'cnt', text: CK.t('home.count', { n: n }) })
      ].filter(Boolean));
    } else {
      head = CK.el('h2', { text: CK.t(titleKey, vars) });
    }
    return CK.el('section', { class: 'section' }, [head].concat(note, children));
  }

  function buildChips() {
    var box = document.getElementById('catChips');
    box.innerHTML = '';
    ['all', 'fav'].concat(GROUPS).forEach(function (c) {
      var isGroup = GROUPS.indexOf(c) !== -1;
      var kids = [];
      if (isGroup) kids.push(CK.el('i', { class: 'dot', 'aria-hidden': 'true' }));
      kids.push(document.createTextNode(CK.t(c === 'all' ? 'home.cat.all' : c === 'fav' ? 'home.cat.fav' : 'group.' + c)));
      var count = c === 'all' ? CK.TOOLS.length : isGroup ? CK.TOOLS.filter(function (t) { return t.group === c; }).length : favs().length;
      kids.push(CK.el('span', { class: 'n', text: String(count) }));
      var b = CK.el('button', {
        type: 'button', class: 'cat-chip' + (isGroup ? ' c-' + c : '') + (cat === c ? ' on' : ''), 'aria-pressed': String(cat === c)
      }, kids);
      b.addEventListener('click', function () {
        cat = c;
        CK.store.set('home.cat', c);
        buildChips();
        render();
      });
      box.appendChild(b);
    });
  }

  function render() {
    var root = document.getElementById('toolResults');
    root.innerHTML = '';
    var q = query.trim().toLowerCase();

    if (q) {
      // Search always looks at every tool, whatever category is selected.
      var found = CK.TOOLS.filter(function (t) { return matches(t, q); });
      root.appendChild(found.length
        ? section('home.results', [grid(found)], { n: found.length })
        : CK.el('div', { class: 'tools-empty', text: CK.t('home.noResults', { q: query.trim() }) }));
    } else if (cat === 'fav') {
      var f = favs().map(byId);
      root.appendChild(f.length ? section('home.favs', [grid(f)]) : CK.el('div', { class: 'tools-empty', text: CK.t('home.favHint') }));
    } else if (cat !== 'all') {
      root.appendChild(section('group.' + cat, [grid(CK.TOOLS.filter(function (t) { return t.group === cat; }))], null, cat));
    } else {
      var recent = list('recent');
      if (recent.length) {
        root.appendChild(section('home.recent', [CK.el('div', { class: 'recent-row' }, recent.map(function (id) {
          var t = byId(id);
          return CK.el('a', { class: 'recent-link', href: CK.toolHref(id) }, [
            CK.el('span', { class: 'tile-sm c-' + t.group, 'aria-hidden': 'true' }, [CK.icon(t.icon)]),
            CK.el('span', { 'data-i18n': 'tool.' + id + '.name' })
          ]);
        }))]));
      }
      var fv = favs().map(byId);
      if (fv.length) root.appendChild(section('home.favs', [grid(fv)]));
      GROUPS.forEach(function (g) {
        var tools = CK.TOOLS.filter(function (t) { return t.group === g; });
        if (tools.length) root.appendChild(section('group.' + g, [grid(tools)], null, g));
      });
      if (!fv.length) root.appendChild(CK.el('div', { class: 'hint tools-tip', text: CK.t('home.favHint') }));
    }
    CK.applyI18n(root);
  }

  function initTools() {
    var saved = CK.store.get('home.cat', 'all');
    cat = saved === 'all' || saved === 'fav' || GROUPS.indexOf(saved) !== -1 ? saved : 'all';
    var input = document.getElementById('toolSearch');
    input.addEventListener('input', function () { query = input.value; render(); });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { input.value = ''; query = ''; render(); input.blur(); }
      if (e.key === 'Enter' && query.trim()) {
        var first = document.querySelector('#toolResults .card');
        if (first && first.getAttribute('data-online') && CK.account.state === 'none') CK.offlineNotice();
        else if (first) location.href = first.href;
      }
    });
    // "/" jumps to the search box; ignored while typing in a field.
    document.addEventListener('keydown', function (e) {
      if (e.key === '/' && !CK.isTyping(e) && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        input.focus();
      }
    });
    // Offline copy: the online-only cards explain themselves instead of opening a dead link.
    document.getElementById('toolResults').addEventListener('click', function (e) {
      var a = e.target.closest && e.target.closest('a.card[data-online]');
      if (a && CK.account.state === 'none') {
        e.preventDefault();
        CK.offlineNotice();
      }
    });
    buildChips();
    render();
  }

  /* Mini noise-balls demo driven by a fake "classroom" signal. */
  function hero() {
    var cv = document.getElementById('heroCanvas');
    if (!cv) return;
    var g = cv.getContext('2d');
    var colors = ['#ff7a5c', '#44a8f5', '#ffbe2e', '#34c38f', '#9b7df8', '#f468ae'];
    var W, H, dpr, balls = [];
    var art = cv.closest('.hero-art');
    if (art && !art.querySelector('.float')) {
      var tm = CK.el('div', { class: 'float f-timer' }, [
        CK.el('span', { class: 'ti c-time', style: 'width:36px;height:36px;border-radius:11px' }, [CK.icon('t-timer')]),
        CK.el('div', {}, [CK.el('b', { text: '04:37' }), CK.el('small', { 'data-i18n': 'home.demo.timer' })])
      ]);
      var nm = CK.el('div', { class: 'float f-name' }, [
        CK.el('span', { class: 'rib', 'data-i18n': 'home.demo.itsYou' }),
        CK.el('b', { 'data-i18n': 'home.demo.name' }),
        CK.el('small', { 'data-i18n': 'home.demo.picker' }),
        CK.el('i', { class: 'cf', style: 'left:-10px;top:10px;width:8px;height:14px;background:#ff7a5c;transform:rotate(-24deg)' }),
        CK.el('i', { class: 'cf', style: 'right:-8px;top:28px;width:8px;height:8px;border-radius:50%;background:#44a8f5' }),
        CK.el('i', { class: 'cf', style: 'right:14px;bottom:-10px;width:7px;height:13px;background:#9b7df8;transform:rotate(30deg)' })
      ]);
      art.appendChild(tm);
      art.appendChild(nm);
      CK.applyI18n(art);
    }
    function size() {
      var r = cv.getBoundingClientRect();
      dpr = window.devicePixelRatio || 1;
      W = r.width; H = r.height;
      cv.width = W * dpr; cv.height = H * dpr;
      balls = [];
      for (var i = 0; i < 18; i++) {
        var rr = W * (0.045 + Math.random() * 0.025);
        balls.push({ x: rr + Math.random() * (W - 2 * rr), y: H - rr, vy: 0, vx: 0, r: rr, c: colors[i % colors.length] });
      }
    }
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var last = performance.now(), t = 0;
    function frame(now) {
      var dt = Math.min(0.05, (now - last) / 1000);
      last = now; t += dt;
      var level = Math.pow(Math.max(0, Math.sin(t * 0.7)), 3) * 0.85;
      var grav = H * 2.4;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, W, H);
      balls.forEach(function (b) {
        b.vy += grav * dt;
        if (b.y + b.r >= H - 0.5 && level > 0.08 && Math.random() < 6 * level * dt) {
          b.vy = -Math.sqrt(2 * grav * (H - 2 * b.r) * level * (0.4 + Math.random() * 0.6));
          b.vx = (Math.random() - 0.5) * W * level * 0.5;
        }
        b.x += b.vx * dt; b.y += b.vy * dt; b.vx *= Math.pow(0.5, dt);
        if (b.y + b.r > H) { b.y = H - b.r; b.vy = -b.vy * 0.4; if (Math.abs(b.vy) < 50) b.vy = 0; }
        if (b.x < b.r) { b.x = b.r; b.vx = Math.abs(b.vx); }
        if (b.x > W - b.r) { b.x = W - b.r; b.vx = -Math.abs(b.vx); }
        var grd = g.createRadialGradient(b.x - b.r * 0.35, b.y - b.r * 0.4, b.r * 0.1, b.x, b.y, b.r);
        grd.addColorStop(0, '#fff');
        grd.addColorStop(0.2, b.c);
        grd.addColorStop(1, b.c);
        g.fillStyle = grd;
        g.beginPath(); g.arc(b.x, b.y, b.r, 0, Math.PI * 2); g.fill();
      });
      // Little level meter on the right
      g.fillStyle = 'rgba(127,127,127,.18)';
      g.fillRect(W - 18, 14, 6, H - 28);
      g.fillStyle = level > 0.6 ? '#ff7a5c' : level > 0.3 ? '#ffbe2e' : '#34c38f';
      var h = (H - 28) * level;
      g.fillRect(W - 18, H - 14 - h, 6, h);
      if (!reduce) requestAnimationFrame(frame);
    }
    size();
    window.addEventListener('resize', size);
    requestAnimationFrame(frame);
  }

  document.addEventListener('DOMContentLoaded', function () {
    initTools();
    hero();
    document.addEventListener('ck:lang', function () { buildChips(); render(); });
    document.addEventListener('ck:account', render);
  });
})();
