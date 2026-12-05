/* Classroom assistant page (/assistant). Plain script (no modules).
   Shell text (gate, side bar, model bar, composer, notices) uses CK.t(); artifact, app library and
   projector texts keep their bilingual wording until they get their own translation pass. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var t = function (k, v) { return CK.t(k, v); };
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'text') n.textContent = attrs[k];
      else if (k === 'class') n.className = attrs[k];
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), attrs[k]);
      else n.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c != null) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return n;
  }
  function store(k, v) { try { if (v === undefined) return JSON.parse(localStorage.getItem(k) || 'null'); localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return v === undefined ? null : false; } }

  // ---------- safe Markdown (everything becomes DOM text; links only http/https)
  function inline(text) {
    var frag = document.createDocumentFragment();
    var re = /(\*\*[^*\n]+\*\*|`[^`\n]+`|\[[^\]\n]+\]\(https?:\/\/[^)\s]+\)|\*[^*\n]+\*)/;
    var parts = String(text).split(re);
    parts.forEach(function (p) {
      if (!p) return;
      var m;
      if (/^\*\*[^*]+\*\*$/.test(p)) frag.appendChild(el('strong', { text: p.slice(2, -2) }));
      else if (/^`[^`]+`$/.test(p)) frag.appendChild(el('code', { text: p.slice(1, -1) }));
      else if ((m = /^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/.exec(p))) frag.appendChild(el('a', { href: m[2], target: '_blank', rel: 'noopener noreferrer', text: m[1] }));
      else if (/^\*[^*]+\*$/.test(p)) frag.appendChild(el('em', { text: p.slice(1, -1) }));
      else frag.appendChild(document.createTextNode(p));
    });
    return frag;
  }
  function markdown(src) {
    var root = el('div', { class: 'md' });
    var lines = String(src).replace(/\r/g, '').split('\n');
    var i = 0, para = [];
    function flush() { if (para.length) { var p = el('p'); p.appendChild(inline(para.join(' '))); root.appendChild(p); para = []; } }
    var cells = function (l) { return l.trim().replace(/^\||\|$/g, '').split('|').map(function (c) { return c.trim(); }); };
    while (i < lines.length) {
      var line = lines[i];
      if (/^```/.test(line)) {
        flush();
        var code = []; i++;
        while (i < lines.length && !/^```/.test(lines[i])) code.push(lines[i++]);
        i++;
        root.appendChild(el('pre', {}, [el('code', { text: code.join('\n') })]));
        continue;
      }
      var h = /^(#{1,6})\s+(.*)$/.exec(line);
      if (h) { flush(); var hn = el('h' + Math.min(4, h[1].length)); hn.appendChild(inline(h[2])); root.appendChild(hn); i++; continue; }
      if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) { flush(); root.appendChild(el('hr')); i++; continue; }
      if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
        flush();
        var table = el('table'), head = cells(line), tr = el('tr');
        head.forEach(function (c) { var th = el('th'); th.appendChild(inline(c)); tr.appendChild(th); });
        table.appendChild(el('thead', {}, [tr]));
        var tb = el('tbody'); i += 2;
        while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) {
          var r = el('tr');
          cells(lines[i]).forEach(function (c) { var td = el('td'); td.appendChild(inline(c)); r.appendChild(td); });
          tb.appendChild(r); i++;
        }
        table.appendChild(tb); root.appendChild(table);
        continue;
      }
      var li = /^\s*([-*+]|\d+[.)])\s+(.*)$/.exec(line);
      if (li) {
        flush();
        var ordered = /\d/.test(li[1]);
        var list = el(ordered ? 'ol' : 'ul');
        while (i < lines.length && (li = /^\s*([-*+]|\d+[.)])\s+(.*)$/.exec(lines[i])) && (/\d/.test(li[1]) === ordered)) {
          var item = el('li'); item.appendChild(inline(li[2])); list.appendChild(item); i++;
        }
        root.appendChild(list);
        continue;
      }
      var bq = /^>\s?(.*)$/.exec(line);
      if (bq) { flush(); var b = el('blockquote'); b.appendChild(inline(bq[1])); root.appendChild(b); i++; continue; }
      if (!line.trim()) { flush(); i++; continue; }
      para.push(line.trim()); i++;
    }
    flush();
    return root;
  }

  // ---------- printing: copy the node into a fresh window
  function printNode(node, title) {
    var w = window.open('', '_blank');
    if (!w) { alert('浏览器拦截了打印窗口，请允许弹出窗口。 (Allow pop-ups to print.)'); return; }
    w.document.title = title || 'ClassKit';
    var css = w.document.createElement('style');
    css.textContent = 'body{font-family:"Segoe UI",system-ui,"PingFang SC","Microsoft YaHei",sans-serif;margin:24px;color:#111;line-height:1.55}' +
      'table{border-collapse:collapse;width:100%}th,td{border:1px solid #999;padding:6px;text-align:left;vertical-align:top}th{background:#eee}' +
      '.line{border-bottom:1px solid #777;height:28px}.opts{list-style:upper-alpha}.key{page-break-before:always}.noprint,.actions,.art-head{display:none}' +
      'pre{white-space:pre-wrap}h2{margin:0}.sub{color:#555}';
    w.document.head.appendChild(css);
    w.document.body.appendChild(w.document.importNode(node, true));
    setTimeout(function () { w.focus(); w.print(); }, 200);
  }

  // ---------- Word download: an HTML file Word opens as a document (no extra library needed).
  // The node was built with textContent only, so its HTML is already escaped.
  function downloadDoc(node, title) {
    var clone = node.cloneNode(true);
    clone.querySelectorAll('.noprint,.actions,.art-head,.followups,button').forEach(function (n) { n.remove(); });
    var html = '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>' +
      String(title || 'ClassKit').replace(/[<>&"]/g, '') + '</title><style>body{font-family:Calibri,"Microsoft YaHei",sans-serif;line-height:1.5}' +
      'table{border-collapse:collapse}th,td{border:1px solid #999;padding:4px 6px;vertical-align:top}th{background:#eee}.line{border-bottom:1px solid #777;height:24px}</style></head><body>' +
      clone.innerHTML + '</body></html>';
    var url = URL.createObjectURL(new Blob(['﻿' + html], { type: 'application/msword' }));
    var name = String(title || 'classkit').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 60) || 'classkit';
    var a = el('a', { href: url, download: name + '.doc' });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  }
  function copyText(text, btn) {
    var label = btn.textContent;
    var done = function () { btn.textContent = '已复制 ✓'; setTimeout(function () { btn.textContent = label; }, 1500); };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text); done(); });
    else { fallbackCopy(text); done(); }
  }
  function fallbackCopy(text) {
    var ta = el('textarea', { style: 'position:fixed;left:-9999px' }); ta.value = text;
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch (e) {}
    ta.remove();
  }
  function today() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }

  // ---------- artifacts (all plain data, shown with textContent)
  function renderWorksheet(a) {
    var box = el('div', { class: 'art art-ws' });
    var keyOn = { v: false };
    var sheet = el('div', { class: 'ws' });
    function draw() {
      sheet.textContent = '';
      sheet.appendChild(el('h2', { text: a.title }));
      if (a.subtitle) sheet.appendChild(el('div', { class: 'sub', text: a.subtitle }));
      sheet.appendChild(el('div', { class: 'namebar', text: 'Name: ______________________   Date: ____________' }));
      if (a.instructions) sheet.appendChild(el('p', { text: a.instructions }));
      var n = 0, keys = [];
      (a.sections || []).forEach(function (s) {
        if (s.heading) sheet.appendChild(el('h3', { text: s.heading }));
        var ol = el('ol', { start: String(n + 1) });
        (s.questions || []).forEach(function (q) {
          n++;
          var li = el('li', {}, [el('div', { text: q.question })]);
          if (q.options && q.options.length) li.appendChild(el('ol', { class: 'opts' }, q.options.map(function (o) { return el('li', { text: o }); })));
          for (var k = 0; k < (q.lines || 0); k++) li.appendChild(el('div', { class: 'line' }));
          ol.appendChild(li);
          if (q.answer) keys.push(n + '. ' + q.answer);
        });
        sheet.appendChild(ol);
      });
      if (keyOn.v && keys.length) {
        var key = el('div', { class: 'key' }, [el('h3', { text: 'Answer Key · 答案' })]);
        keys.forEach(function (k) { key.appendChild(el('div', { text: k })); });
        sheet.appendChild(key);
      }
    }
    draw();
    var keyBtn = el('button', { class: 'btn btn-sm', type: 'button', text: '显示答案 · Answer key', onclick: function () { keyOn.v = !keyOn.v; keyBtn.textContent = keyOn.v ? '隐藏答案 · Hide key' : '显示答案 · Answer key'; draw(); } });
    box.appendChild(el('div', { class: 'art-head' }, [el('b', { text: '📝 练习纸 · Worksheet' }), keyBtn,
      el('button', { class: 'btn btn-sm btn-primary', type: 'button', text: '打印 / 存为 PDF', onclick: function () { printNode(sheet, a.title); } })]));
    box.appendChild(sheet);
    return box;
  }
  function renderRubric(a) {
    var box = el('div', { class: 'art' });
    var wrap = el('div', { class: 'rub' }, [el('h3', { text: a.title, style: 'margin:0 0 6px' })]);
    var table = el('table');
    table.appendChild(el('thead', {}, [el('tr', {}, [el('th', { text: 'Criteria' })].concat(a.levels.map(function (l) { return el('th', { text: l }); })))]));
    table.appendChild(el('tbody', {}, a.criteria.map(function (c) {
      return el('tr', {}, [el('th', { text: c.name })].concat(c.descriptors.map(function (d) { return el('td', { text: d }); })));
    })));
    wrap.appendChild(table);
    box.appendChild(el('div', { class: 'art-head' }, [el('b', { text: '📊 评分标准 · Rubric' }),
      el('button', { class: 'btn btn-sm btn-primary', type: 'button', text: '打印 / 存为 PDF', onclick: function () { printNode(wrap, a.title); } })]));
    box.appendChild(wrap);
    return box;
  }
  function renderQuiz(a) {
    var box = el('div', { class: 'art' });
    box.appendChild(el('div', { class: 'art-head' }, [el('b', { text: '🎯 课堂问答游戏 · Quiz game：' + a.title + '（' + a.questions.length + ' 题）' }),
      el('button', { class: 'btn btn-sm btn-primary', type: 'button', text: '▶ 投屏开始 · Play', onclick: function () { playQuiz(a); } })]));
    var ol = el('ol', { class: 'quiz-list' });
    a.questions.forEach(function (q) { ol.appendChild(el('li', { text: q.question })); });
    box.appendChild(ol);
    return box;
  }
  function renderImage(a) {
    var box = el('div', { class: 'art' });
    if (!a.data) {
      box.appendChild(el('div', { class: 'hint', text: '🖼 这里生成过一张图片（图片不保存在记录里）：' + (a.prompt || '') }));
      return box;
    }
    var bin = atob(a.data), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    var url = URL.createObjectURL(new Blob([bytes], { type: a.mime || 'image/png' }));
    var ext = { 'image/jpeg': 'jpg', 'image/webp': 'webp' }[a.mime] || 'png';
    box.appendChild(el('div', { class: 'art-head' }, [el('b', { text: '🖼 图片 · Image' + (a.cost && a.cost !== '0' ? '（' + a.cost + ' 点）' : '') }),
      el('a', { class: 'btn btn-sm btn-primary', href: url, download: 'classkit-' + Date.now() + '.' + ext, text: '下载 · Download' })]));
    box.appendChild(el('img', { src: url, alt: a.prompt || '生成的图片' }));
    return box;
  }
  function renderLink(a) {
    var href = /^\/(tools\/[\w-]+\.html|workbench)(\?[\w=%&.+-]*)?$/.test(a.href) ? a.href : '/';
    return el('div', { class: 'art' }, [el('a', { class: 'btn btn-primary', href: href, target: '_blank', rel: 'noopener', text: '🧰 ' + (a.label || '打开工具') })]);
  }
  function renderDocument(a) {
    var box = el('div', { class: 'art' });
    var doc = el('div', { class: 'doc' }, [el('h2', { text: a.title })]);
    if (a.subtitle) doc.appendChild(el('div', { class: 'sub', text: a.subtitle }));
    (a.sections || []).forEach(function (s) {
      if (s.heading) doc.appendChild(el('h3', { text: s.heading }));
      if (s.body) doc.appendChild(markdown(s.body));
    });
    var plain = [a.title, a.subtitle].concat((a.sections || []).map(function (s) { return (s.heading ? s.heading + '\n' : '') + (s.body || ''); })).filter(Boolean).join('\n\n');
    var copyBtn = el('button', { class: 'btn btn-sm', type: 'button', text: '复制文字', onclick: function () { copyText(plain, copyBtn); } });
    box.appendChild(el('div', { class: 'art-head' }, [el('b', { text: '📄 文档 · Document' }), copyBtn,
      el('button', { class: 'btn btn-sm', type: 'button', text: '下载 Word', onclick: function () { downloadDoc(doc, a.title); } }),
      el('button', { class: 'btn btn-sm btn-primary', type: 'button', text: '打印 / 存为 PDF', onclick: function () { printNode(doc, a.title); } })]));
    box.appendChild(doc);
    return box;
  }
  function renderComments(a) {
    var box = el('div', { class: 'art' });
    var wrap = el('div', { class: 'cmt' }, [el('h3', { text: a.title, style: 'margin:0 0 6px' })]);
    var table = el('table');
    table.appendChild(el('thead', {}, [el('tr', {}, [el('th', { text: '学生 · Student' }), el('th', { text: '评语 · Comment' }), el('th', { class: 'noprint', text: '' })])]));
    var tb = el('tbody');
    a.items.forEach(function (it) {
      var b = el('button', { class: 'btn btn-sm', type: 'button', text: '复制' });
      b.onclick = function () { copyText(it.comment, b); };
      tb.appendChild(el('tr', {}, [el('td', { text: it.label }), el('td', { text: it.comment }), el('td', { class: 'noprint' }, [b])]));
    });
    table.appendChild(tb);
    wrap.appendChild(table);
    var all = a.items.map(function (it) { return it.label + ': ' + it.comment; }).join('\n\n');
    var allBtn = el('button', { class: 'btn btn-sm', type: 'button', text: '复制全部 · Copy all', onclick: function () { copyText(all, allBtn); } });
    box.appendChild(el('div', { class: 'art-head' }, [el('b', { text: '💬 评语 · Comments（' + a.items.length + '）' }), allBtn,
      el('button', { class: 'btn btn-sm', type: 'button', text: '下载 Word', onclick: function () { downloadDoc(wrap, a.title); } }),
      el('button', { class: 'btn btn-sm btn-primary', type: 'button', text: '打印', onclick: function () { printNode(wrap, a.title); } })]));
    box.appendChild(wrap);
    return box;
  }
  function renderFlashcards(a) {
    var box = el('div', { class: 'art' });
    var list = el('div', { class: 'fc-grid' }, a.cards.map(function (c) {
      return el('div', { class: 'fc' }, [el('b', { text: c.front }), el('span', { text: c.back })]);
    }));
    var printable = el('div', {}, [el('h2', { text: a.title }), el('table', {}, [el('tbody', {}, a.cards.map(function (c) {
      return el('tr', {}, [el('th', { text: c.front }), el('td', { text: c.back + (c.example ? '\n' + c.example : ''), style: 'white-space:pre-wrap' })]);
    }))])]);
    box.appendChild(el('div', { class: 'art-head' }, [el('b', { text: '🃏 单词卡 · Flashcards：' + a.title + '（' + a.cards.length + '）' }),
      el('button', { class: 'btn btn-sm', type: 'button', text: '打印', onclick: function () { printNode(printable, a.title); } }),
      el('button', { class: 'btn btn-sm btn-primary', type: 'button', text: '▶ 投屏翻卡 · Play', onclick: function () { playCards(a); } })]));
    box.appendChild(list);
    return box;
  }

  /* Writes into the other ClassKit tools (same website, same browser storage). Only on the teacher's click. */
  function rosterClasses() {
    var r = store('ck.rosters');
    return r && Array.isArray(r.classes) && r.classes.length ? r : null;
  }
  function classPicker(box, toolHref, toolName, onApply) {
    var r = rosterClasses();
    var row = el('div', { class: 'integ' });
    if (!r) {
      row.appendChild(el('span', { class: 'hint', text: '还没有班级名单。先打开一次「' + toolName + '」，再回来点这里。' }));
      row.appendChild(el('a', { class: 'btn btn-sm', href: toolHref, target: '_blank', rel: 'noopener', text: '打开' + toolName }));
      box.appendChild(row);
      return;
    }
    var sel = el('select', { 'aria-label': '班级' });
    r.classes.forEach(function (c) { var o = el('option', { value: c.id, text: c.name }); if (c.id === r.activeId) o.selected = true; sel.appendChild(o); });
    var go = el('button', { class: 'btn btn-sm btn-primary', type: 'button', text: onApply.label });
    go.onclick = function () {
      if (!onApply.run(sel.value)) return;
      row.textContent = '';
      row.appendChild(el('span', { class: 'ok', text: '✓ 已完成 · Done' }));
      row.appendChild(el('a', { class: 'btn btn-sm', href: toolHref, target: '_blank', rel: 'noopener', text: '打开' + toolName + ' →' }));
    };
    row.appendChild(el('span', { class: 'hint', text: '班级' }));
    row.appendChild(sel);
    row.appendChild(go);
    box.appendChild(row);
  }
  function renderBoard(a) {
    var box = el('div', { class: 'art' }, [el('div', { class: 'art-head' }, [el('b', { text: '🖥 班务大屏 · Class board' })])]);
    if (a.homework) { box.appendChild(el('div', { class: 'hint', text: '📝 今日作业' })); box.appendChild(el('div', { class: 'prev', text: a.homework })); }
    if (a.notice) { box.appendChild(el('div', { class: 'hint', text: '📢 班级通知' })); box.appendChild(el('div', { class: 'prev', text: a.notice })); }
    classPicker(box, '/tools/class-board.html', '班务大屏', {
      label: '放到班务大屏 · Post',
      run: function (classId) {
        var data = store('ck.board') || {};
        if (!data.classes) data = { v: 1, classes: {}, settings: {} };
        var c = data.classes[classId] || (data.classes[classId] = {});
        if (a.homework) c.homework = { text: a.homework, day: today() };
        if (a.notice) c.notice = { text: a.notice, day: today() };
        if (!store('ck.board', data)) { alert('保存失败：浏览器存储不可用。'); return false; }
        return true;
      }
    });
    return box;
  }
  function renderPoints(a) {
    var box = el('div', { class: 'art' }, [el('div', { class: 'art-head' }, [el('b', { text: '⭐ 加分项 · Point buttons' })])]);
    box.appendChild(el('div', { class: 'pt-list' }, a.buttons.map(function (b) {
      return el('span', { class: 'pt' }, [b.icon + ' ' + b.label + ' ', el('b', { class: b.points < 0 ? 'neg' : '', text: (b.points > 0 ? '+' : '') + b.points })]);
    })));
    classPicker(box, '/tools/class-points.html', '班级积分', {
      label: '加到班级积分 · Add',
      run: function (classId) {
        var data = store('ck.points') || {};
        if (!data.classes) data = { v: 1, classes: {}, settings: {} };
        var c = data.classes[classId] || (data.classes[classId] = { balances: {}, earned: {}, daily: {}, log: [], pets: {} });
        // A class Class Points has not set up yet keeps its default buttons: the page adds these after them.
        var target = Array.isArray(c.behaviors) ? c.behaviors : (Array.isArray(c.addBehaviors) ? c.addBehaviors : (c.addBehaviors = []));
        var have = {};
        target.forEach(function (x) { have[String(x.label).toLowerCase()] = 1; });
        var added = 0;
        a.buttons.forEach(function (b, i) {
          if (have[b.label.toLowerCase()]) return;
          target.push({ id: 'ai' + Date.now().toString(36) + i, icon: b.icon, label: b.label, pts: b.points });
          added++;
        });
        if (!store('ck.points', data)) { alert('保存失败：浏览器存储不可用。'); return false; }
        if (!added) alert('这些加分项已经都在班级积分里了。');
        return true;
      }
    });
    return box;
  }

  function renderArtifact(a) {
    if (!a || !a.type) return null;
    try { return renderArtifactUnsafe(a); } catch (e) { return el('div', { class: 'hint', text: '（这里有一项内容无法显示）' }); }
  }
  function renderArtifactUnsafe(a) {
    if (a.type === 'document') return renderDocument(a);
    if (a.type === 'comments') return renderComments(a);
    if (a.type === 'flashcards') return renderFlashcards(a);
    if (a.type === 'board') return renderBoard(a);
    if (a.type === 'points') return renderPoints(a);
    if (a.type === 'worksheet') return renderWorksheet(a);
    if (a.type === 'rubric') return renderRubric(a);
    if (a.type === 'quiz') return renderQuiz(a);
    if (a.type === 'image') return renderImage(a);
    if (a.type === 'link') return renderLink(a);
    return null;
  }

  // ---------- projector quiz
  var game = null;
  function playQuiz(a) {
    game = { a: a, i: 0, shown: false };
    $('stage').classList.remove('hidden');
    drawGame();
    // Fullscreen is optional (the browser may refuse it); the game works without it.
    try { var fs = $('stage').requestFullscreen && $('stage').requestFullscreen(); if (fs && fs.catch) fs.catch(function () {}); } catch (e) {}
  }
  function drawGame() {
    var q = game.a.questions[game.i];
    $('stTitle').textContent = game.a.title;
    $('stCount').textContent = (game.i + 1) + ' / ' + game.a.questions.length;
    $('stQ').textContent = q.question;
    var box = $('stOpts'); box.textContent = '';
    q.options.forEach(function (o, k) {
      var cls = 'present-opt' + (game.shown ? (k === q.answer ? ' right' : ' dim') : '');
      box.appendChild(el('div', { class: cls }, [el('span', { class: 'l', text: 'ABCDEF'[k] }), el('span', { text: o })]));
    });
    $('stExp').textContent = game.shown ? (q.explanation || '') : '';
    $('stReveal').textContent = game.shown ? '隐藏答案' : '显示答案 (空格)';
    $('stPrev').disabled = game.i === 0;
    $('stNext').disabled = game.i === game.a.questions.length - 1;
  }
  function closeGame() { game = null; $('stage').classList.add('hidden'); try { var ex = document.fullscreenElement && document.exitFullscreen(); if (ex && ex.catch) ex.catch(function () {}); } catch (e) {} }
  $('stClose').onclick = closeGame;
  $('stReveal').onclick = function () { game.shown = !game.shown; drawGame(); };
  $('stPrev').onclick = function () { if (game.i > 0) { game.i--; game.shown = false; drawGame(); } };
  $('stNext').onclick = function () { if (game.i < game.a.questions.length - 1) { game.i++; game.shown = false; drawGame(); } };
  document.addEventListener('keydown', function (e) {
    if (!game) return;
    if (e.key === 'Escape') closeGame();
    else if (e.key === ' ') { e.preventDefault(); $('stReveal').click(); }
    else if (e.key === 'ArrowRight') $('stNext').click();
    else if (e.key === 'ArrowLeft') $('stPrev').click();
  });

  // ---------- projector flashcards
  var deck = null;
  function playCards(a) {
    deck = { a: a, cards: a.cards.slice(), i: 0, back: false };
    $('flash').classList.remove('hidden');
    drawCard();
    try { var fs = $('flash').requestFullscreen && $('flash').requestFullscreen(); if (fs && fs.catch) fs.catch(function () {}); } catch (e) {}
  }
  function drawCard() {
    var c = deck.cards[deck.i], box = $('fcCard');
    $('fcTitle').textContent = deck.a.title;
    $('fcCount').textContent = (deck.i + 1) + ' / ' + deck.cards.length;
    box.textContent = '';
    box.appendChild(el('div', { class: 'front', text: c.front }));
    if (deck.back) {
      box.appendChild(el('div', { class: 'back', text: c.back }));
      if (c.example) box.appendChild(el('div', { class: 'ex', text: c.example }));
    } else {
      box.appendChild(el('div', { class: 'tap', text: '点击卡片或按空格翻面 · Tap to flip' }));
    }
    $('fcPrev').disabled = deck.i === 0;
    $('fcNext').disabled = deck.i === deck.cards.length - 1;
  }
  function closeCards() { deck = null; $('flash').classList.add('hidden'); try { var ex = document.fullscreenElement && document.exitFullscreen(); if (ex && ex.catch) ex.catch(function () {}); } catch (e) {} }
  function flip() { deck.back = !deck.back; drawCard(); }
  $('fcCard').onclick = flip;
  $('fcFlip').onclick = flip;
  $('fcClose').onclick = closeCards;
  $('fcPrev').onclick = function () { if (deck.i > 0) { deck.i--; deck.back = false; drawCard(); } };
  $('fcNext').onclick = function () { if (deck.i < deck.cards.length - 1) { deck.i++; deck.back = false; drawCard(); } };
  $('fcShuffle').onclick = function () {
    for (var k = deck.cards.length - 1; k > 0; k--) { var j = Math.floor(Math.random() * (k + 1)); var tmp = deck.cards[k]; deck.cards[k] = deck.cards[j]; deck.cards[j] = tmp; }
    deck.i = 0; deck.back = false; drawCard();
  };
  document.addEventListener('keydown', function (e) {
    if (!deck) return;
    if (e.key === 'Escape') closeCards();
    else if (e.key === ' ' || e.key === 'Enter') { if (e.target.tagName === 'BUTTON') return; e.preventDefault(); flip(); }
    else if (e.key === 'ArrowRight') $('fcNext').click();
    else if (e.key === 'ArrowLeft') $('fcPrev').click();
  });

  // ---------- state
  var info = null;
  var state = { convs: [], current: null, sending: false, controller: null };
  // current = { id, title, messages: [{role, text, artifacts}], cloud: bool }
  var LOCAL_KEY = 'ck.assistant.v1', PROFILE_KEY = 'ck.assistant.profile';
  var isCloud = function () { return info && info.storage === 'cloud'; };

  function api(method, url, obj) {
    var opts = { method: method, cache: 'no-store', credentials: 'same-origin', headers: {} };
    if (obj) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(obj); }
    return fetch(url, opts).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, status: r.status, j: j }; }); });
  }

  // local storage (free members): newest 50 conversations, no image data
  function loadLocal() { var d = store(LOCAL_KEY); return d && Array.isArray(d.convs) ? d.convs : []; }
  function saveLocal() {
    var convs = state.convs.slice(0, 50).map(function (c) {
      return { id: c.id, title: c.title, updatedAt: c.updatedAt, messages: (c.messages || []).slice(-60).map(stripForStore) };
    });
    if (!store(LOCAL_KEY, { convs: convs })) setNote('浏览器空间不足，旧对话可能没有保存。', true);
  }
  function stripForStore(m) {
    return { role: m.role, text: m.text, artifacts: (m.artifacts || []).map(function (a) { return a.type === 'image' ? { type: 'image', prompt: a.prompt } : a; }) };
  }

  // ---------- sidebar
  function drawList() {
    var box = $('convList'); box.textContent = '';
    if (!state.convs.length) { box.appendChild(el('div', { class: 'empty-state asst-convs-empty', text: t('asst.conv.empty') })); return; }
    state.convs.forEach(function (c) {
      var row = el('div', { class: 'asst-conv' + (state.current && state.current.id === c.id ? ' active' : ''), title: c.title }, [
        el('span', { class: 't', text: (c.cloud ? '☁️ ' : '💻 ') + (c.title || t('asst.conv.untitled')) }),
        el('button', { type: 'button', title: t('asst.conv.rename'), 'aria-label': t('asst.conv.rename'), text: '✎', onclick: function (e) { e.stopPropagation(); renameConv(c); } }),
        el('button', { type: 'button', title: t('asst.conv.delete'), 'aria-label': t('asst.conv.delete'), text: '🗑', onclick: function (e) { e.stopPropagation(); deleteConv(c); } })
      ]);
      row.setAttribute('role', 'button');
      row.setAttribute('tabindex', '0');
      row.addEventListener('click', function () { openConv(c); closeDrawer(true); });
      row.addEventListener('keydown', function (e) {
        if (e.target === row && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openConv(c); closeDrawer(true); }
      });
      box.appendChild(row);
    });
  }
  function refreshList() {
    if (isCloud() || (info && info.loggedIn && !info.admin)) {
      return api('GET', '/api/assistant/conversations').then(function (x) {
        var cloudItems = x.ok ? x.j.items.map(function (i) { return { id: i.id, title: i.title, updatedAt: i.updatedAt, cloud: true }; }) : [];
        // Both kinds are listed: chats from before Pro (this browser) and cloud chats (also after Pro ends).
        state.convs = isCloud() ? cloudItems.concat(loadLocal()) : loadLocal().concat(cloudItems);
        drawList();
      });
    }
    state.convs = loadLocal();
    drawList();
    return Promise.resolve();
  }
  function openConv(c) {
    if (state.sending) return;
    if (c.cloud) {
      api('GET', '/api/assistant/conversations/' + c.id).then(function (x) {
        if (!x.ok) { setNote(x.j.error || '打开失败', true); return; }
        state.current = { id: c.id, title: c.title, cloud: true, messages: x.j.messages };
        drawThread(); drawList();
      });
    } else {
      state.current = { id: c.id, title: c.title, cloud: false, messages: (c.messages || []).slice() };
      drawThread(); drawList();
    }
  }
  function renameConv(c) {
    var nt = prompt('新的标题 · New title', c.title || '');
    if (!nt || !nt.trim()) return;
    nt = nt.trim().slice(0, 60);
    if (c.cloud) api('POST', '/api/assistant/conversations/' + c.id + '/rename', { title: nt }).then(refreshList);
    else { c.title = nt; saveLocal(); drawList(); }
  }
  function deleteConv(c) {
    if (!confirm('删除这个对话？无法恢复。 (Delete this chat?)')) return;
    var done = function () { if (state.current && state.current.id === c.id) newChat(); refreshList(); };
    if (c.cloud) api('POST', '/api/assistant/conversations/' + c.id + '/delete', {}).then(done);
    else { state.convs = state.convs.filter(function (x) { return x.id !== c.id; }); saveLocal(); done(); }
  }
  function newChat() { if (state.sending) return; state.current = null; drawThread(); drawList(); $('input').focus(); }
  $('newChat').onclick = newChat;
  // Side bar: a drawer on narrow screens (scrim click, Esc or choosing a chat closes it).
  function openDrawer() {
    $('side').classList.add('open');
    $('scrim').classList.remove('hidden');
    $('menuBtn').setAttribute('aria-expanded', 'true');
    $('newChat').focus();
  }
  function closeDrawer(focusMenu) {
    if (!$('side').classList.contains('open')) return;
    $('side').classList.remove('open');
    $('scrim').classList.add('hidden');
    $('menuBtn').setAttribute('aria-expanded', 'false');
    if (focusMenu && $('menuBtn').offsetParent !== null) $('menuBtn').focus();
  }
  $('menuBtn').onclick = function () { if ($('side').classList.contains('open')) closeDrawer(true); else openDrawer(); };
  $('scrim').onclick = function () { closeDrawer(true); };
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (document.querySelector('dialog[open], .topbar details[open]') || game || deck) return; // those close first
    if ($('side').classList.contains('open')) { closeDrawer(true); e.preventDefault(); }
  });

  // ---------- app library (assets/js/assistant-apps.js)
  var APPS = (window.CKApps && window.CKApps.APPS) || [];
  var CATS = (window.CKApps && window.CKApps.CATS) || [];
  var profileCache = null; // "My class", used to prefill grade / subject / language
  var POPULAR = ['lesson-plan', 'worksheet', 'quiz-game', 'essay-feedback', 'report-comments', 'parent-email', 'vocab', 'board-post'];
  var RECENT_APPS = 'ck.assistant.recentApps';

  // One drawn glyph per category (replaces the emoji, which render unevenly on Windows). Direction D: the page uses a single purple family colour.
  var CAT_GLYPH = { plan: 'a-book', assess: 'a-sheet', grade: 'a-grade', family: 'a-mail', manage: 'a-clipboard', activity: 'a-hand', support: 'a-layers', me: 'a-coffee' };
  function glyphOf(catId) { return CAT_GLYPH[catId] || 'i-spark'; }
  function glyphEl(catId, cls) { var s = el('span', { class: cls, 'aria-hidden': 'true' }); s.appendChild(CK.icon(glyphOf(catId), 'ic')); return s; }

  function renderLibrary(container, compact) {
    container.textContent = '';
    var lib = el('div', { class: 'lib' });
    var search = el('input', { type: 'search', placeholder: '搜索应用，例如：教案、评语、作文、家长… (Search apps)', 'aria-label': '搜索应用' });
    var cats = el('div', { class: 'lib-cats', role: 'group', 'aria-label': '分类' });
    var list = el('div');
    var cur = 'all';
    lib.appendChild(el('div', { class: 'lib-top' }, [search]));
    lib.appendChild(cats);
    lib.appendChild(list);
    function card(app) {
      return el('button', { type: 'button', class: 'app-card', onclick: function () { openApp(app); } }, [
        glyphEl(app.cat, 'ag-ic'),
        el('span', {}, [el('b', { text: app.zh }), el('small', { text: app.en + ' · ' + app.desc })])
      ]);
    }
    function grid(apps) { return el('div', { class: 'lib-grid' }, apps.map(card)); }
    function draw() {
      list.textContent = '';
      var q = search.value.trim().toLowerCase();
      if (q) {
        var found = APPS.filter(function (a) { return (a.zh + ' ' + a.en + ' ' + a.desc + ' ' + a.id).toLowerCase().indexOf(q) !== -1; });
        list.appendChild(found.length ? grid(found) : el('div', { class: 'lib-more', text: '没有找到这个应用，可以直接在下面输入你的需求。' }));
        return;
      }
      if (cur === 'all') {
        var recent = (store(RECENT_APPS) || []).map(function (id) { return APPS.filter(function (a) { return a.id === id; })[0]; }).filter(Boolean);
        if (recent.length) { list.appendChild(el('div', { class: 'lib-h', text: '最近用过 · Recent' })); list.appendChild(grid(recent)); }
        list.appendChild(el('div', { class: 'lib-h', text: '常用 · Popular' }));
        list.appendChild(grid(POPULAR.map(function (id) { return APPS.filter(function (a) { return a.id === id; })[0]; }).filter(Boolean)));
        if (!compact) CATS.forEach(function (c) {
          var n = APPS.filter(function (a) { return a.cat === c.id; }).length;
          list.appendChild(el('div', { class: 'lib-h' }, [glyphEl(c.id, 'cg'), el('b', { text: c.zh }), el('span', { class: 'en', text: c.en }), el('span', { class: 'rule' }), el('span', { class: 'cnt', text: n + ' 个' })]));
          list.appendChild(grid(APPS.filter(function (a) { return a.cat === c.id; })));
        });
        else list.appendChild(el('div', { class: 'lib-more', text: '共 ' + APPS.length + ' 个应用，点上面的分类查看全部。 (' + APPS.length + ' apps)' }));
      } else {
        list.appendChild(grid(APPS.filter(function (a) { return a.cat === cur; })));
      }
    }
    [{ id: 'all', zh: '全部', icon: '' }].concat(CATS).forEach(function (c) {
      var b = el('button', { type: 'button', class: 'lib-cat' + (c.id === cur ? ' on' : ''), 'aria-pressed': String(c.id === cur) }, c.icon ? [glyphEl(c.id, 'cg'), document.createTextNode(c.zh)] : [document.createTextNode(c.zh)]);
      b.onclick = function () {
        cur = c.id;
        cats.querySelectorAll('.lib-cat').forEach(function (x) { x.classList.remove('on'); x.setAttribute('aria-pressed', 'false'); });
        b.classList.add('on'); b.setAttribute('aria-pressed', 'true');
        draw();
      };
      cats.appendChild(b);
    });
    search.addEventListener('input', draw);
    draw();
    container.appendChild(lib);
    return search;
  }

  var currentApp = null;
  function profileValue(def, field) {
    var p = profileCache || {};
    if (def === 'grade') return p.grade || '';
    if (def === 'subject') return p.subject || '';
    if (def === 'lang') {
      var l = String(p.language || '').toLowerCase();
      var hit = (field.opts || []).filter(function (o) { return l && o.toLowerCase().indexOf(l) !== -1; })[0];
      return hit || (field.opts || [''])[0];
    }
    return '';
  }
  function openApp(app) {
    if (state.sending) { alert('上一条消息还在回答中，请等它完成。'); return; }
    currentApp = app;
    if ($('appsDlg').open) $('appsDlg').close();
    $('formTitle').textContent = app.zh + ' · ' + app.en;
    $('formDesc').textContent = app.desc;
    $('formErr').textContent = '';
    var saved = (store('ck.assistant.appvals') || {})[app.id] || {};
    var box = $('formFields'); box.textContent = '';
    app.fields.forEach(function (f) {
      var id = 'af_' + f.k;
      box.appendChild(el('label', { for: id }, [f.zh + ' · ' + f.en + ' ', f.req ? el('span', { class: 'req', text: '*' }) : null]));
      var input;
      if (f.type === 'select') {
        input = el('select', { id: id, name: f.k });
        f.opts.forEach(function (o) { input.appendChild(el('option', { value: o, text: o })); });
      } else if (f.type === 'textarea') {
        input = el('textarea', { id: id, name: f.k, rows: String(f.rows || 3), maxlength: '6000', placeholder: f.ph || '' });
      } else {
        input = el('input', { id: id, name: f.k, maxlength: '200', placeholder: f.ph || '' });
      }
      // Remembered values (never for long text such as student writing), then "My class"
      var v = !f.secret && saved[f.k] != null ? saved[f.k] : (f.def ? profileValue(f.def, f) : '');
      if (v) input.value = v;
      box.appendChild(input);
    });
    box.oninput = function () { $('formErr').textContent = ''; };
    $('formDlg').showModal();
    // Start where the teacher still has something to fill in
    var fields = box.querySelectorAll('input,textarea,select');
    var first = [].filter.call(fields, function (f) { return !f.value && f.tagName !== 'SELECT'; })[0] || fields[0];
    if (first) first.focus();
  }
  $('appForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var app = currentApp;
    if (!app) return;
    var values = {}, missing = [];
    app.fields.forEach(function (f) {
      var v = $('af_' + f.k).value.trim();
      values[f.k] = v;
      if (f.req && !v) missing.push(f.zh.replace(/（.*?）/g, ''));
    });
    if (missing.length) { $('formErr').textContent = '请填写：' + missing.join('、'); return; }
    var msg = window.CKApps.compose(app, values);
    var max = info ? info.maxMessage : 8000;
    if (msg.length > max) { $('formErr').textContent = '内容太长了（' + msg.length + ' / ' + max + ' 字），请删减一些。'; return; }
    // Remember short answers per app (not long text), and the app as recently used
    var all = store('ck.assistant.appvals') || {};
    var keep = {};
    app.fields.forEach(function (f) { if (!f.secret && values[f.k]) keep[f.k] = values[f.k]; });
    all[app.id] = keep;
    store('ck.assistant.appvals', all);
    store(RECENT_APPS, [app.id].concat((store(RECENT_APPS) || []).filter(function (x) { return x !== app.id; })).slice(0, 4));
    $('formDlg').close();
    $('input').value = msg;
    updateCount();
    var main = values.topic || values.task || values.skill || values.concept || values.figure || values.who || values.purpose || '';
    send(app.zh + (main ? ' · ' + main : ''));
  });
  $('formClose').onclick = $('formCancel').onclick = function () { $('formDlg').close(); };
  $('appsBtn').onclick = function () {
    var s = renderLibrary($('appsLib'), false);
    $('appsDlg').showModal();
    closeDrawer(false);
    s.focus();
  };
  $('appsClose').onclick = function () { $('appsDlg').close(); };

  // ---------- thread
  function drawThread() {
    var th = $('thread'); th.textContent = '';
    if (!state.current || !state.current.messages.length) {
      var em = el('div', { class: 'asst-empty' }, [el('h1', { text: t('asst.empty.title') }),
        el('p', { text: t('asst.empty.text') })]);
      var libBox = el('div');
      em.appendChild(libBox);
      th.appendChild(em);
      renderLibrary(libBox, true);
      return;
    }
    state.current.messages.forEach(function (m) { th.appendChild(renderMessage(m)); });
    addFollowups();
    scrollDown();
  }

  // Quick follow-ups under the newest answer
  var FOLLOWUPS = [
    ['更简单一点', '请把刚才的内容改得更简单一些，适合程度较弱的学生。'],
    ['更详细', '请把刚才的内容写得更详细、更完整。'],
    ['加答案', '请为刚才的内容加上答案和简短解析。'],
    ['做成练习纸', '请把刚才的内容做成一份可打印的练习纸（带答案）。'],
    ['做成问答游戏', '请根据刚才的内容做一个课堂问答游戏。'],
    ['做成单词卡', '请从刚才的内容里挑出关键词，做成单词卡。'],
    ['翻译成中文', '请把刚才的内容翻译成中文。'],
    ['翻译成英文', 'Please translate the material above into English.']
  ];
  function addFollowups() {
    document.querySelectorAll('.followups').forEach(function (n) { n.remove(); });
    if (state.sending) return;
    var bubbles = $('thread').querySelectorAll('.msg.assistant .bubble');
    var last = bubbles[bubbles.length - 1];
    if (!last) return;
    var row = el('div', { class: 'followups', 'aria-label': '继续调整' }, FOLLOWUPS.map(function (f) {
      return el('button', { type: 'button', text: f[0], onclick: function () { if (state.sending) return; $('input').value = f[1]; updateCount(); send(); } });
    }));
    last.appendChild(row);
  }
  /** App requests carry long instructions for the assistant; the teacher sees the app name and their answers. */
  function shownUserText(s) {
    s = String(s || '');
    if (s.indexOf('【应用：') !== 0) return s;
    var lines = s.split('\n'), i = lines.indexOf('信息：');
    return i === -1 ? s : [lines[0]].concat(lines.slice(i + 1)).join('\n');
  }
  function renderMessage(m) {
    if (m.role === 'user') return el('div', { class: 'msg user' }, [el('div', { class: 'bubble', text: shownUserText(m.text) })]);
    var bubble = el('div', { class: 'bubble' });
    var body = el('div');
    if (m.text) body.appendChild(markdown(m.text));
    bubble.appendChild(body);
    (m.artifacts || []).forEach(function (a) { var n = renderArtifact(a); if (n) bubble.appendChild(n); });
    if (m.text) bubble.appendChild(messageActions(m, body));
    return el('div', { class: 'msg assistant' }, [bubble]);
  }
  function messageActions(m, body) {
    var copyBtn = el('button', { class: 'btn btn-sm', type: 'button', text: '复制', onclick: function () {
      var done = function () { copyBtn.textContent = '已复制'; setTimeout(function () { copyBtn.textContent = '复制'; }, 1500); };
      if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(m.text).then(done); else done();
    } });
    var title = function () { return (state.current && state.current.title) || 'ClassKit'; };
    return el('div', { class: 'actions' }, [copyBtn,
      el('button', { class: 'btn btn-sm', type: 'button', text: '下载 Word', onclick: function () { downloadDoc(body, title()); } }),
      el('button', { class: 'btn btn-sm', type: 'button', text: '打印 / 存为 PDF', onclick: function () { printNode(body, title()); } })]);
  }
  function scrollDown() { var m = $('msgs'); m.scrollTop = m.scrollHeight; }
  function setNote(text, bad) { var h = $('composeHint'); h.textContent = text; h.style.color = bad ? 'var(--bad-ink)' : ''; }

  // ---------- send
  function updateCount() { var n = $('input').value.length, max = info ? info.maxMessage : 4000; $('count').textContent = n > max * 0.8 ? n + '/' + max : ''; }
  $('input').addEventListener('input', updateCount);
  $('input').addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
    // Esc in the box stops an answer that is being written
    else if (e.key === 'Escape' && state.sending && state.controller) { e.preventDefault(); state.controller.abort(); }
  });
  $('sendBtn').onclick = function () { send(); };
  $('stopBtn').onclick = function () { if (state.controller) state.controller.abort(); };

  function send(newTitle) {
    var text = $('input').value.trim();
    if (!text || state.sending) return;
    if (creditsBlocked()) { drawCreditState(); return; } // out of credits: the notice above the box says what to do
    var tier = $('tier').value;
    // A chat kept the other way (browser vs cloud, e.g. Pro started or ended): continue it as a new
    // chat of the current kind, with the earlier messages sent along as context.
    if (state.current && !!state.current.cloud !== !!isCloud()) {
      var old = state.current;
      state.current = { id: isCloud() ? null : 'l' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), title: old.title, cloud: isCloud(), messages: old.messages.slice() };
    }
    if (!state.current) {
      state.current = { id: isCloud() ? null : 'l' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), title: (typeof newTitle === 'string' && newTitle ? newTitle : text.replace(/\s+/g, ' ')).slice(0, 40), cloud: isCloud(), messages: [] };
    }
    var conv = state.current;
    // Cloud chats already stored on the server need no history; everything else sends it.
    var history = conv.cloud && conv.id ? undefined : conv.messages.map(stripForStore);
    var userMsg = { role: 'user', text: text };
    var reply = { role: 'assistant', text: '', artifacts: [] };
    conv.messages.push(userMsg);
    $('input').value = ''; updateCount();
    drawThread();
    var thread = $('thread');
    var bubble = el('div', { class: 'bubble' });
    var body = el('div', {}, [el('div', { class: 'status', role: 'status', text: '思考中… (Thinking…)' })]);
    var arts = el('div');
    var status = el('div', { class: 'status' });
    bubble.appendChild(body); bubble.appendChild(arts); bubble.appendChild(status);
    thread.appendChild(el('div', { class: 'msg assistant' }, [bubble]));
    scrollDown();

    state.sending = true;
    document.querySelectorAll('.followups').forEach(function (n) { n.remove(); });
    state.controller = new AbortController();
    $('sendBtn').classList.add('hidden'); $('stopBtn').classList.remove('hidden');
    var pending = false;
    function paint() { pending = false; body.textContent = ''; if (reply.text) body.appendChild(markdown(reply.text)); var m = $('msgs'); if (m.scrollHeight - m.scrollTop - m.clientHeight < 160) scrollDown(); }
    function queuePaint() { if (!pending) { pending = true; requestAnimationFrame(paint); } }

    var payload = { tier: tier, message: text };
    if (conv.cloud && conv.id) payload.conversationId = conv.id;
    else if (conv.cloud) { payload.history = history; payload.title = conv.title; }
    else { payload.history = history; payload.profile = store(PROFILE_KEY) || {}; }

    var errorText = '';
    var expired = false;
    fetch('/api/assistant/chat', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: state.controller.signal })
      .then(function (r) {
        if (r.status === 401) { expired = true; errorText = t('gate.expired'); CK.account.refresh(); return; }
        if (!r.ok || !r.body) return r.json().catch(function () { return {}; }).then(function (j) { errorText = j.error || '出错了，请稍后再试。'; });
        var reader = r.body.getReader(), dec = new TextDecoder(), buf = '';
        function handle(ev) {
          if (ev.t === 'start') { if (ev.conversationId) conv.id = ev.conversationId; }
          else if (ev.t === 'text') { reply.text += ev.d; status.textContent = ''; queuePaint(); }
          else if (ev.t === 'tool') { status.textContent = ev.label || '处理中…'; }
          else if (ev.t === 'artifact') { reply.artifacts.push(ev.a); var n = renderArtifact(ev.a); if (n) arts.appendChild(n); status.textContent = ''; scrollDown(); }
          else if (ev.t === 'notice') { status.textContent = ev.message; }
          else if (ev.t === 'error') { errorText = ev.message; }
          else if (ev.t === 'done') {
            if (ev.balance != null) { info.balance = ev.balance; drawBalance(); drawCreditState(); CK.account.update({ credits: ev.balance }); }
            if (ev.cost && ev.cost !== '0') status.textContent = '本次消耗 ' + ev.cost + ' 点 (credits used)';
          }
        }
        function pump() {
          return reader.read().then(function (x) {
            if (x.done) return;
            buf += dec.decode(x.value, { stream: true });
            var k;
            while ((k = buf.indexOf('\n\n')) >= 0) {
              var chunk = buf.slice(0, k); buf = buf.slice(k + 2);
              chunk.split('\n').forEach(function (line) { if (line.indexOf('data:') === 0) { try { handle(JSON.parse(line.slice(5))); } catch (e) {} } });
            }
            return pump();
          });
        }
        return pump();
      })
      .catch(function (e) { if (e.name !== 'AbortError') errorText = '网络错误，没有收到完整的回答。 (Network error.)'; })
      .then(function () {
        paint();
        if (errorText) {
          status.textContent = errorText;
          status.className = 'status err';
          status.setAttribute('role', 'alert');
          // Not enough credits (the server's text says 点数不足): the same help as the notice above the box
          if (/点数不足/.test(errorText) && !expired) { refreshInfo(); status.parentNode.appendChild(creditButtons()); }
          if (expired) status.parentNode.appendChild(el('div', { class: 'notice-actions' }, [el('a', { class: 'btn btn-sm btn-primary', href: '/account?next=%2Fassistant', text: t('gate.login') })]));
        }
        if (reply.text) bubble.insertBefore(messageActions(reply, body), status);
        if (reply.text || reply.artifacts.length) conv.messages.push(reply);
        else if (conv.messages[conv.messages.length - 1] === userMsg && !conv.cloud) conv.messages.pop(); // nothing came back
        if (!conv.cloud) {
          conv.updatedAt = Date.now();
          state.convs = [conv].concat(state.convs.filter(function (c) { return c.id !== conv.id; }));
          saveLocal(); drawList();
        } else {
          refreshList();
        }
        state.sending = false; state.controller = null;
        if (reply.text || reply.artifacts.length) addFollowups();
        $('sendBtn').classList.remove('hidden'); $('stopBtn').classList.add('hidden');
        $('input').focus();
      });
  }

  // ---------- my class
  $('profileBtn').onclick = function () {
    var fill = function (p) {
      p = p || {};
      $('pGrade').value = p.grade || ''; $('pSubject').value = p.subject || ''; $('pSize').value = p.classSize || '';
      $('pLang').value = p.language || ''; $('pNotes').value = p.notes || '';
      $('profileWhere').textContent = t(isCloud() ? 'asst.profile.whereCloud' : 'asst.profile.whereLocal');
      $('profileDlg').showModal();
    };
    if (isCloud()) api('GET', '/api/assistant/profile').then(function (x) { fill(x.ok ? x.j.profile : {}); });
    else fill(store(PROFILE_KEY));
  };
  $('profileForm').addEventListener('submit', function (e) {
    if (e.submitter && e.submitter.value !== 'save') return;
    var p = { grade: $('pGrade').value.trim(), subject: $('pSubject').value.trim(), classSize: $('pSize').value.trim(), language: $('pLang').value.trim(), notes: $('pNotes').value.trim() };
    profileCache = p;
    if (isCloud()) api('POST', '/api/assistant/profile', { profile: p }).then(function (x) { if (!x.ok) alert(x.j.error || '保存失败'); });
    else store(PROFILE_KEY, p);
  });

  // ---------- start
  function drawBalance() {
    var box = $('balance');
    box.textContent = '';
    if (!info) return;
    if (info.admin) { box.textContent = t('asst.admin'); box.classList.remove('is-low'); return; }
    box.appendChild(document.createTextNode(t('nav.creditsShort', { n: '' }).replace(/\s+$/, '') + ' '));
    box.appendChild(el('b', { text: info.balance }));
    box.classList.toggle('is-low', Number(info.balance) <= 0);
  }

  // Model choices. The server's own (Chinese) tier names are not shown: the labels come from the dictionary.
  function drawTier() {
    var sel = $('tier');
    var keep = sel.value;
    sel.textContent = '';
    ['basic', 'pro'].forEach(function (k) {
      var ti = info.tiers[k];
      var label = t('asst.tier.' + k) + (!ti.available ? ' (' + t('asst.tier.unavailable') + ')' : (!ti.allowed ? ' (' + t('asst.tier.needPro') + ')' : ''));
      var o = el('option', { value: k, text: label });
      if (!ti.available || !ti.allowed) o.disabled = true;
      sel.appendChild(o);
    });
    if (keep) sel.value = keep;
    // Pro model not usable for this member (and it exists): point to the Pro page
    $('tierLink').classList.toggle('hidden', !(info.tiers.pro.available && !info.tiers.pro.allowed));
  }

  function drawStorageNote() {
    var box = $('storageNote');
    box.textContent = '';
    if (!info) return;
    if (isCloud()) { box.textContent = t('asst.storage.cloud'); return; }
    box.appendChild(document.createTextNode('💻 ' + t('gate.pro.cloud') + ' '));
    box.appendChild(el('a', { href: '/account#plan', text: t('nav.learnPro') }));
  }

  // Out of credits: a notice above the box, and the send button is disabled (the server stays the real judge).
  function creditsBlocked() { return !!info && !info.admin && Number(info.balance) <= 0; }
  function creditButtons() {
    return el('div', { class: 'notice-actions' }, [
      el('a', { class: 'btn btn-sm', href: '/account#invite', text: t('gate.credits.invite') }),
      el('button', { class: 'btn btn-sm', type: 'button', text: t('gate.credits.refresh'), onclick: function () { refreshInfo(); } })
    ]);
  }
  function drawCreditState() {
    var box = $('creditNotice');
    var blocked = creditsBlocked();
    box.textContent = '';
    box.classList.toggle('hidden', !blocked);
    if (blocked) {
      box.appendChild(el('span', { class: 'notice-icon', 'aria-hidden': 'true', text: '⚠️' }));
      box.appendChild(el('div', {}, [
        el('span', { class: 'notice-title', text: t('gate.credits.title') }),
        el('span', { text: t('gate.credits.asst', { balance: info.balance }) }),
        creditButtons()
      ]));
      $('sendBtn').setAttribute('aria-describedby', 'creditNotice');
    } else {
      $('sendBtn').removeAttribute('aria-describedby');
    }
    $('sendBtn').disabled = blocked;
  }
  /** Ask the server for the current balance (after inviting friends, or when coming back to this tab). */
  function refreshInfo() {
    return api('GET', '/api/assistant/info').then(function (x) {
      if (!x.ok || !x.j.loggedIn || !info) return;
      info.balance = x.j.balance;
      info.admin = x.j.admin;
      drawBalance();
      drawCreditState();
      CK.account.update({ credits: x.j.balance });
    }).catch(function () {});
  }
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') refreshInfo(); });

  document.addEventListener('ck:lang', function () {
    if (!info) return;
    drawTier(); drawBalance(); drawStorageNote(); drawCreditState(); drawList();
    if (!state.sending && (!state.current || !state.current.messages.length)) drawThread();
  });

  function showOnly(which) {
    ['asstLoading', 'asstFail', 'gate', 'app'].forEach(function (id) { $(id).classList.toggle('hidden', id !== which); });
  }
  $('asstRetry').onclick = function () { location.reload(); };
  showOnly('asstLoading');
  var slow = setTimeout(function () { if (!info) showOnly('asstFail'); }, 10000);

  api('GET', '/api/assistant/info').then(function (x) {
    clearTimeout(slow);
    if (x.status === 401 || (x.ok && !x.j.loggedIn)) { showOnly('gate'); return; }
    if (!x.ok) { showOnly('asstFail'); return; }
    info = x.j;
    showOnly('app');
    var sel = $('tier');
    drawTier();
    var saved = store('ck.assistant.tier');
    sel.value = saved && info.tiers[saved] && info.tiers[saved].available && info.tiers[saved].allowed ? saved : 'basic';
    sel.onchange = function () { store('ck.assistant.tier', sel.value); };
    if (!info.tiers.basic.available && !info.tiers.pro.available) setNote(t('asst.err.notAvailable'), true);
    drawStorageNote();
    drawBalance();
    drawCreditState();
    CK.account.update({ credits: info.balance });
    if (isCloud()) api('GET', '/api/assistant/profile').then(function (x) { if (x.ok) profileCache = x.j.profile || {}; });
    else profileCache = store(PROFILE_KEY) || {};
    refreshList().then(function () { drawThread(); });
  }).catch(function () { clearTimeout(slow); showOnly('asstFail'); });
})();
