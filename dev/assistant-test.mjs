// End-to-end test of the classroom assistant against a FAKE chat + image upstream on localhost.
// No real API is called and nothing is paid for. Uses its own files under dev/data/as-test* (git-ignored).
//   node --no-warnings dev/assistant-test.mjs
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { writeFileSync, rmSync, mkdirSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DATA = resolve('dev/data');
const DB = resolve(DATA, 'as-test.db');
const CFG = resolve(DATA, 'as-test-config.json');
const PORT = 8796;
mkdirSync(DATA, { recursive: true });
for (const f of [DB, DB + '-wal', DB + '-shm']) rmSync(f, { force: true });

// ---------------------------------------------------------------- fake upstream (chat + images)
const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const calls = [];   // every upstream request: { url, auth, body }
const plan = [];    // planned replies for the next chat calls (first in, first out); empty = plain default text
const DEFAULT_CHUNKS = ['Hello ', 'teacher', ', ready to help!'];
const USAGE = { prompt_tokens: 1000, completion_tokens: 500 };
const sse = (res, obj) => res.write('data: ' + (typeof obj === 'string' ? obj : JSON.stringify(obj)) + '\n\n');
const chatCalls = () => calls.filter(c => c.url.endsWith('/chat/completions'));
const imageCalls = () => calls.filter(c => c.url.endsWith('/images/generations'));

const upstream = http.createServer((req, res) => {
  let raw = '';
  req.on('data', c => (raw += c));
  req.on('end', () => {
    let body = null;
    try { body = JSON.parse(raw); } catch {}
    calls.push({ url: req.url, auth: req.headers.authorization, body });
    if (req.headers.authorization !== 'Bearer test-key-123') { res.writeHead(401); return res.end('bad key'); }
    if (req.url === '/img/v1/images/generations') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ data: [{ b64_json: PNG_B64 }] }));
    }
    if (req.url === '/chat/v1/chat/completions') {
      const p = plan.shift() || { kind: 'text', chunks: DEFAULT_CHUNKS };
      if (p.kind === 'status') { res.writeHead(p.code, { 'content-type': 'text/plain' }); return res.end('overloaded fake upstream test-key-123'); }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      if (p.kind === 'slow') {
        sse(res, { choices: [{ delta: { content: 'slow start ' } }] });
        const t = setTimeout(() => { sse(res, { choices: [], usage: USAGE }); sse(res, '[DONE]'); res.end(); }, 8000);
        res.on('close', () => clearTimeout(t));
        return;
      }
      if (p.kind === 'text') {
        for (const c of p.chunks) sse(res, { choices: [{ delta: { content: c } }] });
        sse(res, { choices: [{ delta: {}, finish_reason: 'stop' }] });
      } else if (p.kind === 'tools') {
        if (p.text) sse(res, { choices: [{ delta: { content: p.text } }] });
        p.calls.forEach((c, index) => {
          const args = typeof c.args === 'string' ? c.args : JSON.stringify(c.args);
          sse(res, { choices: [{ delta: { tool_calls: [{ index, id: c.id, type: 'function', function: { name: c.name, arguments: '' } }] } }] });
          const third = Math.ceil(args.length / 3);
          for (let i = 0; i < args.length; i += third) {
            sse(res, { choices: [{ delta: { tool_calls: [{ index, function: { arguments: args.slice(i, i + third) } }] } }] });
          }
        });
        sse(res, { choices: [{ delta: {}, finish_reason: 'tool_calls' }] });
      }
      sse(res, { choices: [], usage: p.usage || USAGE });
      sse(res, '[DONE]');
      return res.end();
    }
    res.writeHead(404); res.end('nope');
  });
});
await new Promise(r => upstream.listen(0, '127.0.0.1', r));
const up = `http://127.0.0.1:${upstream.address().port}`;
const keyFile = (name, path) => {
  const f = resolve(DATA, `as-test-${name}.json`);
  writeFileSync(f, JSON.stringify({ base_url: up + path, api_key: 'test-key-123' }));
  return f;
};
writeFileSync(CFG, JSON.stringify({
  host: '127.0.0.1', port: PORT, siteDir: resolve('.'), dataFile: DB, secureCookie: false, trustProxy: false,
  tzOffsetHours: -5, mail: { provider: 'log' }, signupBonus: '0', // these tests count exact balances
  assistant: {
    basic: [{ name: 'main', keyFile: keyFile('chat-basic', '/chat'), model: 'fake-basic' }],
    pro: [{ name: 'main', keyFile: keyFile('chat-pro', '/chat'), model: 'fake-pro' }],
    pricing: { basic: { input: '1', output: '4', cacheRead: '0.056', cacheWrite: '0.035' }, pro: { input: '2', output: '8' } },
  },
  workbench: { basic: [{ name: 'img', keyFile: keyFile('img', '/img'), format: 'grok' }], basicCost: '0.1', proCost: '0.12' },
}));

