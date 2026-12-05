# ClassKit 服务器 + 运营看板

一个 Node.js 程序同时负责三件事：

```
老师的浏览器 ──(打开网页)──────────▶ 网站页面
            ──(匿名统计 /api/collect)──▶ SQLite 数据库文件（data/stats.db）
你 ──(https://你的域名/admin，账号密码登录)──▶ 中文运营看板
```

- **不收集个人信息**：不记录姓名、学生名单、声音，也不保存 IP 地址。数据约 13 个月后自动删除。
- **统计默认关闭**：只有在 `assets/js/config.js` 里填写 `analyticsEndpoint` 之后才会发送数据。
- **不需要另外安装数据库**：用的是 Node.js 自带的 SQLite，整个数据库就是一个文件。

## 文件说明

| 文件 | 作用 |
|---|---|
| `node-server.mjs` | 主程序：网站 + 统计接口 + 看板 + 登录 |
| `stats-core.mjs` | 统计逻辑：检查上报的数据、计算看板数字 |
| `auth.mjs` | 管理员登录：密码加密、会话、输错锁定 |
| `sqlite-db.mjs` | 数据库连接 |
| `schema.sql` | 数据库表结构 |
| `dashboard.html` | 看板页面 |
| `set-password.mjs` | 设置 / 修改管理员账号密码 |
| `config.example.json` | 配置模板（复制成 `config.json` 使用） |

## 在自己电脑上预览看板

需要 Node.js 22.13 或更新版本（22.5–22.12 要额外加 `--experimental-sqlite` 参数，不建议）。在项目文件夹（`classroom-tools`）里运行：

```bash
node dev/stats-dev.mjs
```

然后打开 http://127.0.0.1:8787/admin ，用户名是 `owner`，密码在 `dev/dev-config.json` 的 `_devPassword` 里。这里用的是**模拟数据**，和真实数据库完全分开。

自动测试（检查登录、锁定、私密文件不能下载、统计数字是否正确）：

```bash
node dev/stats-test.mjs
```

## 部署到自己的服务器

以下以 Ubuntu 服务器为例。不同服务商的界面不一样，具体操作以服务商的文档为准。

### 1. 准备

- 一台小型服务器（VPS）和一个域名。
- 在域名服务商那里添加一条 **A 记录**，把域名指向服务器的 IP 地址。
- 在服务器上安装 **Node.js 22.13 或更新版本**（建议用 22 LTS 的最新版），以及 **Caddy**（负责 HTTPS 证书，会自动申请和续期）。

### 2. 取得代码（git clone）

用你自己登录服务器的管理账号（能用 `sudo`，下面叫"管理账号"）把仓库克隆到 `/opt/classkit`。以后更新也用这个账号运行 `deploy/update-vps.sh`（脚本要用 `git pull`，所以**必须是 git clone，不能手动上传文件夹**）：

```bash
sudo mkdir -p /opt/classkit && sudo chown $USER:$USER /opt/classkit
git clone <仓库地址> /opt/classkit
```

**文件归属（重要）**：代码目录属于管理账号；服务账号 `classkit` 只拥有数据目录和配置文件（第 5 步设置）。这样网站程序无法改动自己的代码，更新脚本也不会遇到 git 的 "dubious ownership" 错误。

### 3. 设置管理员账号

```bash
cd /opt/classkit
cp server/config.example.json server/config.json
node server/set-password.mjs
chmod 600 server/config.json
```

密码至少 12 位，建议用密码管理器生成。`config.json` 里只保存加密后的密码，不保存明文。

### 4. 先试运行

```bash
node server/node-server.mjs
```

看到 `ClassKit server running at http://127.0.0.1:8080/` 就说明正常，按 `Ctrl + C` 停止。

### 5. 设置成开机自动运行（systemd）

新建 `/etc/systemd/system/classkit.service`：

```ini
[Unit]
Description=ClassKit website and stats
After=network.target

[Service]
WorkingDirectory=/opt/classkit
ExecStart=/usr/bin/node --no-warnings server/node-server.mjs
Restart=always
User=classkit
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
```

然后运行：

