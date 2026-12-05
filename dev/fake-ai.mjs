// A FAKE OpenAI-compatible AI service for local UI work (nothing is paid, no real model).
// Chat replies are streamed like the real API and use tools depending on words in the message:
//   练习纸/worksheet -> create_worksheet   游戏/quiz -> create_quiz   评分/rubric -> create_rubric
//   计时/timer -> open_classroom_tool      图片/image/picture -> generate_image   otherwise: Markdown text
//   评语 -> create_comments  单词卡 -> create_flashcards  班务大屏 -> post_to_class_board
//   加分项 -> add_class_point_buttons  教案/文档 -> create_document  (app forms name the tool directly)
// Images: a generated gradient PNG.
//   import { startFakeAi } from './fake-ai.mjs'; const { port, close } = await startFakeAi();
//   or run alone: node dev/fake-ai.mjs   (port 8799)
import http from 'node:http';
import zlib from 'node:zlib';

function png(w, h) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const o = y * (w * 3 + 1) + 1 + x * 3;
      raw[o] = 60 + Math.round(150 * x / w); raw[o + 1] = 120 + Math.round(100 * y / h); raw[o + 2] = 220;
    }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const IMAGE = png(320, 180).toString('base64');

const DOC = ['create_document', { title: 'Lesson Plan: Fractions', subtitle: 'Grade 4 · Math · 45 min', sections: [
  { heading: 'Learning objectives', body: '- I can show equivalent fractions with models.\n- **Standard:** CCSS 4.NF.A.1' },
  { heading: 'Timing', body: '| Part | Minutes |\n|---|---|\n| Hook | 5 |\n| Practice | 20 |' }] }];
const COMMENTS = ['create_comments', { title: 'Term 1 comments', items: [
  { label: 'A', comment: '[Name] has grown a lot in math this term and shares ideas confidently. Next, [Name] can work on neat handwriting.' },
  { label: 'B', comment: '[Name] is a careful, hard-working reader. A next step is to share ideas more often in group discussions.' }] }];
const CARDS = ['create_flashcards', { title: 'Weather words', cards: [
  { front: 'evaporate', back: 'to turn from liquid into gas', example: 'Puddles evaporate on a sunny day.' },
  { front: 'condense', back: 'to turn from gas into liquid', example: 'Water condenses on a cold glass.' },
  { front: 'precipitation', back: 'rain, snow, sleet or hail' }] }];
const BOARD = ['post_to_class_board', { homework: 'Math workbook p. 12 (1–10)\nRead for 20 minutes', notice: 'Bring sneakers on Friday' }];
const POINTS = ['add_class_point_buttons', { buttons: [{ icon: '📚', label: 'Homework on time', points: 1 }, { icon: '🙋', label: 'Shares an idea', points: 1 }, { icon: '🧹', label: 'Clean desk', points: 1 }] }];