// ---------------------------------------------------------------- server process + helpers
let log = '';
let server;
async function startServer() {
  server = spawn(process.execPath, ['--no-warnings', 'server/node-server.mjs'], { env: { ...process.env, CK_CONFIG: CFG } });
  server.stdout.on('data', d => (log += d));
  server.stderr.on('data', d => (log += d));
  for (let i = 0; i < 50; i++) {
    try { await fetch(`http://127.0.0.1:${PORT}/account`); return; } catch { await new Promise(r => setTimeout(r, 100)); }
  }
  throw new Error('server did not start\n' + log);
}
async function stopServer() {
  server.kill();
  await new Promise(r => server.on('exit', r));
}

const base = `http://127.0.0.1:${PORT}`;
async function call(method, path, body, cookie) {
  const headers = {};
  if (body) headers['content-type'] = 'application/json';
  if (cookie) headers.cookie = cookie;
  const r = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let j = null;
  try { j = JSON.parse(text); } catch {}
  const set = r.headers.get('set-cookie');
  return { status: r.status, j, text, cookie: set ? set.split(';')[0] : null };
}
function lastCode(email) {
  const re = new RegExp(`to=${email.replace(/[.@+]/g, '\\$&')}[^\\n]*\\n你的验证码是 (\\d{6})`, 'g');
  let m, code = null;
  while ((m = re.exec(log))) code = m[1];
  return code;
}
async function register(email) {
  assert.equal((await call('POST', '/api/account/register/send-code', { email })).status, 204);
  const code = lastCode(email);
  assert.ok(code, 'code printed in dev log');
  const r = await call('POST', '/api/account/register', { email, code, password: 'abc12345', agree: true });
  assert.equal(r.status, 201, r.text);
  return r.cookie;
}
const env = { ...process.env, CK_CONFIG: CFG };
const admin = (...args) => execFileSync(process.execPath, ['--no-warnings', 'server/credits-admin.mjs', ...args], { env, stdio: 'pipe' });
const grantPro = (email) => execFileSync(process.execPath, ['--no-warnings', 'server/grant-pro.mjs', 'grant', email, '30'], { env, stdio: 'pipe' });
const me = async (cookie) => (await call('GET', '/api/account/me', null, cookie)).j.credits;
const history = async (cookie) => (await call('GET', '/api/account/credits', null, cookie)).j.history;

function parseEvents(text) {
  return text.split('\n\n').map(s => s.trim()).filter(s => s.startsWith('data:')).map(s => JSON.parse(s.slice(5)));
}
/** POST /api/assistant/chat. Streams -> { status, events, text }, anything else -> { status, j }. */
async function chat(cookie, body, signal) {
  const headers = { 'content-type': 'application/json' };
  if (cookie) headers.cookie = cookie;
  const r = await fetch(base + '/api/assistant/chat', { method: 'POST', headers, body: JSON.stringify(body), signal });
  const text = await r.text();
  if (String(r.headers.get('content-type')).startsWith('text/event-stream')) {
    const events = parseEvents(text);
    return { status: r.status, events, text: events.filter(e => e.t === 'text').map(e => e.d).join(''), done: events.find(e => e.t === 'done') };
  }
  let j = null;
  try { j = JSON.parse(text); } catch {}
  return { status: r.status, j, text };
}
/** Asserts that the newest k history rows are new (the older ones are unchanged) and returns them. */
function newRows(before, after, k) {
  assert.deepEqual(after.slice(k), before.slice(0, after.length - k), 'older history rows unchanged');
  return after.slice(0, k);
}
const toolCall = (id, name, args) => ({ id, name, args });
const sysOf = (c) => c.body.messages[0].content;

let passed = 0;
const ok = (label) => { passed++; console.log('  ✓ ' + label); };
const reset = () => { calls.length = 0; plan.length = 0; };