```bash
sudo useradd --system --home /opt/classkit classkit
sudo mkdir -p /opt/classkit/server/data
sudo chown -R classkit:classkit /opt/classkit/server/data      # 只有数据目录属于 classkit
sudo chown classkit:classkit /opt/classkit/server/config.json  # 配置文件也是（权限 600）
sudo systemctl enable --now classkit
```

### 6. 配置 HTTPS（Caddy）

编辑 `/etc/caddy/Caddyfile`，把 `classkit.example.com` 换成你的域名：

```
classkit.example.com {
    reverse_proxy 127.0.0.1:8080
}
```

```bash
sudo systemctl reload caddy
```

现在打开 `https://你的域名` 应该就能看到网站。

### 7. 打开统计和在线反馈

编辑 `assets/js/config.js`：

```js
analyticsEndpoint: '/api/collect',
feedbackEndpoint: '/api/feedback',
```

没有填写 `feedbackEndpoint` 时，网站的"反馈"窗口会让老师**复制内容**，再自己通过微信或邮件发送。填写之后，反馈会直接发送到服务器，出现在看板的"用户反馈"区域。

上线前请确认：
- [ ] `privacy.html` 的内容和实际情况一致（以后加入广告或付费功能时要更新）
- [ ] 首页底部"隐私说明"链接能打开
- [ ] 给老师的说明里不再写"不上传任何数据"，改为"只收集匿名使用统计，可在隐私说明页关闭"

### 8. 登录看板

打开 `https://你的域名/admin`，用第 3 步设置的账号密码登录。

## 看板使用说明

- **时间范围**：今天、昨天、近 7 / 30 / 90 天。旁边的日期框可以选**近 30 天内任意一天**；在"近 30 天"的趋势图上**直接点击某一天**也可以跳过去。看某一天时，图表按小时显示。
- **用户反馈**：顶部"用户反馈"按钮上的红色数字是未读数量。每条反馈可以标为已读 / 已处理 / 未读；留了邮箱的可以点"回复邮件"；需要时可以永久删除。
- **反馈的防垃圾措施**：同一地址每小时最多 5 条；内容 5–2000 字；有隐藏的防机器人字段（机器人填了会被悄悄丢弃）。
- **反馈里的邮箱属于个人信息**：只用于回复。如果有人要求删除自己的反馈，在看板里点"删除"即可。标为"已处理"的反馈约 13 个月后会自动删除。

## 安全清单

- **防火墙只开放 22（SSH）、80、443 端口。** 程序只监听 `127.0.0.1:8080`，外部不能直接访问，只能经过 Caddy。
- **`server/config.json` 不要上传到 GitHub 等公开地方**（`.gitignore` 已经排除）。
- **开启系统自动安全更新**（Ubuntu：`unattended-upgrades`）。
- 正式环境保持 `"secureCookie": true`。只有在本地用 http 测试时才改成 `false`。
- 连续输错 5 次密码，该地址会被锁定 15 分钟。
- 忘记密码时，在服务器上重新运行 `node server/set-password.mjs`，然后重启：`sudo systemctl restart classkit`。

## 备份

整个数据库就是 `server/data/stats.db` 这个文件。建议每天备份一次，可以用 SQLite 自带的安全备份命令（需要安装 `sqlite3`）：

```bash
sqlite3 /opt/classkit/server/data/stats.db ".backup /opt/classkit-backup/stats-$(date +%F).db"
```

记得把备份再复制到服务器以外的地方。服务器坏了，同一台机器上的备份也会一起丢失。

## 性能和限制（压力测试：`node dev/load-test.mjs`，服务器限制在 1 个 CPU 核）