function toolFor(text) {
  // App forms name the tool to use; plain chats are matched by keywords.
  if (/create_comments|评语|comments/i.test(text)) return COMMENTS;
  if (/create_flashcards|单词卡|flashcard/i.test(text)) return CARDS;
  if (/post_to_class_board|班务大屏|class board/i.test(text)) return BOARD;
  if (/add_class_point_buttons|加分项|point buttons/i.test(text)) return POINTS;
  if (/create_document|教案|文档|document/i.test(text)) return DOC;
  if (/练习纸|worksheet/i.test(text)) return ['create_worksheet', { title: 'Fractions Practice', subtitle: 'Grade 4 · Math', instructions: 'Answer every question. Show your work.', sections: [
    { heading: 'Part A · Multiple choice', questions: [
      { question: 'Which fraction is equal to 1/2?', options: ['2/3', '3/6', '1/3', '2/5'], answer: 'B. 3/6' },
      { question: 'What is 1/4 + 1/4?', options: ['1/8', '2/8', '1/2', '2/4'], answer: 'C. 1/2 (D is also equal)' }] },
    { heading: 'Part B · Short answer', questions: [{ question: 'Draw a pizza cut into 8 slices and shade 3/8.', lines: 3, answer: '3 of 8 slices shaded' }] }] }];
  if (/游戏|quiz/i.test(text)) return ['create_quiz', { title: 'Water Cycle Review', questions: [
    { question: 'What is it called when water turns into vapor?', options: ['Condensation', 'Evaporation', 'Precipitation', 'Collection'], answer_index: 1, explanation: 'Heat from the sun makes water evaporate.' },
    { question: 'Clouds form during…', options: ['Evaporation', 'Condensation', 'Runoff'], answer_index: 1, explanation: 'Water vapor cools and condenses into tiny droplets.' }] }];
  if (/评分|rubric/i.test(text)) return ['create_rubric', { title: 'Science Poster Rubric', levels: ['4 Excellent', '3 Good', '2 Developing', '1 Beginning'], criteria: [
    { name: 'Accuracy', descriptors: ['All facts correct', 'Mostly correct', 'Some errors', 'Many errors'] },
    { name: 'Visuals', descriptors: ['Clear and labeled', 'Mostly clear', 'Hard to read', 'Missing'] }] }];
  if (/计时|timer/i.test(text)) return ['open_classroom_tool', { tool: 'timer', minutes: 5, task: 'Group discussion' }];
  if (/图片|image|picture/i.test(text)) return ['generate_image', { prompt: 'friendly cartoon water cycle diagram for grade 5', aspect: '16:9' }];
  return null;
}

const SAMPLE = '## 示例回答 · Sample answer\n\n这是**本地假 AI** 的回答，用来测试页面。\n\n- 第一点：支持 *斜体* 和 `代码`\n- 第二点：[一个链接](https://example.com)\n\n| 活动 | 时间 |\n|---|---|\n| 导入 | 5 分钟 |\n| 小组讨论 | 15 分钟 |\n\n> 提示：可以试试输入"练习纸""游戏""评分""计时""图片"。';

export function startFakeAi({ port = 0, delayMs = 25 } = {}) {
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => (body += c));
    req.on('end', async () => {
      if (req.url.endsWith('/images/generations')) {
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ data: [{ b64_json: IMAGE }] }));
      }
      if (!req.url.endsWith('/chat/completions')) { res.writeHead(404); return res.end(); }
      let j = {};
      try { j = JSON.parse(body); } catch {}
      const msgs = j.messages || [];
      const last = msgs[msgs.length - 1] || {};
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const sendChunk = (obj) => res.write('data: ' + JSON.stringify(obj) + '\n\n');
      const sleep = (ms) => new Promise(r => setTimeout(r, ms));
      const tool = last.role === 'user' && j.tools ? toolFor(String(last.content)) : null;
      if (tool) {
        const args = JSON.stringify(tool[1]);
        sendChunk({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_1', function: { name: tool[0], arguments: '' } }] } }] });
        for (let i = 0; i < args.length; i += 40) { await sleep(delayMs); sendChunk({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: args.slice(i, i + 40) } }] } }] }); }
        sendChunk({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] });
      } else {
        const text = last.role === 'tool' ? '已经为你做好了，在上面可以查看、打印或投屏。 (Done — see above.)' : SAMPLE;
        for (let i = 0; i < text.length; i += 6) { await sleep(delayMs); sendChunk({ choices: [{ delta: { content: text.slice(i, i + 6) } }] }); }
        sendChunk({ choices: [{ delta: {}, finish_reason: 'stop' }] });
      }
      sendChunk({ choices: [], usage: { prompt_tokens: 1200, completion_tokens: 300 } });
      res.end('data: [DONE]\n\n');
    });
  });
  return new Promise(r => server.listen(port, '127.0.0.1', () => r({ port: server.address().port, close: () => server.close() })));
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/').replace(/^\//, '')}`) {
  const { port } = await startFakeAi({ port: 8799 });
  console.log(`fake AI on http://127.0.0.1:${port}/v1`);
}
