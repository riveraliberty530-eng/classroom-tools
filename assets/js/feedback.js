/* "Feedback" button + dialog: teachers can report a problem or send a suggestion.
   - Online (CK_CONFIG.feedbackEndpoint set): sent to our server.
   - Offline version: the message can be copied (or emailed, if CK_CONFIG.feedbackEmail is set). */
(function () {
  'use strict';

  var cfg = window.CK_CONFIG || {};
  var lastFocus = null;

  function canSend() {
    return !!cfg.feedbackEndpoint && location.protocol !== 'file:';
  }

  function pageInfo() {
    return {
      ua: navigator.userAgent,
      screen: screen.width + 'x' + screen.height,
      version: cfg.version || '',
      lang: CK.lang,
      theme: CK.isDark() ? 'dark' : 'light'
    };
  }

  function open(kind) {
    if (document.querySelector('.fb-overlay')) return;
    lastFocus = document.activeElement;
    var page = document.body.getAttribute('data-page') || '';
    var kindSel = kind || 'bug';

    var overlay = CK.el('div', { class: 'fb-overlay' });
    var card = CK.el('form', { class: 'fb-card', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'fbTitle', novalidate: 'novalidate' });
    card.innerHTML =
      '<h2 id="fbTitle" data-i18n="fb.title"></h2>' +
      '<p class="muted" data-i18n="fb.intro"></p>' +
      '<div class="seg seg-block fb-kinds" role="radiogroup">' +
      '<button type="button" data-k="bug" data-i18n="fb.kind.bug"></button>' +
      '<button type="button" data-k="idea" data-i18n="fb.kind.idea"></button>' +
      '<button type="button" data-k="other" data-i18n="fb.kind.other"></button></div>' +
      '<label class="field-label" for="fbMsg" data-i18n="fb.message"></label>' +
      '<textarea class="input" id="fbMsg" rows="5" maxlength="2000" required></textarea>' +
      '<div class="hint fb-len"></div>' +
      '<label class="field-label" for="fbEmail" data-i18n="fb.email"></label>' +
      '<input class="input" id="fbEmail" type="email" autocomplete="email" maxlength="254" data-i18n-attr="placeholder:fb.emailPh">' +
      '<div class="hint" data-i18n="fb.emailHint"></div>' +
      '<label class="check"><input type="checkbox" id="fbInfo" checked> <span data-i18n="fb.attach"></span></label>' +
      // Honeypot: hidden from people; bots that fill every field get silently ignored.
      '<input type="text" name="website" class="fb-hp" tabindex="-1" autocomplete="off" aria-hidden="true">' +
      '<p class="fb-error" role="alert"></p>' +
      '<div class="row-btns fb-btns"><button type="submit" class="btn btn-primary" data-i18n="fb.send"></button>' +
      '<button type="button" class="btn" data-act="cancel" data-i18n="common.close"></button></div>';
    overlay.appendChild(card);
    document.body.appendChild(overlay);
    CK.applyI18n(card);

    var msg = card.querySelector('#fbMsg');
    var err = card.querySelector('.fb-error');
    var len = card.querySelector('.fb-len');
    function setKind(k) {
      kindSel = k;
      card.querySelectorAll('[data-k]').forEach(function (b) {
        b.classList.toggle('on', b.getAttribute('data-k') === k);
        b.setAttribute('aria-checked', b.getAttribute('data-k') === k);
      });
      msg.placeholder = CK.t('fb.ph.' + k);
    }
    setKind(kindSel);
    function showLen() { len.textContent = msg.value.length + ' / 2000'; }
    showLen();
    msg.addEventListener('input', showLen);
    card.querySelector('.fb-kinds').addEventListener('click', function (e) {
      var b = e.target.closest('[data-k]');
      if (b) setKind(b.getAttribute('data-k'));
    });
    card.querySelector('[data-act=cancel]').addEventListener('click', close);
    overlay.addEventListener('click', function (e) { if (e.target === overlay) close(); });
    overlay.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') close();
      if (e.key === 'Tab') trapFocus(e, card);
    });

    card.addEventListener('submit', function (e) {
      e.preventDefault();
      err.textContent = '';
      var text = msg.value.trim();
      if (text.length < 5) {
        err.textContent = CK.t('fb.err.short');
        msg.focus();
        return;
      }
      var email = card.querySelector('#fbEmail').value.trim();
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
        err.textContent = CK.t('fb.err.email');
        return;
      }
      var attach = card.querySelector('#fbInfo').checked;
      var payload = {
        kind: kindSel,
        message: text,
        email: email,
        page: attach ? page : '',
        info: attach ? pageInfo() : null,
        website: card.querySelector('.fb-hp').value
      };
      if (!canSend()) return showOffline(card, payload);

      var btn = card.querySelector('[type=submit]');
      btn.disabled = true;
      btn.textContent = CK.t('fb.sending');
      fetch(cfg.feedbackEndpoint, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(payload) })
        .then(function (r) {
          if (r.status === 204) return showDone(card);
          btn.disabled = false;
          btn.textContent = CK.t('fb.send');
          err.textContent = CK.t(r.status === 429 ? 'fb.err.tooMany' : r.status === 400 ? 'fb.err.short' : 'fb.err.server');
        })
        .catch(function () {
          // Network problem: let them copy the message instead of losing it.
          showOffline(card, payload, true);
        });
    });

    setTimeout(function () { msg.focus(); }, 30);
  }

  function summary(p) {
    var lines = [
      '[' + CK.t('fb.kind.' + p.kind) + '] ' + CK.t('site.name') + ' ' + (cfg.version || ''),
      '',
      p.message
    ];
    if (p.email) lines.push('', CK.t('fb.email') + ': ' + p.email);
    if (p.info) lines.push('', '— ' + (p.page || '') + ' · ' + p.info.screen + ' · ' + p.info.ua);
    return lines.join('\n');
  }

  function showOffline(card, payload, networkError) {
    var text = summary(payload);
    card.innerHTML =
      '<h2 data-i18n="fb.offline.title"></h2>' +
      '<p data-i18n="' + (networkError ? 'fb.offline.network' : 'fb.offline.intro') + '"></p>' +
      '<textarea class="input" rows="7" readonly></textarea>' +
      '<p class="fb-error" role="status"></p>' +
      '<div class="row-btns fb-btns"><button type="button" class="btn btn-primary" data-act="copy" data-i18n="fb.copy"></button>' +
      (cfg.feedbackEmail ? '<a class="btn" data-act="mail" data-i18n="fb.mail"></a>' : '') +
      '<button type="button" class="btn" data-act="cancel" data-i18n="common.close"></button></div>';
    CK.applyI18n(card);
    var ta = card.querySelector('textarea');
    ta.value = text;
    var mail = card.querySelector('[data-act=mail]');
    if (mail) mail.href = 'mailto:' + cfg.feedbackEmail + '?subject=' + encodeURIComponent(CK.t('fb.title') + ' · ' + CK.t('site.name')) + '&body=' + encodeURIComponent(text);
    card.querySelector('[data-act=cancel]').addEventListener('click', close);
    card.querySelector('[data-act=copy]').addEventListener('click', function () {
      var note = card.querySelector('.fb-error');
      function done() { note.textContent = CK.t('fb.copied'); note.classList.add('ok'); }
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(text).then(done, fallback);
      } else fallback();
      function fallback() {
        ta.select();
        try { document.execCommand('copy'); done(); } catch (e) { note.textContent = CK.t('fb.copyManual'); }
      }
    });
    card.querySelector('[data-act=copy]').focus();
  }

  function showDone(card) {
    card.innerHTML =
      '<div class="fb-done"><div class="fb-done-icon">✅</div><h2 data-i18n="fb.done.title"></h2><p data-i18n="fb.done.text"></p>' +
      '<div class="row-btns fb-btns" style="justify-content:center"><button type="button" class="btn btn-primary" data-act="cancel" data-i18n="common.close"></button></div></div>';
    CK.applyI18n(card);
    card.querySelector('[data-act=cancel]').addEventListener('click', close);
    card.querySelector('[data-act=cancel]').focus();
  }

  function close() {
    var o = document.querySelector('.fb-overlay');
    if (o) o.remove();
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  function trapFocus(e, card) {
    var f = card.querySelectorAll('button, [href], input:not(.fb-hp), textarea');
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  CK.feedback = { open: open };

  document.addEventListener('DOMContentLoaded', function () {
    var bar = document.getElementById('topbar');
    if (!bar) return;
    var btn = CK.el('button', { type: 'button', class: 'btn btn-ghost fb-open', onclick: function () { open(); } }, [
      CK.icon('i-msg', 'ic'),
      CK.el('span', { class: 'fb-open-label', 'data-i18n': 'fb.button' })
    ]);
    bar.insertBefore(btn, bar.querySelector('.lang-seg'));
    CK.applyI18n(btn);
  });
})();