- 密码校验在后台线程一次一个排队，最多 50 个等待；排满时回复 503，账号页面会自动重试一次。大量同时登录时，其他老师打开网页仍在约 0.25 秒内。
- 每个地址（IPv6 按 /64）10 分钟最多 50 次密码尝试（成功的不算）；每个邮箱 15 分钟内错 5 次锁 15 分钟。
- 匿名统计：每个地址每分钟 120 次、每次最多 25 条。反馈：每个地址每小时 5 条。
- 生图：每人同时最多 2 张，全站同时最多 `workbench.maxConcurrent`（默认 10）张。60 张同时生成时内存约 240 MB。
- 运营看板的查询在独立线程（`stats-worker.mjs`）运行，不会卡住网站。100 万条统计时，90 天的看板约需 5–7 秒。
- 数据库保持最安全的写入设置（synchronous=FULL），因为点数记录在同一个数据库里；SSD 上每秒约 1800 次写入，足够用。

## 已知限制

- **管理员（看板）的登录状态保存在内存里**：服务器重启后管理员需要重新登录。会员的登录状态保存在数据库里，重启不受影响。
- **`node:sqlite` 在 Node.js 22 里还标记为"实验性功能"**，启动时会有提示，`--no-warnings` 会把它隐藏。目前测试正常；如果以后的 Node.js 版本有变化，只需要修改 `sqlite-db.mjs` 一个文件。
- **"支付成功"不能只靠浏览器上报**：以后接入 Stripe 等支付平台时，应该在服务器上接收支付平台的通知（webhook）再记录，否则有人可以伪造。现在这几个付费事件只是预留，看板上会显示"付费功能还没有上线"。
- **任何人都可以向 `/api/collect` 发送数据**（所有网站统计都有这个问题），所以统计数字是参考值。程序已经限制了单次大小和格式，防止乱写数据库。

## 生图工作台（/workbench）

- 页面：`https://你的域名/workbench`。**生成图片需要登录会员账号，并且消耗点数**（没有每日免费次数）。公开示例里基础和 Pro 都指向 Grok Imagine，每张默认 0.1 和 0.12 点；Pro 也可以改成另一个 OpenAI 兼容的生图模型。基础档对所有会员开放，Pro 档只对 Pro 会员开放。管理员登录不扣点数。价格可在 `config.json` 的 `workbench.basicCost`、`proCost` 修改（最多 3 位小数）。接法见 `docs/GROK.md`。
- 接口 key 只在服务器上读取，不会发给浏览器。每个模型可以配置 **1 个主接口 + 最多 2 个备用接口**（`config.json` 的 `workbench.basic`、`workbench.pro`，按顺序）。每一项：
  - `name`：自己起的名字，只用于日志；
  - `keyFile`：密钥文件路径，内容是 `{"base_url": "...", "api_key": "..."}`（权限 600）；`keyFile` 为空或文件不可用的项会被跳过；
  - `model`：这个接口上的模型名；
  - `format`：`"grok"`（传 `aspect_ratio`）或 `"openai"`（自动尺寸）。备用接口必须是 OpenAI 兼容的 `/v1/images/generations` 和 `/v1/images/edits`。
  - `stream`：可选，设为 `true` 时请求流式图片响应；只接收最终图片，预览帧不会触发结算。普通 JSON 响应仍可接收。流式中断或缺少最终图片时退回点数，不重复生成。
- **自动切换**：主接口连不上、返回 5xx、429、401、403、404 时，同一次点击自动换下一个接口，失败的接口 5 分钟内排到最后。**超时和 400/422（提示词被拒）不切换**：前者上游可能已经收费，后者换了也会被拒。不管试了几个接口，一次点击只扣一次点数；全部失败才退回。日志会记录用了哪个接口（不记录 key）。
- 旧的写法 `grokConfigFile`、`gptConfigFile`（只有一个接口）仍然可用。
- 每次点击只发一次请求，不自动重试。先扣点数再调用接口，**接口失败或超时会自动退回点数**。
- 点数以"千分之一点数"为单位用整数保存（`users.credits_milli`，0.1 点 = 100），每次变动记在 `credit_ledger` 表里，并记下变动后的余额。逻辑在 `credits.mjs`。
- 还没有支付，点数由管理员手动增减：
  - `node server/credits-admin.mjs status 邮箱`
  - `node server/credits-admin.mjs add 邮箱 10 "原因"`
  - `node server/credits-admin.mjs remove 邮箱 2.5 "原因"`（最多扣到 0）
  - `node server/credits-admin.mjs history 邮箱`
