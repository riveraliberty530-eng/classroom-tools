// Local UI preview of the Node server: throwaway database (dev/data/ui-test.db), "log" mail
// (verification codes appear in this terminal), plain http, and a FAKE AI service for the image
// workbench and the classroom assistant (dev/fake-ai.mjs; nothing is paid). Never your real data.
//   node dev/ui-test-server.mjs   → http://127.0.0.1:8792/account
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { startFakeAi } from './fake-ai.mjs';

mkdirSync(resolve('dev/data'), { recursive: true });
const fake = await startFakeAi();
const keyFile = resolve('dev/data/ui-test-fake-key.json');
writeFileSync(keyFile, JSON.stringify({ base_url: `http://127.0.0.1:${fake.port}`, api_key: 'fake-local-key' }));
const cfgFile = resolve('dev/data/ui-test-config.json');
writeFileSync(cfgFile, JSON.stringify({
  host: '127.0.0.1', port: 8792, siteDir: resolve('.'), dataFile: resolve('dev/data/ui-test.db'),
  secureCookie: false, trustProxy: false, tzOffsetHours: -5, mail: { provider: 'log' },
  workbench: { basic: [{ name: 'fake', keyFile, format: 'grok' }], pro: [{ name: 'fake', keyFile, format: 'openai' }], basicCost: '0.1', proCost: '0.12' },
  assistant: {
    basic: [{ name: 'fake', keyFile, model: 'fake-standard' }], pro: [{ name: 'fake', keyFile, model: 'fake-pro' }],
    pricing: { basic: { input: '1', output: '4' }, pro: { input: '2', output: '8' } }
  },
  referral: { creditsPerUSD: '10' }
}, null, 2));
process.env.CK_CONFIG = cfgFile;
await import('../server/node-server.mjs');
