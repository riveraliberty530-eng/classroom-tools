/* My account page (/account): log in, sign up, reset password, and the member overview.
   Plain script (no modules). All text comes from CK.t(); server error texts are shown as they are. */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var t = function (k, v) { return CK.t(k, v); };
  var pending = {}; // purpose -> seconds left (cooldown shown on the button)
  var msgs = {};    // where -> { kind, key, vars, text }, kept so a language switch can redraw them
  var member = null; // last member data shown
  var showing = 'loading';

  /* ---------- messages (.notice) ---------- */
  function drawMsg(where) {
    var el = $(where);
    var m = msgs[where];
    if (!m || (!m.key && !m.text)) {
      el.textContent = '';
      el.className = 'hidden';
      el.removeAttribute('role');
      return;
    }
    el.textContent = m.key ? t(m.key, m.vars) : m.text;
    el.className = 'notice' + (m.kind === 'err' ? ' is-error' : m.kind === 'ok' ? ' is-ok' : m.kind === 'warn' ? ' is-warn' : '');
    el.setAttribute('role', m.kind === 'err' ? 'alert' : 'status');
  }
  /** show(where, kind, key, vars) for our own texts; showRaw(where, kind, text) for server texts. */
  function show(where, kind, key, vars) { msgs[where] = { kind: kind, key: key, vars: vars }; drawMsg(where); }
  function showRaw(where, kind, text) { msgs[where] = { kind: kind, text: text }; drawMsg(where); }
  function clearMsg(where) { delete msgs[where]; drawMsg(where); }

  function fieldError(id, key) {
    var input = $(id);
    var box = $('e-' + id);
    if (box) box.textContent = key ? t(key) : '';
    if (input) {
      if (key) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
    }
  }

  function busy(btn, on) {
    if (!btn) return;
    btn.disabled = on;
    if (on) btn.setAttribute('aria-busy', 'true'); else btn.removeAttribute('aria-busy');
    var sp = btn.querySelector('.spinner');
    if (on && !sp) {
      sp = document.createElement('span');
      sp.className = 'spinner';
      sp.setAttribute('aria-hidden', 'true');
      btn.insertBefore(sp, btn.firstChild);
    } else if (!on && sp) sp.remove();
  }

  function api(method, url, obj, retried) {
    var opts = { method: method, cache: 'no-store', credentials: 'same-origin', headers: {} };
    if (obj) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(obj); }
    return fetch(url, opts).then(function (r) {
      // 503 = many people are logging in right now and nothing was done: try once more by itself.
      if (r.status === 503 && r.headers.get('retry-after') && !retried) {
        show('guestMsg', '', 'acct.busy');
        return new Promise(function (ok) { setTimeout(ok, 3000); }).then(function () { return api(method, url, obj, true); });
      }
      if (r.status === 204) return { ok: true, status: 204, j: null };
      return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, status: r.status, j: j }; });
    });
  }
  function errorText(x) { return (x.j && x.j.error) || t('acct.err.generic'); }
  function netFail(btn, where) {
    return function () { busy(btn, false); show(where || 'guestMsg', 'err', 'common.networkError'); };
  }

  /* ---------- which view ---------- */
  function setView(name) {
    showing = name;
    $('acctLoading').classList.toggle('hidden', name !== 'loading');
    $('acctLoadFail').classList.toggle('hidden', name !== 'fail');
    $('guest').classList.toggle('hidden', name !== 'guest');
    $('member').classList.toggle('hidden', name !== 'member');
    $('main').classList.toggle('is-member', name === 'member');
    // The subtitle only helps people who are not logged in.
    $('acctLead').classList.toggle('hidden', name === 'member');
    drawNextHint();
  }

  /* ---------- tabs (login / register; "forgot password" is a link) ---------- */
  function tab(name) {
    var isTab = name === 'login' || name === 'register';
    ['login', 'register'].forEach(function (n) {
      var b = $('tab-' + n);
      b.setAttribute('aria-selected', String(n === name));
      b.setAttribute('tabindex', n === name ? '0' : '-1');
    });
    $('acctTabs').classList.toggle('hidden', !isTab);
    $('loginForm').classList.toggle('hidden', name !== 'login');
    $('regForm').classList.toggle('hidden', name !== 'register');
    $('resetForm').classList.toggle('hidden', name !== 'reset');
    clearMsg('guestMsg');
  }
  Array.prototype.forEach.call(document.querySelectorAll('[data-tab]'), function (b) {
    b.onclick = function () { tab(b.getAttribute('data-tab')); };
    b.onkeydown = function (e) {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      var other = $(b.getAttribute('data-tab') === 'login' ? 'tab-register' : 'tab-login');
      tab(other.getAttribute('data-tab'));
      other.focus();
      e.preventDefault();
    };
  });
  $('forgotLink').onclick = function (e) { e.preventDefault(); tab('reset'); $('p-email').focus(); };
  $('resetBack').onclick = function () { tab('login'); $('l-email').focus(); };

  /* ---------- send-code buttons with a 60-second cooldown (the server enforces it too) ---------- */
  Array.prototype.forEach.call(document.querySelectorAll('[data-send]'), function (b) {
    b.onclick = function () {
      var purpose = b.getAttribute('data-send');
      var inputId = purpose === 'register' ? 'r-email' : 'p-email';
      var email = $(inputId).value.trim();
      fieldError(inputId, '');
      if (!email) { fieldError(inputId, 'acct.err.email'); $(inputId).focus(); return; }
      var url = purpose === 'register' ? '/api/account/register/send-code' : '/api/account/reset/send-code';
      busy(b, true);
      api('POST', url, { email: email }).then(function (x) {
        busy(b, false);
        if (!x.ok) { showRaw('guestMsg', 'err', errorText(x)); return; }
        show('guestMsg', 'ok', 'acct.code.sent');
        b.disabled = true;
        pending[purpose] = 60;
        var timer = setInterval(function () {
          pending[purpose]--;
          drawSend(b, purpose);
          if (pending[purpose] <= 0) { clearInterval(timer); b.disabled = false; }
        }, 1000);
        drawSend(b, purpose);
      }, function () { busy(b, false); show('guestMsg', 'err', 'common.networkError'); });
    };
  });
  function drawSend(b, purpose) {
    b.textContent = pending[purpose] > 0 ? t('acct.code.wait', { n: pending[purpose] }) : t('acct.code.send');
  }

  /* ---------- "go back to where you came from" (?next=...) ---------- */
  // Only our own pages from CK.safeNext are allowed, so ?next=https://evil.example goes nowhere.
  var next = (function () {
    try { return CK.safeNext(new URLSearchParams(location.search).get('next')); } catch (e) { return null; }
  })();
  function nextName() { return t(CK.nextNameKey(next)); }
  function drawNextHint() {
    var el = $('nextHint');
    if (!next || showing === 'loading' || showing === 'fail') { el.className = 'notice hidden'; el.textContent = ''; return; }
    el.textContent = '';
    el.className = 'notice';
    var vars = { page: nextName() };
    var a = document.createElement('a');
    a.href = next;
    if (showing === 'member') {
      a.className = 'btn btn-primary';
      a.textContent = t('acct.next.after', vars);
      el.appendChild(a);
    } else {
      var span = document.createElement('span');
      span.textContent = t('acct.next.before', vars) + ' ';
      a.textContent = t('acct.next.back', vars);
      el.appendChild(span);
      el.appendChild(a);
    }
  }
  function goNext() { if (next) location.href = next; }

  // Invite link: /account?ref=CODE opens the register tab and sends the code with the registration.
  var refCode = (function () {
    try {
      var c = (new URLSearchParams(location.search).get('ref') || '').trim().toUpperCase();
      return /^[A-Z0-9]{6,12}$/.test(c) ? c : '';
    } catch (e) { return ''; }
  })();

  /* ---------- login / register / reset ---------- */
  $('loginForm').onsubmit = function (e) {
    e.preventDefault();
    var btn = this.querySelector('button[type="submit"]');
    busy(btn, true);
    api('POST', '/api/account/login', { email: $('l-email').value, password: $('l-pass').value }).then(function (x) {
      busy(btn, false);
      if (!x.ok) { showRaw('guestMsg', 'err', errorText(x)); return; }
      $('l-pass').value = '';
      showMember(x.j);
      CK.account.refresh();
      goNext();
    }, netFail(btn));
  };

  $('regForm').onsubmit = function (e) {
    e.preventDefault();
    fieldError('r-agree', '');
    if (!$('r-agree').checked) { fieldError('r-agree', 'acct.err.agree'); $('r-agree').focus(); return; }
    var btn = this.querySelector('button[type="submit"]');
    busy(btn, true);
    api('POST', '/api/account/register', {
      email: $('r-email').value, code: $('r-code').value, countryCode: $('r-cc').value,
      phone: $('r-phone').value, password: $('r-pass').value, agree: true, ref: refCode || undefined
    }).then(function (x) {
      busy(btn, false);
      if (!x.ok) { showRaw('guestMsg', 'err', errorText(x)); return; }
      $('r-pass').value = '';
      showMember(x.j);
      CK.account.refresh();
      // What the new account got: the welcome credits (if any) and the invite result (if it came from an invite link).
      var lines = [];
      var hasCredits = Number(x.j.credits) > 0;
      lines.push(hasCredits ? ['acct.reg.welcome', { n: x.j.credits }] : ['acct.reg.done']);
      var refKey = { rewarded: 'acct.ref.rewarded', limit: 'acct.ref.limit', invalid: 'acct.ref.invalid' }[x.j.referral];
      if (refKey) lines.push([refKey]);
      memberNotice(lines, x.j.referral === 'limit' || x.j.referral === 'invalid' ? '' : 'ok');
      if (next) setTimeout(goNext, 2500); // let them read it first
    }, netFail(btn));
  };
  // A member message made of one or two of our own texts (re-drawn when the language changes).
  var memberLines = null;
  function memberNotice(lines, kind) {
    memberLines = { lines: lines, kind: kind || 'ok' };
    drawMemberNotice();
  }
  function drawMemberNotice() {
    var el = $('memberMsg');
    if (!memberLines) return;
    el.textContent = memberLines.lines.map(function (l) { return t(l[0], l[1]); }).join(' ');
    el.className = 'notice is-ok';
    if (memberLines.kind !== 'ok') el.className = 'notice';
  }

  $('resetForm').onsubmit = function (e) {
    e.preventDefault();
    var btn = this.querySelector('button[type="submit"]');
    busy(btn, true);
    api('POST', '/api/account/reset', { email: $('p-email').value, code: $('p-code').value, password: $('p-pass').value }).then(function (x) {
      busy(btn, false);
      if (!x.ok) { showRaw('guestMsg', 'err', errorText(x)); return; }
      $('p-pass').value = '';
      tab('login');
      show('guestMsg', 'ok', 'acct.reset.done');
    }, netFail(btn));
  };

  /* ---------- member view ---------- */
  function dateText(ms) { return new Date(ms).toLocaleDateString(CK.lang === 'zh' ? 'zh-CN' : 'en-US'); }

  function showCredits(balance) {
    $('m-credits').textContent = balance;
    $('d-credits').textContent = Number(balance) > 0 ? t('acct.del.credits', { n: balance }) : '';
    var low = $('creditLow');
    low.classList.toggle('hidden', Number(balance) > 0);
    low.textContent = t('acct.credits.low', { balance: balance });
    if (member) member.credits = balance;
  }

  /* One spot for the Pro upgrade action. Online payment does not exist yet, so this shows a "coming soon"
     button. When a payment system is added, replace the button below with the real link,
     e.g. <a class="btn btn-primary" href="PAYMENT_URL">...</a>, and keep the rest of the page as it is. */
  function renderProUpgrade(u) {
    var box = $('proUpgrade');
    box.textContent = '';
    $('proHint').textContent = '';
    if (u && u.plan === 'pro') return;
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn btn-primary';
    b.setAttribute('aria-disabled', 'true');
    b.textContent = t('acct.plan.online');
    b.onclick = function () { CK.toast(t('acct.plan.soonNote')); };
    box.appendChild(b);
    $('proHint').textContent = t('acct.plan.hintFree');
  }

  function showMember(u) {
    member = u;
    setView('member');
    drawMember();
    loadLedger();
    loadReferral();
  }
  function drawMember() {
    var u = member;
    if (!u) return;
    var pro = u.plan === 'pro';
    $('m-email').textContent = u.email; // this is the teacher's own page: the full address is fine here
    $('m-phone').textContent = u.phone || t('acct.m.phoneNone');
    $('planBadge').textContent = t(pro ? 'acct.m.plan.pro' : 'acct.m.plan.free');
    $('planPro').classList.toggle('hidden', !pro);
    $('sgBadge').classList.toggle('hidden', pro);
    $('m-pro').textContent = pro ? t('acct.plan.until', { date: dateText(u.proUntil) }) : t('acct.plan.none');
    showCredits(u.credits);
    renderProUpgrade(u);
    drawMemberNotice();
    drawLedger();
    drawReferral();
  }

  var ledger = null;
  function loadLedger() {
    api('GET', '/api/account/credits').then(function (x) {
      if (!x.ok) return;
      ledger = x.j;
      showCredits(x.j.balance);
      CK.account.update({ credits: x.j.balance });
      drawLedger();
    }, function () { /* offline: keep what is shown */ });
  }
  function drawLedger() {
    var body = $('ledger');
    body.textContent = '';
    var rows = ledger ? ledger.history : [];
    rows.forEach(function (h) {
      var tr = document.createElement('tr');
      var neg = h.delta.charAt(0) === '-';
      var kindKey = 'acct.kind.' + h.kind;
      var kindText = t(kindKey) === kindKey ? h.kind : t(kindKey);
      [new Date(h.ts).toLocaleString(CK.lang === 'zh' ? 'zh-CN' : 'en-US'), kindText, (neg ? '' : '+') + h.delta, h.balance].forEach(function (v, i) {
        var td = document.createElement('td');
        td.textContent = v;
        if (i >= 2) td.className = 'num' + (i === 2 ? (neg ? ' neg' : ' pos') : '');
        tr.appendChild(td);
      });
      body.appendChild(tr);
    });
    $('ledgerEmpty').classList.toggle('hidden', rows.length > 0);
  }

  var referral = null;
  function loadReferral() {
    api('GET', '/api/account/referral').then(function (x) {
      if (!x.ok) return;
      referral = x.j;
      $('inviteLink').value = location.origin + x.j.link;
      drawReferral();
    }, function () {});
  }
  function drawReferral() {
    if (!referral) return;
    var r = referral, rules = r.rules;
    $('inviteRules').textContent = t('acct.invite.rules', {
      inviter: rules.inviterReward, invitee: rules.inviteeReward, pct: rules.rebatePercent, limit: rules.monthlyLimit
    });
    $('inviteStats').textContent = t('acct.invite.stats', { invited: r.invited, rewarded: r.rewarded, earned: r.earned });
  }
  $('copyInvite').onclick = function () {
    var input = $('inviteLink');
    var btn = $('copyInvite');
    var done = function () {
      btn.textContent = t('common.copied');
      setTimeout(function () { btn.textContent = t('common.copy'); }, 2000);
    };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(input.value).then(done, function () { input.select(); });
    else { input.select(); try { if (document.execCommand('copy')) done(); } catch (e) {} }
  };

  /* ---------- log out / delete ---------- */
  function toGuest() {
    member = null;
    ledger = null;
    referral = null;
    memberLines = null;
    $('memberMsg').className = 'notice is-ok hidden';
    setView('guest');
    tab('login');
  }
  $('logout').onclick = function () {
    api('POST', '/api/account/logout').then(function () {
      toGuest();
      CK.account.refresh();
    }, function () { CK.toast(t('nav.logoutFailed'), { kind: 'error' }); });
  };

  $('deleteBtn').onclick = function () {
    clearMsg('deleteMsg');
    if (!$('d-confirm').checked) { show('deleteMsg', 'err', 'acct.del.needConfirm'); return; }
    var btn = $('deleteBtn');
    busy(btn, true);
    api('POST', '/api/account/delete', { password: $('d-pass').value, confirm: true }).then(function (x) {
      busy(btn, false);
      $('d-pass').value = '';
      if (!x.ok) { showRaw('deleteMsg', 'err', errorText(x)); return; }
      $('d-confirm').checked = false;
      toGuest();
      show('guestMsg', 'ok', 'acct.del.done');
      CK.account.refresh();
    }, netFail(btn, 'deleteMsg'));
  };

  /* ---------- start ---------- */
  document.addEventListener('ck:lang', function () {
    Object.keys(msgs).forEach(drawMsg);
    drawNextHint();
    Array.prototype.forEach.call(document.querySelectorAll('[data-send]'), function (b) { drawSend(b, b.getAttribute('data-send')); });
    if (member) drawMember();
    var inv = $('copyInvite');
    inv.textContent = t('common.copy');
  });

  function start() {
    setView('loading');
    var done = false;
    var slow = setTimeout(function () { if (!done) setView('fail'); }, 10000);
    $('acctRetry').onclick = function () { location.reload(); };
    var ready = CK.account.ready || Promise.resolve();
    ready.then(function () {
      done = true;
      clearTimeout(slow);
      if (CK.account.state === 'member' && CK.account.user) {
        showMember(CK.account.user);
      } else {
        setView('guest');
        if (location.hash === '#register' || refCode) tab('register'); else tab('login');
        if (refCode) {
          $('refHint').textContent = t('acct.ref.invited');
          $('refHint').classList.remove('hidden');
        }
      }
      // Open the section a link like /account#credits points to (the sections only exist once shown).
      if (CK.account.state === 'member' && location.hash) {
        var target = document.getElementById(location.hash.slice(1));
        if (target && target.scrollIntoView) target.scrollIntoView();
      }
    });
  }
  document.addEventListener('ck:lang', function () {
    if (refCode && !$('refHint').classList.contains('hidden')) $('refHint').textContent = t('acct.ref.invited');
  });
  start();
})();