- 上游接口出错时，详细原因只写进服务器日志（key 会被遮住），浏览器只看到简短提示。
- 生成的图片不写入硬盘，只返回给浏览器。
- 密钥文件放在仓库外或本机的 `secrets/`（已被 `.gitignore` 排除）。公开仓库只提供 `secrets.example/`。不要把私有服务器地址、部署日记或密钥写进 git。

## 课堂助手（/assistant）

- 教师专用的对话 agent，固定身份"ClassKit 课堂助手"：**不会把底层模型或服务商的名字发给浏览器**（回答、错误信息、/api/assistant/info 里都没有），系统提示词也要求模型不透露。两个模型的推理强度在代码里固定为 `medium`。
- 登录才能用。标准模型：所有会员；Pro 模型：Pro 会员。
- 工具：练习纸 / 测验（可打印、带答案）、课堂问答游戏（投屏模式）、评分标准、生成图片（按生图价格另收费，走生图工作台同一套代码）、打开课堂工具（计时器可预设分钟和任务）。
- 收费按 token：`config.json` 的 `assistant.pricing.basic` / `pro` = `{ "input": 每百万输入 token 的点数, "output": 每百万输出 token 的点数 }`。**没填价格的模型自动关闭**。每次调用模型前先按最高可能费用暂扣，结束后按接口返回的实际用量收费、退回多扣的部分；点数记录里每次调用只有一行"对话"。
- 可选 `cacheRead`、`cacheWrite`（同为每百万 token 点数）：从 `prompt_tokens_details.cached_tokens` 读取缓存命中量；只有接口明确返回 `prompt_tokens_details.cache_creation_tokens` 时才单独使用写入费率。未区分的输入按普通输入价，不猜测缓存写入量；推理 token 已包含在 `completion_tokens` 时不重复收费。旧配置未设置缓存费率时保持普通输入价。暂扣按输入/缓存费率中最高值预留，结算退差额；账本单位 0.001 点，每次模型调用向上取整。
- 模型名称和每百万 token 的点数由运营者写在 `config.json`，见 `docs/GROK.md`。没填价格的模型会自动关闭。
- 接口：`assistant.basic` / `assistant.pro` 和生图一样，1 个主接口 + 最多 2 个备用（OpenAI 兼容的 `/v1/chat/completions`，需要支持流式输出和工具调用）。只在回答开始之前切换备用接口。
- 存储：免费会员的对话和"我的班级"只在浏览器里；Pro 会员保存在数据库（`assistant_conversations`、`assistant_messages`、`assistant_profiles`），生成的图片不保存，注销账号时一起删除。
- 回答是流式的（`text/event-stream`）。如果在 Caddy 后面看到回答一次性出来而不是逐字出来，在 Caddyfile 的 `reverse_proxy` 里加 `flush_interval -1`。
- 测试：`node dev/assistant-test.mjs`（本地假接口，不花钱）。

## 班级积分云同步（Pro）

- 网页 `tools/class-points.html` 默认只把数据存在浏览器里。Pro 会员在页面右侧"云同步"里**主动开启**后，班级名单（含学生名字）和积分会保存到表 `class_points`（每个账号一行 JSON），模块 `server/class-points.mjs`。
- 接口：`GET /api/points`（登录即可读，Pro 到期后也能取回）、`POST /api/points`（Pro，带 `baseVersion`，版本不一致返回 409 和云端最新数据，防止两台电脑互相覆盖）、`POST /api/points/delete`（删除云端副本）。单次最大 2 MB，每个账号每分钟最多 40 次写入。
- 注销账号或账号被自动删除时一起删除。
- 测试：`node dev/class-points-test.mjs`。

## 邀请好友和付款记录

