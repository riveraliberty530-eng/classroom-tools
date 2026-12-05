/* Image workbench page (/workbench). Plain script (no modules).
   Server error texts are shown as they are; everything else comes from CK.t(). */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var t = function (k, v) { return CK.t(k, v); };
  var state = { model: 'basic', mode: 'text', file: null, blobUrl: null, busy: false };
  var info = null;
  var status = null; // { kind, key, vars, text } so a language switch can redraw it

  // Per-viewer convenience only (guide open/closed). Wrapped: private mode can block storage.
  function store(k, v) {
    try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; }
  }

  /* ---------- guide: open the first time, then remember ---------- */
  var guide = $('guide');
  guide.open = store('wb-guide') !== '0';
  guide.addEventListener('toggle', function () { store('wb-guide', guide.open ? '1' : '0'); });

  /* ---------- status line in the result column ---------- */
  function drawStatus() {
    var el = $('status');
    if (!status) { el.className = 'hidden'; el.textContent = ''; el.removeAttribute('aria-busy'); return; }
    var text = status.key ? t(status.key, status.vars) : status.text;
    el.textContent = '';
    if (status.kind === 'busy') {
      el.className = 'wb-busy';
      var sp = document.createElement('span');
      sp.className = 'spinner';
      sp.setAttribute('aria-hidden', 'true');
      var tx = document.createElement('span');
      tx.textContent = text;
      el.appendChild(sp);
      el.appendChild(tx);
    } else {
      el.className = 'notice' + (status.kind === 'err' ? ' is-error' : status.kind === 'ok' ? ' is-ok' : '');
      el.textContent = text;
    }
    el.setAttribute('role', status.kind === 'err' ? 'alert' : 'status');
  }
  function setStatus(kind, key, vars) { status = key ? { kind: kind, key: key, vars: vars } : null; drawStatus(); updateEmpty(); }
  function setStatusRaw(kind, text) { status = { kind: kind, text: text }; drawStatus(); updateEmpty(); }
  function updateEmpty() {
    var hasResult = !$('result').classList.contains('hidden');
    $('resultEmpty').classList.toggle('hidden', hasResult || !!status);
    $('result').closest('.wb-out').setAttribute('aria-busy', String(state.busy));
  }

  /* ---------- model + mode ---------- */
  function setModel(m) {
    state.model = m;
    $('m-basic').setAttribute('aria-pressed', String(m === 'basic'));
    $('m-pro').setAttribute('aria-pressed', String(m === 'pro'));
    // The Pro model uses a fixed automatic size, so the ratio picker does not apply.
    $('aspect').disabled = m === 'pro';
    $('aspectNote').textContent = m === 'pro' ? t('wb.aspect.proNote') : '';
    $('modelHint').textContent = t(m === 'pro' ? 'wb.model.hintPro' : 'wb.model.hintBasic');
    render();
  }
  function setMode(m) {
    state.mode = m;
    $('x-text').setAttribute('aria-pressed', String(m === 'text'));
    $('x-image').setAttribute('aria-pressed', String(m === 'image'));
    $('uploadRow').classList.toggle('hidden', m !== 'image');
  }
  $('m-basic').onclick = function () { setModel('basic'); };
  $('m-pro').onclick = function () { setModel('pro'); };
  $('x-text').onclick = function () { setMode('text'); };
  $('x-image').onclick = function () { setMode('image'); };

  /* ---------- prompt counter + examples ---------- */
  $('prompt').oninput = function () { $('count').textContent = this.value.length; };
  Array.prototype.forEach.call(document.querySelectorAll('[data-ex]'), function (b) {
    b.onclick = function () {
      $('prompt').value = t(b.getAttribute('data-ex'));
      $('count').textContent = $('prompt').value.length;
      $('prompt').focus();
    };
  });

  /* ---------- reference image: checked in the browser first, then sent as a data URL ---------- */
  $('file').onchange = function () {
    var f = this.files && this.files[0];
    state.file = null;
    $('preview').classList.add('hidden');
    if (!f) return;
    if (['image/png', 'image/jpeg', 'image/webp'].indexOf(f.type) < 0) { setStatus('err', 'wb.err.fileType'); this.value = ''; return; }
    if (f.size > 6 * 1024 * 1024) { setStatus('err', 'wb.err.fileSize'); this.value = ''; return; }
    var reader = new FileReader();
    reader.onload = function () {
      state.file = reader.result;
      $('preview').src = reader.result;
      $('preview').classList.remove('hidden');
      setStatus('', '');
    };
    reader.readAsDataURL(f);
  };

  /* ---------- what the generate area shows ---------- */
  // Price of one image with the chosen model, e.g. "0.1" (from the server).
  function price() { return info && info.prices ? info.prices[state.model] : null; }

  function prices() {
    if (!info || !info.prices) return;
    Array.prototype.forEach.call(document.querySelectorAll('.price-basic'), function (el) { el.textContent = info.prices.basic; });
    Array.prototype.forEach.call(document.querySelectorAll('.price-pro'), function (el) { el.textContent = info.prices.pro; });
  }

  function notice(html) {
    var box = $('genNotice');
    box.textContent = '';
    if (!html) { box.classList.add('hidden'); return; }
    box.classList.remove('hidden');
    var wrap = document.createElement('div');
    var p = document.createElement('span');
    p.textContent = html.text;
    wrap.appendChild(p);
    var actions = document.createElement('div');
    actions.className = 'notice-actions';
    html.actions.forEach(function (a) {
      var el;
      if (a.href) { el = document.createElement('a'); el.href = a.href; el.className = 'btn btn-sm'; }
      else { el = document.createElement('button'); el.type = 'button'; el.className = 'btn btn-sm'; el.onclick = a.onclick; }
      el.textContent = a.text;
      actions.appendChild(el);
    });
    wrap.appendChild(actions);
    box.appendChild(wrap);
  }

  function render() {
    prices();
    var go = $('go');
    var quota = $('quota');
    var who = $('who');
    var p = price();
    who.textContent = '';
    $('modelHint').textContent = t(state.model === 'pro' ? 'wb.model.hintPro' : 'wb.model.hintBasic');
    $('aspectNote').textContent = state.model === 'pro' ? t('wb.aspect.proNote') : '';
    go.textContent = t('wb.go') + (p && info && !info.admin ? (CK.lang === 'zh' ? '' : ' ') + t('wb.go.cost', { p: p }) : '');
    notice(null);
    $('genGate').classList.add('hidden');
    go.classList.remove('hidden');
    quota.classList.remove('hidden');
    if (!info) { go.disabled = true; quota.textContent = ''; quota.classList.add('hidden'); return; }
    if (info.admin) {
      who.textContent = t('wb.who.admin');
      quota.classList.add('hidden');
      go.disabled = state.busy;
      return;
    }
    if (!info.loggedIn) {
      // Logged out: the form can still be filled in, but the button is replaced by the sign-in card.
      $('genGate').classList.remove('hidden');
      go.classList.add('hidden');
      quota.classList.add('hidden');
      return;
    }
    who.textContent = t(info.pro ? 'wb.who.loggedPro' : 'wb.who.loggedFree');
    quota.textContent = t('wb.quota', { n: info.balance });
    quota.classList.toggle('is-low', p != null && Number(info.balance) < Number(p));
    var blocked = false;
    if (state.model === 'pro' && !info.pro) {
      blocked = true;
      notice({ text: t('gate.pro.wbModel'), actions: [{ text: t('gate.learnPro'), href: '/account#plan' }] });
    } else if (p != null && Number(info.balance) < Number(p)) {
      blocked = true;
      notice({
        text: t('gate.credits.title') + ': ' + t('gate.credits.wb', { balance: info.balance, price: p }),
        actions: [
          { text: t('gate.credits.invite'), href: '/account#invite' },
          { text: t('gate.credits.refresh'), onclick: function () { loadInfo(); } }
        ]
      });
    }
    go.disabled = blocked || state.busy;
    if (blocked) go.setAttribute('aria-describedby', 'genNotice'); else go.removeAttribute('aria-describedby');
  }

  function loadInfo() {
    return fetch('/api/workbench/info', { cache: 'no-store', credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (j) {
      info = j;
      render();
      if (j.models && j.models.basic && !j.models.basic.available) setStatus('err', 'wb.err.basicDown');
    }).catch(function () { setStatus('err', 'wb.err.offline'); });
  }

  /* ---------- generate: exactly one request per click, no automatic retry ---------- */
  $('go').onclick = function () {
    var prompt = $('prompt').value.trim();
    if (!prompt) { setStatus('err', 'wb.err.noPrompt'); $('prompt').focus(); return; }
    if (state.mode === 'image' && !state.file) { setStatus('err', 'wb.err.needImage'); return; }
    if (info && !info.loggedIn && !info.admin) { setStatus('err', 'wb.err.needLogin'); return; }

    var btn = $('go');
    state.busy = true;
    btn.disabled = true;
    setStatus('busy', 'wb.status.generating');
    $('result').classList.add('hidden');

    var body = { model: state.model, mode: state.mode, prompt: prompt, aspect: $('aspect').value };
    if (state.mode === 'image') body.image = state.file;

    fetch('/api/workbench/generate', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, status: r.status, j: j }; }); })
      .then(function (x) {
        if (!x.ok) {
          if (x.status === 401) { setStatus('err', 'gate.expired'); CK.account.refresh(); }
          else setStatusRaw('err', x.j.error || t('wb.err.failed'));
          if (x.status === 401 || x.status === 402 || x.status === 502) loadInfo(); // refresh login state / balance
          return;
        }
        // A Blob link instead of a long data: link, so big images download in every browser
        // (Chrome refuses links longer than 2 MB).
        var b64 = x.j.image.slice(x.j.image.indexOf(',') + 1);
        var bin = atob(b64), bytes = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        if (state.blobUrl) URL.revokeObjectURL(state.blobUrl);
        state.blobUrl = URL.createObjectURL(new Blob([bytes], { type: x.j.mime }));
        $('out').src = state.blobUrl;
        $('dl').href = state.blobUrl;
        var ext = { 'image/jpeg': 'jpg', 'image/webp': 'webp' }[x.j.mime] || 'png';
        $('dl').download = 'classkit-' + x.j.model + '-' + Date.now() + '.' + ext;
        $('result').classList.remove('hidden');
        var paid = x.j.cost && x.j.cost !== '0';
        if (paid) setStatus('ok', 'wb.status.doneCost', { cost: x.j.cost }); else setStatus('ok', 'wb.status.done');
        if (info && x.j.balance != null) {
          info.balance = x.j.balance;
          CK.account.update({ credits: x.j.balance }); // keep the top bar in step
        }
      })
      .catch(function () { setStatus('err', 'wb.err.network'); })
      .then(function () { state.busy = false; render(); updateEmpty(); });
  };

  /* ---------- start ---------- */
  document.addEventListener('ck:lang', function () { drawStatus(); render(); });
  setMode('text');
  setModel('basic');
  updateEmpty();
  loadInfo();
})();