try {
  await startServer();
  assert.match(log, /\[assistant\] basic: main/);

  // 1. Not logged in
  let r = await call('GET', '/api/assistant/info');
  assert.equal(r.j.loggedIn, false); assert.equal(r.j.balance, null);
  r = await chat(null, { message: 'hi' });
  assert.equal(r.status, 401); assert.equal(calls.length, 0);
  ok('anonymous: info says not logged in; chat -> 401, upstream not called');

  // 2. A free member
  const A = await register('a@as.test');
  admin('add', 'a@as.test', '5');
  r = await call('GET', '/api/assistant/info', null, A);
  assert.equal(r.j.loggedIn, true); assert.equal(r.j.tiers.basic.available, true); assert.equal(r.j.tiers.basic.allowed, true);
  assert.equal(r.j.tiers.pro.allowed, false); assert.equal(r.j.storage, 'local'); assert.equal(r.j.balance, '5');
  for (const secret of ['fake-basic', 'fake-pro', 'test-key', 'chat/completions', '127.0.0.1']) assert.ok(!r.text.includes(secret), 'info leaks ' + secret);
  ok('info: basic available+allowed, pro not allowed, storage local, no upstream names leaked');

  // 3. Plain chat (basic), exact cost, one ledger row
  reset();
  const h0 = await history(A);
  r = await chat(A, { message: 'Hi there' });
  assert.equal(r.status, 200);
  const kinds = r.events.map(e => e.t);
  assert.equal(kinds[0], 'start'); assert.equal(kinds.at(-1), 'done');
  assert.ok(kinds.filter(k => k === 'text').length >= 3);
  assert.deepEqual([...new Set(kinds)], ['start', 'text', 'done']);
  assert.equal(r.text, DEFAULT_CHUNKS.join(''));
  assert.equal(r.events[0].conversationId, null); assert.equal(r.events[0].storage, 'local');
  assert.equal(chatCalls().length, 1);
  const b = chatCalls()[0].body;
  assert.equal(b.model, 'fake-basic'); assert.equal(b.reasoning_effort, 'medium'); assert.equal(b.stream, true);
  assert.equal(b.stream_options.include_usage, true);
  assert.equal(b.messages[0].role, 'system');
  assert.ok(b.messages[0].content.includes('ClassKit 课堂助手'));
  assert.match(b.messages[0].content, /Do not say which company, AI model/);
  assert.equal(b.messages.at(-1).content, 'Hi there');
  assert.ok(Array.isArray(b.tools) && b.tools.length === 10);
  assert.equal(r.done.cost, '0.003'); assert.equal(r.done.balance, '4.997');
  const h1 = await history(A);
  const rows = newRows(h0, h1, 1);
  assert.equal(rows[0].kind, 'chat'); assert.equal(rows[0].delta, '-0.003');
  assert.equal(await me(A), '4.997');
  ok('plain chat: events start..text..done, request fields right, cost 0.003, exactly one chat row');

  // 4. History + profile come from the browser; nothing stored
  reset();
  r = await chat(A, {
    message: 'And now?',
    history: [{ role: 'user', text: 'first question' }, { role: 'assistant', text: 'first answer' }],
    profile: { grade: 'Grade 3 science' },
  });
  assert.equal(r.status, 200);
  const m4 = chatCalls()[0].body.messages;
  assert.deepEqual(m4.slice(1).map(m => [m.role, m.content]), [['user', 'first question'], ['assistant', 'first answer'], ['user', 'And now?']]);
  assert.ok(m4[0].content.includes('Grade / age: Grade 3 science'));
  r = await call('GET', '/api/assistant/conversations', null, A);
  assert.equal(r.status, 200); assert.deepEqual(r.j.items, []);
  ok('free member: browser history and profile reach the model; nothing stored server-side');

  // 5. Pro model refused for a free member
  reset();
  r = await chat(A, { message: 'hi', tier: 'pro' });
  assert.equal(r.status, 403); assert.equal(calls.length, 0);
  ok('pro model for a free member -> 403, upstream not called');

  // 6. Tool loop: worksheet + quiz + link in one reply, then plain text
  reset();
  const hb6 = await history(A);
  plan.push({
    kind: 'tools', text: 'Working on it. ',
    calls: [
      toolCall('call_ws', 'create_worksheet', {
        title: 'Fractions', subtitle: 'Grade 4', instructions: 'Show your work.',
        sections: [
          { heading: 'Part A', questions: [{ question: 'What is 1/2 + 1/2?', options: ['1', '2', '', 'x'], answer: '1', lines: 99 }, { question: '' }] },
          { heading: 'Empty', questions: [] },
        ],
      }),
      toolCall('call_qz', 'create_quiz', {
        title: 'Quick quiz',
        questions: [{ question: 'Pick one', options: ['a', 'b', 'c'], answer_index: 9, explanation: 'because' }, { question: 'Bad', options: ['only'], answer_index: 0 }],
      }),
      toolCall('call_tm', 'open_classroom_tool', { tool: 'timer', minutes: 5, task: 'Group talk' }),
    ],
  });
  plan.push({ kind: 'text', chunks: ['Done'] });
  r = await chat(A, { message: 'make stuff' });
  assert.equal(r.status, 200);
  const arts = r.events.filter(e => e.t === 'artifact').map(e => e.a);
  assert.deepEqual(arts.map(a => a.type), ['worksheet', 'quiz', 'link']);
  assert.equal(arts[0].title, 'Fractions');
  assert.equal(arts[0].sections.length, 1); assert.equal(arts[0].sections[0].questions.length, 1);
  assert.deepEqual(arts[0].sections[0].questions[0].options, ['1', '2', 'x']);
  assert.equal(arts[0].sections[0].questions[0].lines, 12);
  assert.equal(arts[1].questions.length, 1); assert.equal(arts[1].questions[0].answer, 2);
  assert.ok(arts[2].href.startsWith('/tools/timer.html?minutes=5'), arts[2].href);
  assert.equal(arts[2].href, '/tools/timer.html?minutes=5&task=Group+talk');
  assert.equal(arts[2].tool, 'timer');
  assert.equal(r.events.filter(e => e.t === 'tool').length, 3);
  assert.equal(r.text, 'Working on it. Done');
  assert.equal(chatCalls().length, 2);
  const m6 = chatCalls()[1].body.messages;
  const asst = m6.find(m => m.role === 'assistant' && m.tool_calls);
  assert.ok(asst, 'assistant message with tool_calls');
  assert.deepEqual(asst.tool_calls.map(c => [c.id, c.function.name]), [['call_ws', 'create_worksheet'], ['call_qz', 'create_quiz'], ['call_tm', 'open_classroom_tool']]);
  assert.equal(JSON.parse(asst.tool_calls[2].function.arguments).task, 'Group talk', 'split argument pieces were joined');
  const toolMsgs = m6.filter(m => m.role === 'tool');
  assert.deepEqual(toolMsgs.map(m => m.tool_call_id), ['call_ws', 'call_qz', 'call_tm']);
  assert.ok(toolMsgs.every(m => JSON.parse(m.content).ok === true));
  assert.equal(r.done.cost, '0.006');
  const rows6 = newRows(hb6, await history(A), 2);
  assert.deepEqual(rows6.map(x => x.kind), ['chat', 'chat']);
  ok('tool loop: worksheet/quiz/link artifacts cleaned, tool messages sent back, two chat rows (0.006)');

  // 7. Injection through tool arguments
  reset();
  plan.push({
    kind: 'tools',
    calls: [
      toolCall('bad1', 'open_classroom_tool', { tool: 'https://evil.example' }),
      toolCall('bad2', 'open_classroom_tool', { tool: '__proto__' }),
      toolCall('bad3', 'open_classroom_tool', { tool: 'constructor' }),
      toolCall('bad4', 'no_such_tool', {}),
      toolCall('bad5', 'create_quiz', '{not json'),
    ],
  });
  plan.push({ kind: 'text', chunks: ['ok'] });
  r = await chat(A, { message: 'try bad tools' });
  assert.equal(r.status, 200);
  assert.equal(r.events.filter(e => e.t === 'artifact').length, 0);
  const t7 = chatCalls()[1].body.messages.filter(m => m.role === 'tool');
  assert.equal(t7.length, 5);
  assert.ok(t7.every(m => JSON.parse(m.content).ok === false), t7.map(m => m.content).join('|'));
  ok('bad tool arguments (url, __proto__, unknown tool, invalid JSON): no artifact, tool result ok:false');

  // 7b. New tools: document, comments, flashcards, class board, point buttons (cleaned and capped)
  reset();
  plan.push({
    kind: 'tools',
    calls: [
      toolCall('d1', 'create_document', { title: 'Plan', subtitle: 'Gr 4', sections: [{ heading: 'Goals', body: '- I can add' }, { heading: '', body: '' }, 'junk'] }),
      toolCall('c1', 'create_comments', { items: [{ label: 'A', comment: '[Name] works hard.' }, { label: 'B', comment: '' }] }),
      toolCall('f1', 'create_flashcards', { title: 'Words', cards: [{ front: 'cat', back: 'gato', example: 'The cat sleeps.' }, { front: 'dog' }] }),
      toolCall('b1', 'post_to_class_board', { homework: 'p. 12', notice: '' }),
      toolCall('p1', 'add_class_point_buttons', { buttons: [{ icon: '📚', label: 'Homework', points: 99 }, { label: 'Kind', points: -9 }, { label: '', points: 1 }, { label: 'Zero', points: 0 }] }),
      toolCall('b2', 'post_to_class_board', {}),
    ],
  });
  plan.push({ kind: 'text', chunks: ['ok'] });
  r = await chat(A, { message: 'new tools' });
  assert.equal(r.status, 200);
  const a7 = r.events.filter(e => e.t === 'artifact').map(e => e.a);
  assert.deepEqual(a7.map(a => a.type), ['document', 'comments', 'flashcards', 'board', 'points']);
  assert.equal(a7[0].sections.length, 1); assert.equal(a7[0].sections[0].body, '- I can add');
  assert.deepEqual(a7[1].items, [{ label: 'A', comment: '[Name] works hard.' }]);
  assert.deepEqual(a7[2].cards, [{ front: 'cat', back: 'gato', example: 'The cat sleeps.' }]);
  assert.deepEqual(a7[3], { type: 'board', homework: 'p. 12', notice: '' });
  assert.deepEqual(a7[4].buttons.map(b => [b.icon, b.label, b.points]), [['📚', 'Homework', 5], ['⭐', 'Kind', -5], ['⭐', 'Zero', 1]]);
  const t7b = chatCalls()[1].body.messages.filter(m => m.role === 'tool').map(m => JSON.parse(m.content).ok);
  assert.deepEqual(t7b, [true, true, true, true, true, false], 'empty board post refused');
  assert.ok(chatCalls()[0].body.tools.length >= 10, 'all tools offered');
  ok('new tools: document / comments / flashcards / board / point buttons cleaned and capped; empty board post refused');

  // 7c. Follow-ups see what was made: artifact content goes into the history (browser history is untrusted)
  reset();
  r = await chat(A, {
    message: 'Make it simpler',
    history: [
      { role: 'user', text: 'worksheet please' },
      { role: 'assistant', text: 'Here it is.', artifacts: [
        { type: 'worksheet', title: 'Fractions', sections: [{ heading: 'A', questions: [{ question: 'What is 1/2 + 1/4?', answer: '3/4' }] }] },
        { type: 'comments', items: [{ label: 'A', comment: 'Great job' }] },
        { type: 'document', sections: 'not an array' },
        { type: 'image', prompt: 'x', data: 'AAAA' },
      ] },
    ],
  });
  assert.equal(r.status, 200);
  const h7 = chatCalls()[0].body.messages.find(m => m.role === 'assistant').content;
  assert.ok(h7.includes('What is 1/2 + 1/4? → 3/4'), h7);
  assert.ok(h7.includes('A: Great job'), h7);
  assert.ok(h7.includes('[document was shown to the teacher]'), 'malformed artifact becomes a note: ' + h7);
  assert.ok(!h7.includes('AAAA'), 'image data never sent back');
  ok('history: artifact content reaches the model for follow-ups; malformed artifacts and image data handled');

  // 8. Image tool
  reset();
  const hb8 = await history(A);
  const before8 = Number(await me(A));
  plan.push({ kind: 'tools', calls: [toolCall('img1', 'generate_image', { prompt: 'a friendly cell diagram', aspect: '1:1' })] });
  plan.push({ kind: 'text', chunks: ['Here is your picture.'] });
  r = await chat(A, { message: 'draw a cell' });
  assert.equal(r.status, 200);
  const imgArt = r.events.filter(e => e.t === 'artifact').map(e => e.a);
  assert.equal(imgArt.length, 1); assert.equal(imgArt[0].type, 'image'); assert.equal(imgArt[0].mime, 'image/png');
  assert.equal(imgArt[0].data, PNG_B64); assert.equal(imgArt[0].cost, '0.1');
  assert.equal(imageCalls().length, 1);
  assert.equal(imageCalls()[0].body.prompt, 'a friendly cell diagram'); assert.equal(imageCalls()[0].body.aspect_ratio, '1:1');
  const rows8 = newRows(hb8, await history(A), 3);
  assert.deepEqual(rows8.map(x => x.kind + ' ' + x.delta).sort(), ['chat -0.003', 'chat -0.003', 'spend -0.1']);
  assert.equal(r.done.cost, '0.006');
  assert.equal(Number(await me(A)).toFixed(3), (before8 - 0.106).toFixed(3), 'balance went down by 0.1 + 0.006');
  ok('image tool: image artifact (png, base64), charged as a normal image (spend -0.1) plus two chat rows');

  // 9. Pro member: cloud storage
  const P = await register('p@as.test');
  grantPro('p@as.test'); admin('add', 'p@as.test', '5');
  r = await call('GET', '/api/assistant/info', null, P);
  assert.equal(r.j.pro, true); assert.equal(r.j.storage, 'cloud'); assert.equal(r.j.tiers.pro.allowed, true);
  reset();
  plan.push({ kind: 'tools', calls: [toolCall('pimg', 'generate_image', { prompt: 'a volcano' })] });
  plan.push({ kind: 'text', chunks: ['Here is ', 'the volcano.'] });
  r = await chat(P, { message: 'volcano picture please', history: [{ role: 'user', text: 'FAKE-CLIENT-HISTORY' }] });
  assert.equal(r.status, 200);
  const convId = r.events[0].conversationId;
  assert.match(convId, /^[0-9a-f]{24}$/); assert.equal(r.events[0].storage, 'cloud');
  // A NEW cloud conversation may continue one kept in the browser: its history is used as context (not stored).
  assert.equal(chatCalls()[0].body.messages[1].content, 'FAKE-CLIENT-HISTORY');
  r = await call('GET', '/api/assistant/conversations', null, P);
  assert.equal(r.j.items.length, 1); assert.equal(r.j.items[0].id, convId); assert.equal(r.j.items[0].title, 'volcano picture please');
  r = await call('GET', '/api/assistant/conversations/' + convId, null, P);
  assert.equal(r.status, 200); assert.equal(r.j.messages.length, 2);
  assert.equal(r.j.messages[0].role, 'user'); assert.equal(r.j.messages[0].text, 'volcano picture please');
  assert.equal(r.j.messages[1].role, 'assistant'); assert.equal(r.j.messages[1].text, 'Here is the volcano.');
  assert.equal(r.j.messages[1].artifacts.length, 1);
  assert.equal(r.j.messages[1].artifacts[0].type, 'image'); assert.ok(!('data' in r.j.messages[1].artifacts[0]));
  assert.ok(!r.text.includes(PNG_B64), 'image data not stored');
  assert.ok(!r.text.includes('FAKE-CLIENT-HISTORY'), 'browser history not stored');
  // second message in the same conversation: history from the database
  reset();
  r = await chat(P, { message: 'another one', conversationId: convId, history: [{ role: 'user', text: 'FAKE-CLIENT-HISTORY' }] });
  assert.equal(r.status, 200); assert.equal(r.events[0].conversationId, convId);
  const m9 = chatCalls()[0].body.messages;
  assert.deepEqual(m9.slice(1).map(m => m.role), ['user', 'assistant', 'user']);
  assert.equal(m9[1].content, 'volcano picture please');
  assert.ok(m9[2].content.includes('Here is the volcano.') && m9[2].content.includes('was shown to the teacher'));
  assert.ok(!JSON.stringify(m9).includes('FAKE-CLIENT-HISTORY'));
  assert.equal((await call('GET', '/api/assistant/conversations/' + convId, null, P)).j.messages.length, 4);
  // unknown conversation id
  r = await chat(P, { message: 'x', conversationId: 'a'.repeat(24) });
  assert.equal(r.status, 404);
  // rename
  assert.equal((await call('POST', `/api/assistant/conversations/${convId}/rename`, { title: '  My volcano  ' }, P)).status, 200);
  assert.equal((await call('GET', '/api/assistant/conversations', null, P)).j.items[0].title, 'My volcano');
  assert.equal((await call('POST', `/api/assistant/conversations/${convId}/rename`, { title: '   ' }, P)).status, 400);
  // another member
  const B = await register('b@as.test');
  assert.equal((await call('GET', '/api/assistant/conversations/' + convId, null, B)).status, 404);
  assert.equal((await call('POST', `/api/assistant/conversations/${convId}/rename`, { title: 'hacked' }, B)).status, 404);
  assert.equal((await call('POST', `/api/assistant/conversations/${convId}/delete`, {}, B)).status, 404);
  assert.deepEqual((await call('GET', '/api/assistant/conversations', null, B)).j.items, []);
  assert.equal((await call('GET', '/api/assistant/conversations/' + convId, null, P)).j.title, 'My volcano');
  assert.equal((await call('GET', '/api/assistant/conversations/' + convId)).status, 401);
  // delete
  assert.equal((await call('POST', `/api/assistant/conversations/${convId}/delete`, {}, P)).status, 200);
  assert.deepEqual((await call('GET', '/api/assistant/conversations', null, P)).j.items, []);
  assert.equal((await call('GET', '/api/assistant/conversations/' + convId, null, P)).status, 404);
  ok('Pro: cloud storage, 24-hex id, listed, image stored without data, history from DB, rename/delete, other member gets 404');

  // 10. Pro profile
  assert.equal((await call('POST', '/api/assistant/profile', { profile: { grade: '5th grade' } }, B)).status, 403);
  assert.equal((await call('POST', '/api/assistant/profile', { profile: { grade: '5th grade', subject: 'math' } }, P)).status, 200);
  assert.equal((await call('GET', '/api/assistant/profile', null, P)).j.profile.grade, '5th grade');
  reset();
  r = await chat(P, { message: 'plan a lesson' });
  assert.equal(r.status, 200);
  assert.ok(sysOf(chatCalls()[0]).includes('5th grade'));
  ok('profile: free member POST -> 403; Pro profile saved and used in the system message');

  // 11. Not enough credits
  const Z = await register('z@as.test');
  reset();
  r = await chat(Z, { message: 'hello' });
  assert.equal(r.status, 402); assert.equal(calls.length, 0);
  ok('0 credits -> 402 before streaming, upstream not called');

  // 12. Upstream 503 (only upstream)
  const E = await register('e@as.test');
  admin('add', 'e@as.test', '2');
  reset();
  plan.push({ kind: 'status', code: 503 });
  const he0 = await history(E);
  r = await chat(E, { message: 'will fail' });
  assert.equal(r.status, 200);
  const err = r.events.find(e => e.t === 'error');
  assert.ok(err, 'error event');
  for (const bad of ['HTTP', 'fake', 'test-key', '503']) assert.ok(!err.message.includes(bad), 'error leaks ' + bad + ': ' + err.message);
  assert.equal(r.done.cost, '0'); assert.equal(r.done.balance, '2');
  assert.equal(await me(E), '2');
  const he1 = await history(E);
  assert.ok(!he1.some(h => h.kind === 'chat'), 'no chat row');
  assert.ok(he1.every(h => h.kind !== 'spend'), JSON.stringify(he1));
  void he0;
  ok('upstream 503: error event without internals, credits fully refunded, no chat row');

  // 13. Busy rule and client abort
  reset();
  plan.push({ kind: 'slow' });
  const ctl = new AbortController();
  const first = await fetch(base + '/api/assistant/chat', {
    method: 'POST', headers: { 'content-type': 'application/json', cookie: E }, body: JSON.stringify({ message: 'slow one' }), signal: ctl.signal,
  });
  assert.equal(first.status, 200);
  const reader = first.body.getReader();
  let seen = '';
  const dec = new TextDecoder();
  while (!seen.includes('slow start')) {
    const { value, done } = await reader.read();
    assert.ok(!done, 'stream ended early');
    seen += dec.decode(value, { stream: true });
  }
  r = await chat(E, { message: 'second at once' });
  assert.equal(r.status, 429);
  ctl.abort();
  await reader.cancel().catch(() => {});
  let again;
  for (let i = 0; i < 40; i++) {
    again = await chat(E, { message: 'after abort' });
    if (again.status !== 429) break;
    await new Promise(res => setTimeout(res, 100));
  }
  assert.equal(again.status, 200, 'busy flag cleared after abort');
  assert.equal(again.text, DEFAULT_CHUNKS.join(''));
  const eb = Number(await me(E));
  assert.ok(eb >= 0 && eb < 2, 'balance sane: ' + eb);
  ok('busy: second chat while streaming -> 429; after client abort the member can chat again, balance not negative');

  // 14. Bad bodies
  reset();
  r = await chat(A, { message: 'x'.repeat(8001) });
  assert.equal(r.status, 400);
  r = await chat(A, { message: '   ' });
  assert.equal(r.status, 400);
  r = await fetch(base + '/api/assistant/chat', { method: 'POST', headers: { 'content-type': 'application/json', cookie: A }, body: 'null' });
  assert.equal(r.status, 400);
  r = await chat(A, { message: 'x'.repeat(8000) });
  assert.equal(r.status, 200, 'exactly 8000 characters is fine');
  assert.equal(chatCalls().length, 1);
  ok('message > 8000 chars -> 400; empty -> 400; body "null" -> 400; 8000 chars accepted');

  // 16. At most 2 images per turn
  reset();
  const hb16 = await history(A);
  plan.push({ kind: 'tools', calls: [1, 2, 3].map(n => toolCall('im' + n, 'generate_image', { prompt: 'picture ' + n })) });
  plan.push({ kind: 'text', chunks: ['ok'] });
  r = await chat(A, { message: 'three pictures' });
  assert.equal(r.status, 200);
  assert.equal(r.events.filter(e => e.t === 'artifact').length, 2);
  assert.equal(imageCalls().length, 2);
  const t16 = chatCalls()[1].body.messages.filter(m => m.role === 'tool').map(m => JSON.parse(m.content));
  assert.deepEqual(t16.map(x => x.ok), [true, true, false]);
  assert.match(t16[2].error, /最多生成 2 张/);
  assert.equal(newRows(hb16, await history(A), 4).filter(x => x.kind === 'spend').length, 2);
  ok('image cap: third image in one turn refused (ok:false), only two images made and charged');

  // 17. Image errors from the workbench reach the teacher with their real message
  const L = await register('l@as.test');
  admin('add', 'l@as.test', '0.05');
  reset();
  plan.push({ kind: 'tools', calls: [toolCall('poor', 'generate_image', { prompt: 'a tree' })] });
  plan.push({ kind: 'text', chunks: ['sorry'] });
  r = await chat(L, { message: 'a tree please' });
  assert.equal(r.status, 200);
  assert.equal(imageCalls().length, 0);
  const n17 = r.events.find(e => e.t === 'notice');
  assert.ok(n17 && n17.message.includes('点数不足'), JSON.stringify(n17));
  assert.ok(JSON.parse(chatCalls()[1].body.messages.at(-1).content).error.includes('点数不足'));
  assert.ok(!/tool failed/.test(log), 'workbench refusals are not logged as program errors');
  ok('image with too few credits: notice and tool result say 点数不足 (not "tool failed")');

  // 18. Last round: tools still sent, but tool_choice "none"
  reset();
  for (let i = 0; i < 4; i++) plan.push({ kind: 'tools', calls: [toolCall('lk' + i, 'open_classroom_tool', { tool: 'dice' })] });
  plan.push({ kind: 'text', chunks: ['final'] });
  r = await chat(A, { message: 'many rounds' });
  assert.equal(r.status, 200);
  assert.equal(chatCalls().length, 5);
  assert.deepEqual(chatCalls().map(c => c.body.tool_choice), ['auto', 'auto', 'auto', 'auto', 'none']);
  assert.ok(chatCalls().every(c => Array.isArray(c.body.tools) && c.body.tools.length === 10));
  ok('rounds 1-4 tool_choice auto, last round none; tools always sent');

  // 19. Pro: a later round fails -> what the teacher already saw is still stored
  reset();
  plan.push({ kind: 'tools', text: 'Here is a sheet. ', calls: [toolCall('ws19', 'create_worksheet', { title: 'Saved sheet', sections: [{ questions: [{ question: 'Q1' }] }] })] });
  plan.push({ kind: 'status', code: 503 });
  r = await chat(P, { message: 'sheet then fail' });
  assert.equal(r.status, 200);
  assert.ok(r.events.some(e => e.t === 'error'));
  const conv19 = r.events[0].conversationId;
  const s19 = (await call('GET', '/api/assistant/conversations/' + conv19, null, P)).j.messages;
  assert.equal(s19.length, 2);
  assert.equal(s19[1].text, 'Here is a sheet. ');
  assert.equal(s19[1].artifacts[0].title, 'Saved sheet');
  ok('Pro: upstream fails in round 2 -> round 1 text and worksheet still saved');

  // Cache hits are charged using their own rate, with one settlement history row.
  reset();
  const beforeCache = Number(await me(A));
  plan.push({ kind: 'text', chunks: ['cached answer'], usage: { prompt_tokens: 10000, completion_tokens: 0, prompt_tokens_details: { cached_tokens: 10000 } } });
  r = await chat(A, { message: 'cache billing test' });
  assert.equal(r.done.cost, '0.001');
  assert.equal(Math.round((beforeCache - Number(await me(A))) * 1000), 1);
  assert.equal((await history(A))[0].delta, '-0.001');
  ok('cache hit: cached input rate used, rounded once, balance and history agree');

  // 15. Account deletion removes assistant data
  reset();
  r = await chat(P, { message: 'a conversation that must disappear' });
  assert.equal(r.status, 200);
  {
    const check = new DatabaseSync(DB, { readOnly: true });
    const n = (t) => check.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n;
    assert.ok(n('assistant_conversations') >= 1 && n('assistant_messages') >= 2 && n('assistant_profiles') >= 1, 'data exists before deletion');
    check.close();
  }
  r = await call('POST', '/api/account/delete', { password: 'abc12345', confirm: true }, P);
  assert.equal(r.status, 204);
  await stopServer();
  {
    const check = new DatabaseSync(DB, { readOnly: true });
    const n = (t) => check.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n;
    assert.equal(n('assistant_conversations'), 0); assert.equal(n('assistant_messages'), 0); assert.equal(n('assistant_profiles'), 0);
    assert.equal(check.prepare("SELECT COUNT(*) AS n FROM users WHERE email = 'p@as.test'").get().n, 0);
    check.close();
  }
  ok('account deletion removes assistant conversations, messages and profile');

  console.log(`\nassistant-test: ${passed} checks passed`);
} catch (e) {
  console.error('\nFAILED:', e.stack || e.message, '\n--- server log ---\n' + log.slice(-3000));
  process.exitCode = 1;
} finally {
  if (server && server.exitCode === null && server.signalCode === null) { server.kill(); await new Promise(r => server.once('exit', r)); }
  upstream.close();
  for (const f of readdirSync(DATA)) if (f.startsWith('as-test')) rmSync(resolve(DATA, f), { force: true });
}