- 每位会员在"我的账号"有邀请链接 `/account?ref=邀请码`。好友通过链接注册：邀请人得 1 点，好友得 0.5 点。防刷：每位邀请人 30 天最多奖励 20 人；同一网络地址（IPv6 按 /64）24 小时内只奖励第一个受邀注册（只在内存里记，不存地址）。没奖励时双方都没有。
- 被邀请人付款（买点数或会员）时，邀请人自动得到付款金额 10% 的返利，直接变成点数，不冻结。
- **新账号欢迎点数**：每个新注册的账号送 1 点（`config.json` 顶层 `"signupBonus": "1"`，写成文字；`"0"` 关闭；不填默认 1；格式错误服务器启动时报错）。防刷规则和邀请奖励一样：同一网络地址（IPv6 按 /64）24 小时内只有第一个新账号能拿到（单独计数，只在内存里），所以和邀请奖励可以叠加（受邀好友 = 欢迎点数 + 受邀奖励）。点数记录里类型是 `signup_bonus`。
- 这些数字在 `config.json` 的 `referral` 里：`inviterReward`、`inviteeReward`、`monthlyLimit`、`rebatePercent`、`creditsPerUSD`。
- **`creditsPerUSD`（1 美元等于多少点数）没填之前，不能记录付款**，以免按错误的比例发返利。定价后再填。
- 现在没有在线支付，老师用其他方式付款后，由你记录（会自动计算返利）：
  - `node server/credits-admin.mjs purchase 邮箱 9.99 100 订单号`（9.99 美元买 100 点）
  - `node server/credits-admin.mjs pro-purchase 邮箱 4.99 30 订单号`（4.99 美元买 30 天会员）
  - `node server/credits-admin.mjs purchases 邮箱`（查看付款记录）
  - `node server/credits-admin.mjs reverse 订单号`（你同意退款后：扣回点数 / 会员天数和邀请人的返利；已用掉的扣不回）
  - 送点数（不算付款、没有返利）仍然用 `add`。
- 逻辑在 `server/referrals.mjs`，测试：`node dev/referrals-test.mjs`。

## 会员账号（/account）

- 注册：邮箱（邮箱验证码验证）+ 手机号（选填）+ 密码（至少 8 位，含字母和数字），并勾选"我是成年老师，同意服务条款和隐私说明"。服务器记录同意的条款版本（`accounts.mjs` 的 `TERMS_VERSION`）和时间。
- **修改服务条款或隐私说明时**：同时改 `terms.html` 顶部的版本号和 `TERMS_VERSION`。
- 忘记密码：邮箱验证码重置密码，重置后所有设备都会退出登录。
- 验证码 10 分钟有效，错 5 次作废；同一个邮箱每分钟 1 个，每天最多 10 个。
- 登录失败 5 次，该邮箱锁定 15 分钟。注销账号时输错密码也计入同一个次数。
- Pro 会员：目前没有支付，由管理员手动开通：
  - `node server/grant-pro.mjs status 邮箱`
  - `node server/grant-pro.mjs grant 邮箱 30`（加 30 天）
  - `node server/grant-pro.mjs revoke 邮箱`
- **邮件发送**：`config.json` 里的 `mail.provider` 默认是 `"none"`，表示不发送，注册和找回密码都会提示"邮件服务还没有开通"。`"log"` 只能在本地测试时用，会把验证码写进服务器日志，**正式服务器绝对不能使用**。作为保险，只有 `secureCookie` 为 `false`（本地 http 测试）时 `"log"` 才生效，否则自动当作 `"none"`。正式发送支持 `smtp`：先执行 `npm ci --prefix server --omit=dev --ignore-scripts`，再配置 `mail.host`、`mail.port`（465 直接 TLS，587 强制 STARTTLS）、`mail.keyFile` 和 `mail.maxPerDay`（默认 100）。授权文件格式为 `{ "user": "邮箱地址", "password": "客户端授权码" }`，必须放在站点/Git 之外，目录 700、文件 600、仅运行账号可读；不要使用邮箱登录密码。SMTP 日志关闭，异常响应不暴露凭据或验证码。发信最多并发 2 个，全站每日最多 100 次尝试（内存计数，进程重启会重置），发送失败后验证码作废但保留获取频率限制。SMTP 接收成功不代表必然进入收件箱，初期需关注实际送达。
- **手机号**：目前只保存，没有验证（没有接入接码平台）。手机号也不能用来找回密码。
- 没有接入支付平台。
