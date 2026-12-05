/* Fails when a public file looks like a private key, a live token, or a filled-in key file.
   Skips ignored local folders: .git, node_modules, secrets, dev/data. */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const skip = new Set(['.git', 'node_modules', 'secrets', 'dev' + sep + 'data']);
const binary = new Set(['.woff2', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.zip', '.db']);
const keyName = /^(id_rsa|id_ed25519|.*\.(pem|key))$/i;
const privateKey = /-----BEGIN [A-Z ]*PRIVATE KEY-----/;
const liveKey = /(?:sk-|xai-|ghp_|github_pat_|AKIA)[A-Za-z0-9_\-]{16,}/;
const filledKey = /"api_key"\s*:\s*"(?!your-|test-|fake-|load-test|wrong-key)[^"]{12,}"/;

const hits = [];
function walk(dir) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const rel = relative(root, full);
    if (skip.has(name) || skip.has(rel)) continue;
    const st = statSync(full);
    if (st.isDirectory()) { walk(full); continue; }
    if (keyName.test(name)) hits.push(`${rel}: key file name`);
    const ext = name.slice(name.lastIndexOf('.')).toLowerCase();
    if (binary.has(ext) || st.size > 2_000_000) continue;
    const text = readFileSync(full);
    if (text.includes(0)) continue;
    const s = text.toString('utf8');
    if (privateKey.test(s)) hits.push(`${rel}: private key block`);
    const key = s.match(liveKey);
    if (key) hits.push(`${rel}: live-looking token ${key[0].slice(0, 7)}…`);
    if (filledKey.test(s)) hits.push(`${rel}: filled api_key`);
  }
}

walk(root);
if (hits.length) {
  console.error(hits.join('\n'));
  process.exit(1);
}
console.log('scan-secrets: ok');
