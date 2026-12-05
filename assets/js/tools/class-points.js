/* Class points: give points to students, groups or the whole class, spend them in the class shop,
   and rank by week / month / semester. Stored only in this browser (localStorage key ck.points).

   Data, per class (keyed by the Roster class id):
     balances  { key: n }  spendable points        key = 's:<name>' | 'g:<groupId>' | 'c' (class jar)
     earned    { key: n }  lifetime positive points (pets never shrink)
     daily     { 'YYYY-MM-DD': { key: n } }  net behaviour points per day (leaderboards; spending not counted)
     log       newest first, capped; each entry can be undone */
(function () {
  'use strict';

  var KEY = 'ck.points';
  var LOG_MAX = 300;
  var DAILY_DAYS = 400;
  var PETS = ['🐶', '🐱', '🐰', '🦊', '🐼', '🐨', '🐯', '🦁', '🐸', '🐧', '🦉', '🐙', '🦄', '🐲', '🐢', '🦋', '🐝', '🐬', '🦖', '🐹'];
  var LEVELS = [0, 5, 15, 30, 50, 80, 120, 170, 230, 300]; // lifetime points for Lv1..Lv10
  var COLORS = ['#ef4444', '#f59e0b', '#10b981', '#3b82f6', '#8b5cf6', '#ec4899', '#14b8a6', '#f97316', '#6366f1', '#84cc16', '#06b6d4', '#e11d48'];
  var GROUP_ICONS = ['🦊', '🐼', '🐯', '🐧', '🦁', '🐨', '🐸', '🦉', '🐬', '🦄', '🐙', '🐝'];

  var db, mode, sort, selecting = false, selected = {};
  var stage, body, overlay;

  /* ---------- storage ---------- */
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function dkey(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function defaultSemester() {
    var d = new Date();
    return d.getFullYear() + (d.getMonth() >= 7 ? '-08-01' : '-01-01');
  }

  function load() {
    var v = null;
    try { v = JSON.parse(localStorage.getItem(KEY)); } catch (e) {}
    if (!v || typeof v !== 'object' || !v.classes) v = { v: 1, classes: {}, settings: {} };
    var s = v.settings || (v.settings = {});
    if (s.jar == null) s.jar = true;
    if (s.sound == null) s.sound = true;
    if (s.pets == null) s.pets = true;
    if (!s.semester) s.semester = defaultSemester();
    return v;
  }
  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(db));
    } catch (e) {
      CK.toast(CK.t('cp.saveFailed'));
    }
    schedulePush();
  }

  /* ---------- cloud sync (Pro, opt-in; server/class-points.mjs) ----------
     The cloud keeps one copy: { points, rosters }. Every save bumps its version, so two computers
     cannot silently overwrite each other. meta (per browser): { on, user, version, hash } where
     hash is the hash of the data last in sync with the cloud, so "changed here" = hash differs. */
  var SYNC_KEY = 'ck.points.sync';
  var sync = { state: 'none', meta: null, timer: null, busy: false, again: false, err: '', at: 0 };

  function loadMeta() {
    var m = null;
    try { m = JSON.parse(localStorage.getItem(SYNC_KEY)); } catch (e) {}
    return m && typeof m === 'object' ? m : { on: false, user: '', version: 0, hash: '' };
  }
  function saveMeta() {
    try { localStorage.setItem(SYNC_KEY, JSON.stringify(sync.meta)); } catch (e) {}
  }
  function blob() { return { points: db, rosters: CK.store.get('rosters', null) }; }
  function fnv(s) {
    var h = 0x811c9dc5;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return s.length + ':' + (h >>> 0).toString(36);
  }
  function localHash() { return fnv(JSON.stringify(blob())); }
  function hasPoints(b) {
    var cls = (b && b.points && b.points.classes) || {};
    return Object.keys(cls).some(function (id) { return (cls[id].log || []).length > 0; });
  }
  function setSync(state, err) {
    sync.state = state;
    if (err != null) sync.err = err;
    if (state === 'ok') sync.at = Date.now();
    renderSync();
  }
  function api(method, path, payload, keepalive) {
    return fetch(path, {
      method: method, cache: 'no-store', credentials: 'same-origin', keepalive: !!keepalive,
      headers: payload ? { 'content-type': 'application/json' } : undefined,
      body: payload ? JSON.stringify(payload) : undefined
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { j.status = r.status; return j; });
    });
  }

  function schedulePush() {
    if (!sync.meta || !sync.meta.on || ['ok', 'syncing', 'error'].indexOf(sync.state) === -1) return;
    clearTimeout(sync.timer);
    sync.timer = setTimeout(function () { sync.timer = null; push(); }, 2000);
  }

  /** Use the cloud copy here (keeps what this page shows in step with it). */
  function applyCloud(cloud) {
    try {
      localStorage.setItem(KEY, JSON.stringify(cloud.data.points));
      if (cloud.data.rosters) CK.store.set('rosters', cloud.data.rosters);
    } catch (e) {
      return setSync('error', CK.t('cp.saveFailed'));
    }
    db = load();
    Roster.init();
    tidy();
    Roster.renderEditor(document.getElementById('roster'));
    sync.meta.version = cloud.version;
    sync.meta.hash = localHash();
    saveMeta();
    renderAll();
    setSync('ok');
  }

  /** The cloud and this computer both changed: the teacher picks one. */
  function resolve(cloud) {
    if (confirm(CK.t('cp.sync.conflict'))) {
      exportJson(); // this computer's data, just in case
      applyCloud(cloud);
      CK.toast(CK.t('cp.sync.pulled'));
    } else {
      sync.meta.version = cloud.version;
      saveMeta();
      push();
    }
  }

  function handleCloud(cloud) {
    var here = localHash();
    if (cloud.data && fnv(JSON.stringify(cloud.data)) === here) {
      // Same data (e.g. the last save went out as the page was closing): just note the version.
      sync.meta.version = cloud.version;
      sync.meta.hash = here;
      saveMeta();
      return setSync('ok');
    }
    var changedHere = here !== sync.meta.hash;
    if (cloud.version === sync.meta.version) return changedHere ? push() : setSync('ok');
    if (!cloud.data) {
      if (sync.meta.version === 0) return push(); // first upload
      // The teacher deleted the cloud copy on another computer: do not upload the names again.
      clearTimeout(sync.timer);
      sync.meta = { on: false, user: '', version: 0, hash: '' };
      saveMeta();
      setSync('available');
      return CK.toast(CK.t('cp.sync.offElsewhere'));
    }
    if (!changedHere || !hasPoints(blob())) {
      applyCloud(cloud);
      return CK.toast(CK.t('cp.sync.pulled'));
    }
    resolve(cloud);
  }

  function failed(j) {
    if (j.status === 401) return setSync('login');
    if (j.status === 403) return setSync('free');
    setSync('error', j.error || CK.t('cp.sync.offline'));
    clearTimeout(sync.timer);
    sync.timer = setTimeout(function () { sync.timer = null; pull(); }, 30000);
  }

  function pull() {
    if (!sync.meta.on || sync.busy) return;
    sync.busy = true;
    setSync('syncing');
    api('GET', '/api/points').then(function (j) {
      sync.busy = false;
      if (j.status !== 200) return failed(j);
      handleCloud(j);
    }, function () {
      sync.busy = false;
      failed({ status: 0 });
    });
  }

  function push(keepalive) {
    if (!sync.meta.on) return;
    if (sync.busy) { sync.again = true; return; }
    sync.busy = true;
    setSync('syncing');
    var data = blob();
    var hash = fnv(JSON.stringify(data));
    api('POST', '/api/points', { data: data, baseVersion: sync.meta.version }, keepalive).then(function (j) {
      sync.busy = false;
      if (j.status === 200) {
        sync.meta.version = j.version;
        sync.meta.hash = hash;
        saveMeta();
        setSync('ok');
      } else if (j.status === 409) {
        handleCloud(j);
      } else {
        failed(j);
      }
      if (sync.again) { sync.again = false; schedulePush(); }
    }, function () {
      sync.busy = false;
      failed({ status: 0 });
    });
  }

  function turnOn() {
    if (!confirm(CK.t('cp.sync.confirmOn'))) return;
    sync.meta = { on: true, user: sync.user, version: 0, hash: '' };
    saveMeta();
    pull();
  }
  function turnOff() {
    if (!confirm(CK.t('cp.sync.confirmOff'))) return;
    api('POST', '/api/points/delete', {}).then(function (j) {
      if (j.status !== 200) return CK.toast(j.error || CK.t('cp.sync.offline'));
      clearTimeout(sync.timer);
      sync.meta = { on: false, user: '', version: 0, hash: '' };
      saveMeta();
      setSync('available');
      CK.toast(CK.t('cp.sync.deleted'));
    }, function () { CK.toast(CK.t('cp.sync.offline')); });
  }

  function renderSync() {
    var box = document.getElementById('syncBox');
    if (!box) return;
    box.closest('.cp-sync-wrap').hidden = sync.state === 'none';
    box.innerHTML = '';
    var s = sync.state;
    var acct = '/account?next=' + encodeURIComponent('/tools/class-points.html');
    if (s === 'login' || s === 'free') {
      box.appendChild(CK.el('div', { class: 'upsell' }, [
        CK.el('div', {}, [
          CK.el('div', { class: 'hint', text: CK.t(s === 'login' ? 'cp.sync.login' : 'cp.sync.free') }),
          CK.el('a', { class: 'btn btn-sm', href: acct, text: CK.t(s === 'login' ? 'cp.sync.loginLink' : 'cp.sync.proLink') })
        ])
      ]));
      return;
    }
    if (s === 'available') {
      box.appendChild(CK.el('div', { class: 'hint', text: CK.t('cp.sync.available') }));
      box.appendChild(CK.el('button', { type: 'button', class: 'btn btn-sm btn-primary', text: CK.t('cp.sync.turnOn'), onclick: turnOn }));
      return;
    }
    var at = new Date(sync.at || Date.now());
    var text = s === 'syncing' ? CK.t('cp.sync.syncing')
      : s === 'ok' ? CK.t('cp.sync.ok', { t: pad(at.getHours()) + ':' + pad(at.getMinutes()) })
      : CK.t('cp.sync.error', { e: sync.err });
    box.appendChild(CK.el('div', { class: 'cp-sync-status ' + s, text: text }));
    box.appendChild(CK.el('button', { type: 'button', class: 'btn btn-sm btn-ghost-danger', text: CK.t('cp.sync.turnOff'), onclick: turnOff }));
  }

  /** Who is logged in decides what the sync box offers. Never sends anything unless sync is on. */
  function initSync() {
    sync.meta = loadMeta();
    if (location.protocol === 'file:' || !window.fetch) return setSync('none');
    api('GET', '/api/account/me').then(function (me) {
      if (me.status === 401) return setSync('login');
      if (me.status !== 200) return setSync('none'); // static hosting without the Node server
      sync.user = me.email || '';
      if (me.plan !== 'pro') return setSync('free');
      if (sync.meta.on && sync.meta.user !== sync.user) {
        // Another teacher's sync on this (shared) computer: do not mix the two accounts.
        sync.meta = { on: false, user: '', version: 0, hash: '' };
        saveMeta();
      }
      if (!sync.meta.on) return setSync('available');
      pull();
    }, function () { setSync('none'); });

    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible' && sync.meta.on && sync.state !== 'syncing') pull();
    });
    window.addEventListener('pagehide', function () {
      // A change made in the last 2 seconds: send it now (small data only; browsers cap keepalive).
      if (sync.timer && sync.meta.on && JSON.stringify(blob()).length < 60000) {
        clearTimeout(sync.timer);
        sync.timer = null;
        push(true);
      }
    });
  }

  function tr(key) { return CK.t(key); }
  function defaultBehaviors() {
    return [
      ['🤝', 'cp.b.help', 1], ['🎯', 'cp.b.onTask', 1], ['💡', 'cp.b.answer', 1], ['👥', 'cp.b.teamwork', 1],
      ['💪', 'cp.b.effort', 2], ['💛', 'cp.b.kind', 1],
      ['😶', 'cp.b.offTask', -1], ['🗣️', 'cp.b.talking', -1], ['🎒', 'cp.b.unprepared', -1]
    ].map(function (b) { return { id: uid() + b[1], icon: b[0], label: tr(b[1]), pts: b[2] }; });
  }
  function defaultRewards() {
    return [
      ['🪑', 'cp.r.seat', 10, 's'], ['🚶', 'cp.r.leader', 8, 's'], ['🎮', 'cp.r.game', 15, 's'], ['📄', 'cp.r.homework', 25, 's'],
      ['🎵', 'cp.r.music', 20, 'g'], ['🧁', 'cp.r.snack', 30, 'g'],
      ['🎬', 'cp.r.movie', 300, 'c'], ['🧸', 'cp.r.pajama', 200, 'c'], ['⚽', 'cp.r.recess', 100, 'c']
    ].map(function (r) { return { id: uid() + r[1], icon: r[0], name: tr(r[1]), cost: r[2], stock: null, scope: r[3] }; });
  }
  function defaultGroups() {
    var last = CK.store.get('groups.last', null);
    var cls = Roster.active();
    var lists = last && last.classId === cls.id ? last.groups : null;
    if (!lists) {
      var names = CK.shuffle(cls.students);
      lists = [[], [], [], []];
      names.forEach(function (n, i) { lists[i % 4].push(n); });
    }
    return lists.map(function (members, i) { return makeGroup(i, members); });
  }
  function makeGroup(i, members) {
    return { id: uid() + i, name: CK.t('groups.animal.' + (i % 12)), icon: GROUP_ICONS[i % 12], color: COLORS[i % COLORS.length], members: members || [] };
  }

  /** State of the active class (created on first use). */
  function C() {
    var id = Roster.active().id;
    var c = db.classes[id];
    if (!c) c = db.classes[id] = { balances: {}, earned: {}, daily: {}, log: [], pets: {} };
    if (!c.pets) c.pets = {};
    if (!c.behaviors) c.behaviors = defaultBehaviors();
    // Point buttons the Classroom Assistant suggested before this class was set up here
    if (Array.isArray(c.addBehaviors)) {
      var have = {};
      c.behaviors.forEach(function (b) { have[String(b.label).toLowerCase()] = 1; });
      c.addBehaviors.forEach(function (b) {
        if (b && b.label && !have[String(b.label).toLowerCase()]) c.behaviors.push({ id: b.id || uid(), icon: b.icon || '⭐', label: String(b.label).slice(0, 30), pts: CK.clamp(Math.round(+b.pts) || 1, -20, 20) });
      });
      delete c.addBehaviors;
    }
    if (!c.rewards) c.rewards = defaultRewards();
    if (!c.groups) c.groups = defaultGroups();
    return c;
  }
  function S() { return db.settings; }

  /** Drop data of classes that were deleted from the class list, and very old daily totals. */
  function tidy() {
    var ids = {};
    Roster.classes().forEach(function (c) { ids[c.id] = 1; });
    Object.keys(db.classes).forEach(function (id) { if (!ids[id]) delete db.classes[id]; });
    var cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - DAILY_DAYS);
    var ck = dkey(cutoff);
    Object.keys(db.classes).forEach(function (id) {
      var d = db.classes[id].daily || {};
      Object.keys(d).forEach(function (day) { if (day < ck) delete d[day]; });
    });
  }

  /* ---------- points ---------- */
  function apply(c, k, pts, day, sign) {
    c.balances[k] = (c.balances[k] || 0) + pts * sign;
    if (pts > 0) c.earned[k] = Math.max(0, (c.earned[k] || 0) + pts * sign);
    var d = c.daily[day] || (c.daily[day] = {});
    d[k] = (d[k] || 0) + pts * sign;
    if (!d[k]) delete d[k];
    if (!Object.keys(d).length) delete c.daily[day];
  }
  function pushLog(c, e) {
    c.log.unshift(e);
    if (c.log.length > LOG_MAX) c.log.length = LOG_MAX;
  }

  function award(keys, pts, label, icon) {
    if (!keys.length || !pts) return;
    var c = C(), day = dkey(new Date()), jar = 0;
    keys.forEach(function (k) {
      apply(c, k, pts, day, 1);
      if (pts > 0 && k !== 'c' && S().jar) jar += pts;
    });
    if (jar) c.balances.c = (c.balances.c || 0) + jar;
    pushLog(c, { id: uid(), t: Date.now(), k: 'a', keys: keys, pts: pts, label: label, icon: icon, jar: jar });
    save();
    CK.trackOnce('tool_start', { tool: 'class-points' });
    if (S().sound) (pts > 0 ? CK.sound.pop : CK.sound.beep)();
    renderBody();
    keys.forEach(function (k) { floatPts(k, pts); });
    renderHistory();
  }

  function redeem(reward, key) {
    var c = C();
    if ((c.balances[key] || 0) < reward.cost) return CK.toast(CK.t('cp.notEnough'));
    if (reward.stock != null && reward.stock <= 0) return CK.toast(CK.t('cp.soldOut'));
    c.balances[key] -= reward.cost;
    if (reward.stock != null) reward.stock--;
    pushLog(c, { id: uid(), t: Date.now(), k: 'r', keys: [key], pts: -reward.cost, label: reward.name, icon: reward.icon, rid: reward.id });
    save();
    if (S().sound) CK.sound.chime();
    if (key === 'c') CK.confetti();
    CK.toast(CK.t('cp.redeemed', { who: who([key]), item: reward.icon + ' ' + reward.name }));
    renderBody();
    renderHistory();
  }

  function undo(entry) {
    var c = C();
    var i = c.log.indexOf(entry);
    if (i === -1) return;
    if (entry.k === 'a') {
      var day = dkey(new Date(entry.t));
      entry.keys.forEach(function (k) { apply(c, k, entry.pts, day, -1); });
      if (entry.jar) c.balances.c = (c.balances.c || 0) - entry.jar;
    } else {
      c.balances[entry.keys[0]] = (c.balances[entry.keys[0]] || 0) - entry.pts;
      var r = c.rewards.filter(function (x) { return x.id === entry.rid; })[0];
      if (r && r.stock != null) r.stock++;
    }
    c.log.splice(i, 1);
    save();
    CK.toast(CK.t('cp.undone'));
    renderBody();
    renderHistory();
  }

  /* ---------- helpers ---------- */
  function hash(s) {
    var h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return Math.abs(h);
  }
  function pet(name) {
    var c = C();
    var e = c.earned['s:' + name] || 0;
    var lv = 1;
    for (var i = 1; i < LEVELS.length; i++) if (e >= LEVELS[i]) lv = i + 1;
    var species = c.pets[name] || PETS[hash(name) % PETS.length];
    var next = LEVELS[lv];
    return {
      lv: lv,
      face: lv === 1 ? '🥚' : lv === 2 ? '🐣' : species,
      badge: lv >= 8 ? '👑' : lv >= 5 ? '✨' : '',
      progress: next == null ? 1 : (e - LEVELS[lv - 1]) / (next - LEVELS[lv - 1])
    };
  }
  function groupById(id) { return C().groups.filter(function (g) { return g.id === id; })[0]; }
  function nameOf(k) {
    if (k === 'c') return CK.t('cp.wholeClass');
    if (k.indexOf('g:') === 0) { var g = groupById(k.slice(2)); return g ? g.name : '?'; }
    return k.slice(2);
  }
  function who(keys) {
    if (keys.length === 1) return nameOf(keys[0]);
    if (keys.length <= 3) return keys.map(nameOf).join(', ');
    var groups = keys.every(function (k) { return k.indexOf('g:') === 0; });
    return CK.t(groups ? 'cp.nGroups' : 'cp.nStudents', { n: keys.length });
  }
  function bal(k) { return C().balances[k] || 0; }
  function students() { return Roster.active().students; }
  function members(g) {
    var all = students();
    return g.members.filter(function (n) { return all.indexOf(n) !== -1; });
  }
  function fmt(n) { return (n > 0 ? '+' : '') + n; }

  function floatPts(k, pts) {
    var card = body.querySelector('[data-k="' + CSS.escape(k) + '"]');
    if (!card) return;
    var f = CK.el('span', { class: 'cp-float ' + (pts > 0 ? 'up' : 'down'), text: fmt(pts) });
    card.appendChild(f);
    setTimeout(function () { f.remove(); }, 1100);
  }

  /* ---------- stage ---------- */
  function renderBody() {
    body.innerHTML = '';
    document.getElementById('sortSeg').hidden = mode === 'class';
    document.getElementById('selectBtn').hidden = mode !== 'students';
    document.getElementById('everyoneBtn').hidden = mode === 'class';
    if (mode !== 'students' && selecting) setSelecting(false);
    if (mode === 'students') renderStudents();
    else if (mode === 'groups') renderGroups();
    else renderClass();
  }

  function sorted(list, keyOf) {
    if (sort !== 'points') return list;
    return list.slice().sort(function (a, b) { return bal(keyOf(b)) - bal(keyOf(a)); });
  }

  function renderStudents() {
    var names = students();
    if (!names.length) {
      body.appendChild(CK.el('div', { class: 'cp-empty muted', text: CK.t('cp.noStudents') }));
      return;
    }
    var grid = CK.el('div', { class: 'cp-grid' });
    sorted(names, function (n) { return 's:' + n; }).forEach(function (n) {
      var k = 's:' + n;
      var p = pet(n);
      var face = S().pets
        ? CK.el('span', { class: 'cp-pet' }, [CK.el('span', { text: p.face }), p.badge ? CK.el('i', { text: p.badge }) : CK.el('i')])
        : CK.el('span', { class: 'cp-avatar', style: '--c:' + COLORS[hash(n) % COLORS.length], text: n.slice(0, 1).toUpperCase() });
      var card = CK.el('button', {
        type: 'button',
        class: 'cp-card' + (Roster.isAbsent(n) ? ' absent' : '') + (selected[k] ? ' sel' : ''),
        'data-k': k
      }, [
        face,
        CK.el('span', { class: 'cp-name', text: n }),
        CK.el('span', { class: 'cp-pts' + (bal(k) < 0 ? ' neg' : ''), text: String(bal(k)) })
      ]);
      if (S().pets) {
        card.appendChild(CK.el('span', { class: 'cp-lv' }, [
          CK.el('span', { text: 'Lv ' + p.lv }),
          CK.el('span', { class: 'cp-xp' }, [CK.el('i', { style: 'width:' + Math.round(p.progress * 100) + '%' })])
        ]));
      }
      card.addEventListener('click', function () {
        if (selecting) {
          if (selected[k]) delete selected[k];
          else selected[k] = 1;
          card.classList.toggle('sel', !!selected[k]);
          syncSel();
        } else {
          openAward([k]);
        }
      });
      grid.appendChild(card);
    });
    body.appendChild(grid);
  }

  function renderGroups() {
    var groups = C().groups;
    if (!groups.length) {
      body.appendChild(CK.el('div', { class: 'cp-empty muted', text: CK.t('cp.noGroups') }));
      return;
    }
    var grid = CK.el('div', { class: 'cp-grid groups' });
    sorted(groups, function (g) { return 'g:' + g.id; }).forEach(function (g) {
      var k = 'g:' + g.id;
      var m = members(g);
      var card = CK.el('button', { type: 'button', class: 'cp-card cp-gcard', style: '--c:' + g.color, 'data-k': k }, [
        CK.el('span', { class: 'cp-gicon', text: g.icon }),
        CK.el('span', { class: 'cp-name', text: g.name }),
        CK.el('span', { class: 'cp-pts' + (bal(k) < 0 ? ' neg' : ''), text: String(bal(k)) }),
        CK.el('span', { class: 'cp-members', text: m.length ? m.join(' · ') : CK.t('cp.noMembers') })
      ]);
      card.addEventListener('click', function () { openAward([k]); });
      grid.appendChild(card);
    });
    body.appendChild(grid);
  }

  function classGoal() {
    var c = C();
    var list = c.rewards.filter(function (r) { return r.scope === 'c'; });
    return list.filter(function (r) { return r.id === c.goalId; })[0] || list[0] || null;
  }

  function renderClass() {
    var c = C();
    var goal = classGoal();
    var have = bal('c');
    var pct = goal ? CK.clamp(have / goal.cost, 0, 1) : 0;
    var jar = CK.el('div', { class: 'cp-jar' }, [
      CK.el('div', { class: 'cp-jar-fill', style: 'height:' + (pct * 100).toFixed(1) + '%' }),
      CK.el('div', { class: 'cp-jar-num' }, [CK.el('b', { text: String(have) }), CK.el('span', { text: goal ? '/ ' + goal.cost : '' })])
    ]);
    jar.setAttribute('data-k', 'c');

    var side = CK.el('div', { class: 'cp-goal' });
    if (goal) {
      side.appendChild(CK.el('div', { class: 'cp-goal-label muted', text: CK.t('cp.goal') }));
      side.appendChild(CK.el('div', { class: 'cp-goal-name' }, [CK.el('span', { class: 'cp-goal-icon', text: goal.icon }), CK.el('span', { text: goal.name })]));
      var left = goal.cost - have;
      side.appendChild(CK.el('div', { class: 'cp-goal-left', text: left > 0 ? CK.t('cp.goalLeft', { n: left }) : CK.t('cp.goalReady') }));
      var choices = c.rewards.filter(function (r) { return r.scope === 'c'; });
      if (choices.length > 1) {
        var sel = CK.el('select', { class: 'input cp-goal-select', 'aria-label': CK.t('cp.chooseGoal') });
        choices.forEach(function (r) {
          var o = CK.el('option', { value: r.id, text: r.icon + ' ' + r.name + ' (' + r.cost + ')' });
          if (r.id === goal.id) o.selected = true;
          sel.appendChild(o);
        });
        sel.addEventListener('change', function () { c.goalId = sel.value; save(); renderBody(); });
        side.appendChild(sel);
      }
    } else {
      side.appendChild(CK.el('div', { class: 'muted', text: CK.t('cp.noGoal') }));
    }
    var btns = CK.el('div', { class: 'stage-controls' });
    [1, 5, 10].forEach(function (n) {
      btns.appendChild(CK.el('button', { type: 'button', class: 'btn btn-lg', text: '+' + n, onclick: function () { award(['c'], n, CK.t('cp.classPoints'), '⭐'); } }));
    });
    btns.appendChild(CK.el('button', { type: 'button', class: 'btn btn-lg', text: CK.t('cp.more'), onclick: function () { openAward(['c']); } }));
    side.appendChild(btns);
    if (goal && have >= goal.cost) {
      side.appendChild(CK.el('button', {
        type: 'button', class: 'btn btn-primary btn-xl cp-unlock', text: CK.t('cp.unlock', { item: goal.name }),
        onclick: function () {
          if (confirm(CK.t('cp.confirmRedeem', { who: CK.t('cp.wholeClass'), item: goal.name, n: goal.cost }))) redeem(goal, 'c');
        }
      }));
    }
    if (S().jar) side.appendChild(CK.el('div', { class: 'hint', text: CK.t('cp.jarHint') }));
    body.appendChild(CK.el('div', { class: 'cp-class' }, [jar, side]));
  }

  /* ---------- selection ---------- */
  function setSelecting(on) {
    selecting = on;
    selected = {};
    document.getElementById('selBar').hidden = !on;
    document.getElementById('selectBtn').classList.toggle('btn-primary', on);
    if (mode === 'students') renderBody();
    syncSel();
  }
  function syncSel() {
    document.getElementById('selCount').textContent = CK.t('cp.selCount', { n: Object.keys(selected).length });
  }

  /* ---------- overlays ---------- */
  function openOverlay(card) {
    overlay.innerHTML = '';
    overlay.appendChild(card);
    overlay.hidden = false;
    CK.applyI18n(overlay);
  }
  function closeOverlay() {
    overlay.hidden = true;
    overlay.innerHTML = '';
  }
  function dialog(title, extraClass) {
    var card = CK.el('div', { class: 'cp-dialog ' + (extraClass || ''), role: 'dialog', 'aria-modal': 'true' });
    var head = CK.el('div', { class: 'cp-dhead' }, [
      title,
      CK.el('button', { type: 'button', class: 'icon-btn', 'aria-label': CK.t('cp.close'), text: '✕', onclick: closeOverlay })
    ]);
    card.appendChild(head);
    return card;
  }

  function openAward(keys) {
    var c = C();
    var title = CK.el('div', { class: 'cp-dtitle' });
    if (keys.length === 1 && keys[0].indexOf('s:') === 0 && S().pets) {
      title.appendChild(CK.el('span', { class: 'cp-dpet', text: pet(keys[0].slice(2)).face }));
    }
    title.appendChild(CK.el('span', { text: who(keys) }));
    if (keys.length === 1) title.appendChild(CK.el('span', { class: 'cp-dbal', text: CK.t('cp.balance', { n: bal(keys[0]) }) }));
    var card = dialog(title);

    function give(pts, label, icon) {
      closeOverlay();
      award(keys, pts, label, icon);
    }
    var pos = CK.el('div', { class: 'cp-behaviors' });
    var neg = CK.el('div', { class: 'cp-behaviors neg' });
    c.behaviors.forEach(function (b) {
      var btn = CK.el('button', { type: 'button', class: 'cp-beh' + (b.pts < 0 ? ' neg' : '') }, [
        CK.el('span', { class: 'cp-beh-icon', text: b.icon }),
        CK.el('span', { class: 'cp-beh-label', text: b.label }),
        CK.el('b', { text: fmt(b.pts) })
      ]);
      btn.addEventListener('click', function () { give(b.pts, b.label, b.icon); });
      (b.pts < 0 ? neg : pos).appendChild(btn);
    });
    card.appendChild(pos);
    if (neg.children.length) card.appendChild(neg);

    var quick = CK.el('div', { class: 'cp-quick' }, [CK.el('span', { class: 'muted', text: CK.t('cp.quick') })]);
    [-5, -1, 1, 5, 10].forEach(function (n) {
      quick.appendChild(CK.el('button', { type: 'button', class: 'btn btn-sm' + (n < 0 ? ' btn-ghost-danger' : ''), text: fmt(n), onclick: function () { give(n, CK.t('cp.quickLabel'), n > 0 ? '⭐' : '➖'); } }));
    });
    card.appendChild(quick);

    // Change a student's pet
    if (keys.length === 1 && keys[0].indexOf('s:') === 0 && S().pets) {
      var name = keys[0].slice(2);
      var row = CK.el('div', { class: 'cp-petpick' }, [CK.el('span', { class: 'muted', text: CK.t('cp.pickPet') })]);
      var current = c.pets[name] || PETS[hash(name) % PETS.length];
      PETS.forEach(function (p) {
        row.appendChild(CK.el('button', {
          type: 'button', class: 'cp-petbtn' + (p === current ? ' on' : ''), text: p,
          onclick: function () { c.pets[name] = p; save(); renderBody(); openAward(keys); }
        }));
      });
      card.appendChild(row);
      if (pet(name).lv < 3) card.appendChild(CK.el('div', { class: 'hint', text: CK.t('cp.petHatch', { a: LEVELS[1], b: LEVELS[2] }) }));
    }
    openOverlay(card);
  }

  /* Shop: three shelves (students / groups / class). Edit mode lets the teacher change the shelves. */
  var shopScope = 's', shopEdit = false;
  function openShop() {
    var c = C();
    var card = dialog(CK.el('div', { class: 'cp-dtitle', text: CK.t('cp.shopTitle') }), 'wide');
    var tabs = CK.el('div', { class: 'seg' });
    [['s', 'cp.mode.students'], ['g', 'cp.mode.groups'], ['c', 'cp.mode.class']].forEach(function (t) {
      tabs.appendChild(CK.el('button', {
        type: 'button', class: shopScope === t[0] ? 'on' : '', text: CK.t(t[1]),
        onclick: function () { shopScope = t[0]; openShop(); }
      }));
    });
    var editBtn = CK.el('button', {
      type: 'button', class: 'btn btn-sm' + (shopEdit ? ' btn-primary' : ''), text: CK.t(shopEdit ? 'cp.doneEdit' : 'cp.editShop'),
      onclick: function () { shopEdit = !shopEdit; openShop(); }
    });
    card.appendChild(CK.el('div', { class: 'cp-shop-tabs' }, [tabs, CK.el('span', { class: 'spacer' }), editBtn]));

    var list = c.rewards.filter(function (r) { return r.scope === shopScope; });
    var shelf = CK.el('div', { class: 'cp-shelf' });
    if (shopEdit && list.length) {
      shelf.appendChild(CK.el('div', { class: 'cp-item edit cp-item-head muted' }, ['cp.icon', 'cp.rewardName', 'cp.cost', 'cp.stock', ''].map(function (k) {
        return CK.el('span', { text: k ? CK.t(k) : '' });
      })));
    }
    list.forEach(function (r) {
      if (shopEdit) {
        shelf.appendChild(rewardEditor(r));
        return;
      }
      var soldOut = r.stock != null && r.stock <= 0;
      var item = CK.el('div', { class: 'cp-item' + (soldOut ? ' out' : '') }, [
        CK.el('span', { class: 'cp-item-icon', text: r.icon }),
        CK.el('span', { class: 'cp-item-name', text: r.name }),
        CK.el('span', { class: 'cp-item-cost', text: '⭐ ' + r.cost }),
        CK.el('span', { class: 'cp-item-stock muted', text: r.stock == null ? '' : soldOut ? CK.t('cp.soldOut') : CK.t('cp.stockLeft', { n: r.stock }) }),
        CK.el('button', {
          type: 'button', class: 'btn btn-sm btn-primary', text: CK.t('cp.redeem'),
          onclick: function () { choose(r); }
        })
      ]);
      item.querySelector('button').disabled = soldOut;
      shelf.appendChild(item);
    });
    if (!list.length && !shopEdit) shelf.appendChild(CK.el('div', { class: 'cp-empty muted', text: CK.t('cp.shopEmpty') }));
    card.appendChild(shelf);
    if (shopEdit) {
      card.appendChild(CK.el('button', {
        type: 'button', class: 'btn btn-sm', text: CK.t('cp.addReward'),
        onclick: function () {
          c.rewards.push({ id: uid(), icon: '🎁', name: CK.t('cp.newReward'), cost: 10, stock: null, scope: shopScope });
          save();
          openShop();
        }
      }));
      card.appendChild(CK.el('div', { class: 'hint', text: CK.t('cp.stockHint') }));
    }
    openOverlay(card);
  }

  function rewardEditor(r) {
    var c = C();
    function field(attrs, onchange) {
      var i = CK.el('input', attrs);
      i.addEventListener('change', function () { onchange(i.value); save(); });
      return i;
    }
    return CK.el('div', { class: 'cp-item edit' }, [
      field({ class: 'input cp-in-icon', value: r.icon, maxlength: '4', 'aria-label': CK.t('cp.icon') }, function (v) { r.icon = v.trim() || '🎁'; }),
      field({ class: 'input', value: r.name, maxlength: '40', 'aria-label': CK.t('cp.rewardName') }, function (v) { r.name = v.trim() || r.name; }),
      field({ class: 'input cp-in-num', type: 'number', min: '1', max: '9999', value: r.cost, 'aria-label': CK.t('cp.cost') }, function (v) { r.cost = CK.clamp(Math.round(+v) || 1, 1, 9999); }),
      field({ class: 'input cp-in-num', type: 'number', min: '0', max: '999', value: r.stock == null ? '' : r.stock, placeholder: '∞', 'aria-label': CK.t('cp.stock') }, function (v) {
        r.stock = v === '' ? null : CK.clamp(Math.round(+v) || 0, 0, 999);
      }),
      CK.el('button', {
        type: 'button', class: 'icon-btn', 'aria-label': CK.t('cp.delete'), text: '🗑',
        onclick: function () {
          if (!confirm(CK.t('cp.deleteReward', { name: r.name }))) return;
          c.rewards = c.rewards.filter(function (x) { return x !== r; });
          save();
          openShop();
        }
      })
    ]);
  }

  /* Who is spending? Students / groups list with balances; class spends straight away. */
  function choose(r) {
    if (r.scope === 'c') {
      if (confirm(CK.t('cp.confirmRedeem', { who: CK.t('cp.wholeClass'), item: r.name, n: r.cost }))) { redeem(r, 'c'); openShop(); }
      return;
    }
    var card = dialog(CK.el('div', { class: 'cp-dtitle' }, [CK.el('span', { text: r.icon + ' ' + r.name }), CK.el('span', { class: 'cp-dbal', text: '⭐ ' + r.cost })]), 'wide');
    card.appendChild(CK.el('div', { class: 'hint', text: CK.t('cp.whoBuys') }));
    var keys = r.scope === 's'
      ? students().map(function (n) { return 's:' + n; })
      : C().groups.map(function (g) { return 'g:' + g.id; });
    var grid = CK.el('div', { class: 'cp-buyers' });
    keys.forEach(function (k) {
      var ok = bal(k) >= r.cost;
      var b = CK.el('button', { type: 'button', class: 'cp-buyer' + (ok ? '' : ' poor') }, [
        CK.el('span', { text: nameOf(k) }),
        CK.el('b', { text: String(bal(k)) })
      ]);
      b.addEventListener('click', function () {
        if (!ok) return CK.toast(CK.t('cp.notEnough'));
        if (!confirm(CK.t('cp.confirmRedeem', { who: nameOf(k), item: r.name, n: r.cost }))) return;
        redeem(r, k);
        openShop();
      });
      grid.appendChild(b);
    });
    card.appendChild(grid);
    card.appendChild(CK.el('button', { type: 'button', class: 'btn btn-sm', text: CK.t('cp.back'), onclick: function () { openShop(); } }));
    openOverlay(card);
  }

  /* Leaderboard */
  var boardPeriod = 'week', boardWho = 's';
  function periodStart(p) {
    if (p === 'semester') return S().semester;
    var d = new Date();
    if (p === 'week') {
      var first = CK.lang === 'zh' ? 1 : 0; // Monday in China, Sunday in the US
      d.setDate(d.getDate() - ((d.getDay() - first + 7) % 7));
    } else {
      d.setDate(1);
    }
    return dkey(d);
  }
  function totals(start) {
    var c = C(), t = {};
    Object.keys(c.daily).forEach(function (day) {
      if (day < start) return;
      var row = c.daily[day];
      Object.keys(row).forEach(function (k) { t[k] = (t[k] || 0) + row[k]; });
    });
    return t;
  }
  function openBoard() {
    var card = dialog(CK.el('div', { class: 'cp-dtitle', text: CK.t('cp.boardTitle') }), 'wide board');
    var periods = CK.el('div', { class: 'seg' });
    ['week', 'month', 'semester'].forEach(function (p) {
      periods.appendChild(CK.el('button', { type: 'button', class: boardPeriod === p ? 'on' : '', text: CK.t('cp.p.' + p), onclick: function () { boardPeriod = p; openBoard(); } }));
    });
    var whoSeg = CK.el('div', { class: 'seg' });
    [['s', 'cp.mode.students'], ['g', 'cp.mode.groups']].forEach(function (w) {
      whoSeg.appendChild(CK.el('button', { type: 'button', class: boardWho === w[0] ? 'on' : '', text: CK.t(w[1]), onclick: function () { boardWho = w[0]; openBoard(); } }));
    });
    card.appendChild(CK.el('div', { class: 'cp-shop-tabs' }, [periods, whoSeg]));

    var start = periodStart(boardPeriod);
    var t = totals(start);
    var rows = boardWho === 's'
      ? students().map(function (n) { return { k: 's:' + n, name: n, icon: S().pets ? pet(n).face : '' }; })
      : C().groups.map(function (g) { return { k: 'g:' + g.id, name: g.name, icon: g.icon }; });
    rows.forEach(function (r) { r.pts = t[r.k] || 0; });
    rows.sort(function (a, b) { return b.pts - a.pts || a.name.localeCompare(b.name); });
    // Same points, same place
    rows.forEach(function (r, i) { r.rank = i && rows[i - 1].pts === r.pts ? rows[i - 1].rank : i + 1; });

    if (!rows.some(function (r) { return r.pts; })) {
      card.appendChild(CK.el('div', { class: 'cp-empty muted', text: CK.t('cp.boardEmpty') }));
    } else {
      var podium = CK.el('div', { class: 'cp-podium' });
      [1, 0, 2].forEach(function (i) {
        var r = rows[i];
        if (!r || r.pts <= 0) return podium.appendChild(CK.el('div', { class: 'cp-step empty' }));
        podium.appendChild(CK.el('div', { class: 'cp-step p' + r.rank }, [
          CK.el('span', { class: 'cp-medal', text: ['🥇', '🥈', '🥉'][r.rank - 1] || '' }),
          CK.el('span', { class: 'cp-step-icon', text: r.icon }),
          CK.el('span', { class: 'cp-step-name', text: r.name }),
          CK.el('b', { text: String(r.pts) }),
          CK.el('span', { class: 'cp-step-block', text: String(r.rank) })
        ]));
      });
      card.appendChild(podium);
      var list = CK.el('ol', { class: 'cp-ranks' });
      rows.slice(3).forEach(function (r) {
        list.appendChild(CK.el('li', {}, [
          CK.el('span', { class: 'cp-rank', text: String(r.rank) }),
          CK.el('span', { text: (r.icon ? r.icon + ' ' : '') + r.name }),
          CK.el('b', { text: String(r.pts) })
        ]));
      });
      card.appendChild(list);
    }
    card.appendChild(CK.el('div', { class: 'hint', text: CK.t('cp.boardHint', { d: start }) }));
    openOverlay(card);
  }

  /* ---------- panel ---------- */
  function renderBehaviors() {
    var c = C();
    var box = document.getElementById('behaviors');
    box.innerHTML = '';
    c.behaviors.forEach(function (b) {
      function field(attrs, onchange) {
        var i = CK.el('input', attrs);
        i.addEventListener('change', function () { onchange(i.value); save(); });
        return i;
      }
      box.appendChild(CK.el('div', { class: 'cp-brow' }, [
        field({ class: 'input cp-in-icon', value: b.icon, maxlength: '4', 'aria-label': CK.t('cp.icon') }, function (v) { b.icon = v.trim() || '⭐'; }),
        field({ class: 'input', value: b.label, maxlength: '30', 'aria-label': CK.t('cp.behaviorName') }, function (v) { b.label = v.trim() || b.label; }),
        field({ class: 'input cp-in-num' + (b.pts < 0 ? ' neg' : ''), type: 'number', min: '-20', max: '20', value: b.pts, 'aria-label': CK.t('cp.points') }, function (v) {
          b.pts = CK.clamp(Math.round(+v) || 1, -20, 20);
          renderBehaviors();
        }),
        CK.el('button', {
          type: 'button', class: 'icon-btn', 'aria-label': CK.t('cp.delete'), text: '✕',
          onclick: function () { c.behaviors = c.behaviors.filter(function (x) { return x !== b; }); save(); renderBehaviors(); }
        })
      ]));
    });
    box.appendChild(CK.el('div', { class: 'row-btns' }, [
      CK.el('button', { type: 'button', class: 'btn btn-sm', text: CK.t('cp.addPositive'), onclick: function () { c.behaviors.push({ id: uid(), icon: '⭐', label: CK.t('cp.newBehavior'), pts: 1 }); save(); renderBehaviors(); } }),
      CK.el('button', { type: 'button', class: 'btn btn-sm', text: CK.t('cp.addNegative'), onclick: function () { c.behaviors.push({ id: uid(), icon: '⚠️', label: CK.t('cp.newBehavior'), pts: -1 }); save(); renderBehaviors(); } })
    ]));
  }

  function renderGroupsEditor() {
    var c = C();
    var box = document.getElementById('groupsEditor');
    box.innerHTML = '';
    c.groups.forEach(function (g) {
      var name = CK.el('input', { class: 'input', value: g.name, maxlength: '30', 'aria-label': CK.t('cp.groupName') });
      name.addEventListener('change', function () { g.name = name.value.trim() || g.name; save(); renderBody(); });
      var icon = CK.el('input', { class: 'input cp-in-icon', value: g.icon, maxlength: '4', 'aria-label': CK.t('cp.icon') });
      icon.addEventListener('change', function () { g.icon = icon.value.trim() || '⭐'; save(); renderBody(); });
      box.appendChild(CK.el('div', { class: 'cp-brow', style: '--c:' + g.color }, [
        icon, name,
        CK.el('button', {
          type: 'button', class: 'icon-btn', 'aria-label': CK.t('cp.delete'), text: '✕',
          onclick: function () {
            if (!confirm(CK.t('cp.deleteGroup', { name: g.name }))) return;
            c.groups = c.groups.filter(function (x) { return x !== g; });
            save(); renderGroupsEditor(); renderBody();
          }
        })
      ]));
    });

    // Members: one dropdown per student
    var det = CK.el('details', { class: 'cp-members-edit' }, [CK.el('summary', { text: CK.t('cp.editMembers') })]);
    students().forEach(function (n) {
      var sel = CK.el('select', { class: 'input', 'aria-label': n });
      sel.appendChild(CK.el('option', { value: '', text: '—' }));
      var cur = c.groups.filter(function (g) { return g.members.indexOf(n) !== -1; })[0];
      c.groups.forEach(function (g) {
        var o = CK.el('option', { value: g.id, text: g.icon + ' ' + g.name });
        if (cur === g) o.selected = true;
        sel.appendChild(o);
      });
      sel.addEventListener('change', function () {
        c.groups.forEach(function (g) { g.members = g.members.filter(function (x) { return x !== n; }); });
        var g = groupById(sel.value);
        if (g) g.members.push(n);
        save(); renderBody();
      });
      det.appendChild(CK.el('label', { class: 'cp-mrow' }, [CK.el('span', { text: n }), sel]));
    });
    box.appendChild(det);

    box.appendChild(CK.el('div', { class: 'row-btns' }, [
      CK.el('button', {
        type: 'button', class: 'btn btn-sm', text: CK.t('cp.addGroup'),
        onclick: function () { c.groups.push(makeGroup(c.groups.length, [])); save(); renderGroupsEditor(); renderBody(); }
      }),
      CK.el('button', {
        type: 'button', class: 'btn btn-sm', text: CK.t('cp.fromGroupMaker'),
        onclick: function () {
          var last = CK.store.get('groups.last', null);
          if (!last || last.classId !== Roster.active().id) return CK.toast(CK.t('cp.noGroupMaker'));
          // Keep existing groups (and their points) in order; only members change.
          last.groups.forEach(function (m, i) {
            if (c.groups[i]) c.groups[i].members = m.slice();
            else c.groups.push(makeGroup(i, m.slice()));
          });
          c.groups.slice(last.groups.length).forEach(function (g) { g.members = []; });
          save(); renderGroupsEditor(); renderBody();
          CK.toast(CK.t('cp.copiedGroups'));
        }
      })
    ]));
    box.appendChild(CK.el('div', { class: 'hint', text: CK.t('cp.groupsHint') }));
  }

  function renderHistory() {
    var c = C();
    var box = document.getElementById('history');
    box.innerHTML = '';
    if (!c.log.length) {
      box.appendChild(CK.el('div', { class: 'hint', text: CK.t('cp.noHistory') }));
      return;
    }
    c.log.slice(0, 30).forEach(function (e) {
      var d = new Date(e.t);
      box.appendChild(CK.el('div', { class: 'cp-hrow' }, [
        CK.el('span', { class: 'cp-htime muted', text: (d.getMonth() + 1) + '/' + d.getDate() + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) }),
        CK.el('span', { class: 'cp-htext', text: (e.k === 'r' ? '🛒 ' : '') + who(e.keys) + ' · ' + (e.icon || '') + ' ' + e.label }),
        CK.el('b', { class: e.pts < 0 ? 'neg' : 'pos', text: fmt(e.pts) }),
        CK.el('button', { type: 'button', class: 'btn btn-sm', text: CK.t('cp.undo'), onclick: function () { undo(e); } })
      ]));
    });
  }

  /* ---------- data: CSV, backup, reset ---------- */
  function download(name, text, type) {
    var url = URL.createObjectURL(new Blob([text], { type: type }));
    var a = CK.el('a', { href: url, download: name });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }
  function csvCell(v) {
    if (typeof v === 'number') return String(v); // keep -3 a number in Excel
    v = String(v);
    if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; // stop spreadsheet formulas
    return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  }
  function exportCsv() {
    var c = C();
    var w = totals(periodStart('week')), m = totals(periodStart('month')), s = totals(periodStart('semester'));
    var rows = [[CK.t('cp.csv.name'), CK.t('cp.csv.group'), CK.t('cp.csv.balance'), CK.t('cp.p.week'), CK.t('cp.p.month'), CK.t('cp.p.semester'), CK.t('cp.csv.lifetime')]];
    students().forEach(function (n) {
      var k = 's:' + n;
      var g = c.groups.filter(function (x) { return x.members.indexOf(n) !== -1; })[0];
      rows.push([n, g ? g.name : '', bal(k), w[k] || 0, m[k] || 0, s[k] || 0, c.earned[k] || 0]);
    });
    c.groups.forEach(function (g) {
      var k = 'g:' + g.id;
      rows.push([g.icon + ' ' + g.name, CK.t('cp.csv.isGroup'), bal(k), w[k] || 0, m[k] || 0, s[k] || 0, c.earned[k] || 0]);
    });
    var text = '﻿' + rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n');
    download('class-points-' + dkey(new Date()) + '.csv', text, 'text/csv;charset=utf-8');
  }
  function exportJson() {
    var data = { type: 'classkit-points', v: 1, exported: new Date().toISOString(), rosters: CK.store.get('rosters', null), points: db };
    download('classkit-points-' + dkey(new Date()) + '.json', JSON.stringify(data), 'application/json');
    CK.toast(CK.t('cp.exported'));
  }
  function importJson(file) {
    var fr = new FileReader();
    fr.onload = function () {
      var data = null;
      try { data = JSON.parse(fr.result); } catch (e) {}
      if (!data || data.type !== 'classkit-points' || !data.points || !data.points.classes) return CK.toast(CK.t('cp.badFile'));
      if (!confirm(CK.t('cp.importConfirm'))) return;
      if (data.rosters && data.rosters.classes) CK.store.set('rosters', data.rosters);
      try {
        localStorage.setItem(KEY, JSON.stringify(data.points));
      } catch (e) {
        return CK.toast(CK.t('cp.saveFailed'));
      }
      location.reload();
    };
    fr.readAsText(file);
  }
  function resetClass() {
    if (!confirm(CK.t('cp.resetConfirm', { name: Roster.active().name }))) return;
    var c = C();
    c.balances = {}; c.earned = {}; c.daily = {}; c.log = [];
    c.rewards.forEach(function (r) { if (r.stock != null && r.stock < 0) r.stock = 0; });
    save();
    renderAll();
  }

  /* ---------- wiring ---------- */
  function renderAll() {
    if (selecting) setSelecting(false);
    closeOverlay();
    renderBody();
    renderBehaviors();
    renderGroupsEditor();
    renderHistory();
  }

  document.addEventListener('DOMContentLoaded', function () {
    Roster.init();
    db = load();
    tidy();
    stage = document.getElementById('stage');
    body = document.getElementById('body');
    overlay = document.getElementById('overlay');

    UI.stageBg(document.getElementById('bgPicker'), stage, 'points');
    UI.seg(document.getElementById('modeSeg'), 'points.mode', 'students', function (v) { mode = v; if (body) renderBody(); });
    UI.seg(document.getElementById('sortSeg'), 'points.sort', 'order', function (v) { sort = v; if (body) renderBody(); });

    function bindCheck(id, prop) {
      var el = document.getElementById(id);
      el.checked = !!S()[prop];
      el.addEventListener('change', function () { S()[prop] = el.checked; save(); renderBody(); });
    }
    bindCheck('petsChk', 'pets');
    bindCheck('jarChk', 'jar');
    bindCheck('soundChk', 'sound');
    var sem = document.getElementById('semDate');
    sem.value = S().semester;
    sem.addEventListener('change', function () {
      if (/^\d{4}-\d{2}-\d{2}$/.test(sem.value)) { S().semester = sem.value; save(); }
      else sem.value = S().semester;
    });

    document.getElementById('selectBtn').addEventListener('click', function () { setSelecting(!selecting); });
    document.getElementById('selAll').addEventListener('click', function () {
      Roster.present().forEach(function (n) { selected['s:' + n] = 1; });
      renderBody(); syncSel();
    });
    document.getElementById('selNone').addEventListener('click', function () { selected = {}; renderBody(); syncSel(); });
    document.getElementById('selGive').addEventListener('click', function () {
      var keys = Object.keys(selected);
      if (!keys.length) return CK.toast(CK.t('cp.pickFirst'));
      openAward(keys);
    });
    document.getElementById('everyoneBtn').addEventListener('click', function () {
      var keys = mode === 'groups'
        ? C().groups.map(function (g) { return 'g:' + g.id; })
        : Roster.present().map(function (n) { return 's:' + n; });
      if (!keys.length) return CK.toast(CK.t(mode === 'groups' ? 'cp.noGroups' : 'cp.noStudents'));
      openAward(keys);
    });
    document.getElementById('shopBtn').addEventListener('click', function () { openShop(); });
    document.getElementById('boardBtn').addEventListener('click', openBoard);

    overlay.addEventListener('click', function (e) { if (e.target === overlay) closeOverlay(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !overlay.hidden) closeOverlay(); });
    CK.onKey('s', function () { overlay.hidden ? openShop() : closeOverlay(); });
    CK.onKey('l', function () { overlay.hidden ? openBoard() : closeOverlay(); });
    CK.onKey('u', function () {
      var e = C().log[0];
      if (!e) return CK.toast(CK.t('cp.noHistory'));
      if (confirm(CK.t('cp.undoConfirm', { what: who(e.keys) + ' ' + fmt(e.pts) + ' (' + e.label + ')' }))) undo(e);
    });

    document.getElementById('csvBtn').addEventListener('click', exportCsv);
    document.getElementById('exportBtn').addEventListener('click', exportJson);
    var file = document.getElementById('importFile');
    file.addEventListener('change', function () { if (file.files[0]) importJson(file.files[0]); file.value = ''; });
    document.getElementById('resetBtn').addEventListener('click', resetClass);

    Roster.renderEditor(document.getElementById('roster'));
    Roster.onChange(function () { tidy(); renderAll(); schedulePush(); });
    document.addEventListener('ck:lang', function () { renderAll(); renderSync(); });
    window.addEventListener('storage', function (e) {
      // Another tab changed the points: reload our copy so we never overwrite it with old data.
      if (e.key === KEY) { db = load(); renderAll(); }
      if (e.key === SYNC_KEY) sync.meta = loadMeta();
      if (e.key === 'ck.rosters') Roster.reload(); // e.g. names changed in Name Picker
    });
    renderAll();
    initSync();
  });
})();
