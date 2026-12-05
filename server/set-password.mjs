/* Set (or change) the dashboard login.
 *   node server/set-password.mjs
 * Saves the username and a scrypt hash of the password in server/config.json.
 * The password itself is never stored. Restart the server afterwards. */
import { createInterface } from 'node:readline/promises';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashPassword } from './auth.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const file = process.env.CK_CONFIG || join(here, 'config.json');
const config = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : JSON.parse(readFileSync(join(here, 'config.example.json'), 'utf8'));

const rl = createInterface({ input: process.stdin, output: process.stdout });
console.log('设置运营看板的管理员账号 / Set the dashboard login');
console.log('提示：输入密码时屏幕上会显示文字，请确认旁边没有人。');
const user = (await rl.question('用户名 Username [' + (config.adminUser || 'admin') + ']: ')).trim() || config.adminUser || 'admin';
let password = '';
for (;;) {
  password = await rl.question('新密码（至少 12 位）New password (12+ characters): ');
  if (password.length >= 12) break;
  console.log('密码太短，请至少 12 位。Too short.');
}
const again = await rl.question('再输入一次 Repeat: ');
rl.close();
if (again !== password) {
  console.log('两次输入不一致，没有保存。Passwords do not match — nothing saved.');
  process.exit(1);
}
config.adminUser = user;
config.passwordHash = hashPassword(password);
writeFileSync(file, JSON.stringify(config, null, 2) + '\n');
console.log('已保存到 ' + file + '。请重启服务器。Saved — restart the server.');
