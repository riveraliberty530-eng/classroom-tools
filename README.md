# ClassKit 课堂工具箱

https://github.com/riveraliberty530-eng/classroom-tools

投屏用的课堂小工具，中英双语。计时、点名、分组、课程表这些工具可以完全离线使用。生图工作台和课堂助手是可选项，在你自己的服务器上调用 Grok；密钥不在这个仓库里，接法见 [docs/GROK.md](docs/GROK.md)。

English: offline classroom tools for a projector, plus an optional server. The image workbench speaks the Grok image format (`aspect_ratio`). The classroom assistant calls a Grok chat model you configure. Put keys in `secrets/` and never commit them. Run `node dev/scan-secrets.mjs` before you push.

> "ClassKit" 只是暂定名，改名只需要修改 `assets/js/i18n.js` 里的 `site.name`。上线前请先确认域名和商标没有被别人占用。

## 怎么打开

| 方式 | 操作 | 适合 |
|---|---|---|
| **推荐** | 双击 `start.bat` | 会自动打开浏览器。麦克风权限只需要允许一次 |
| 直接打开 | 双击 `index.html` | 计时器、点名、分组、骰子都能用。麦克风工具每次打开都会询问权限 |

- 推荐使用 **Chrome 或 Edge** 浏览器。
- 用 `start.bat` 时，黑色窗口要一直开着，关掉窗口就停止了。
- 如果 8765 端口被占用，脚本会自动换成 8766、8767……，以窗口里显示的地址为准。

## 工具清单

| 工具 | 文件 | 款式 |
|---|---|---|
| 音浪小球 | `tools/noise-balls.html` | 鼓励大声朗读：6 种款式；目标线可拖动；太小声提醒 + 鼓励语；统计达标时长 |
| 安静挑战 | `tools/quiet-challenge.html` | 火箭飞月亮、小花生长、圆环 |
| 安静花园 | `tools/quiet-garden.html` | 花园 / 森林 / 海底三种场景；安静时植物一株株长出，太吵时下雨并停止生长（可选枯萎一株）；完成出彩虹 |
| 音量等级图 | `tools/voice-levels.html` | 卡片、台阶；文字可以自定义 |
| 计时器 | `tools/timer.html` | 圆环、扇形、进度条、水箱、记分牌；倒计时 / 正计时；倒计时结束有全屏「时间到！」画面 |
| 课程表 | `tools/schedule.html` | 课间倒计时大屏（距离上课还有多久、下节课、要准备什么、今日课表、上课中进度条）；可编辑、可打印的周课表 |
| 班务大屏 | `tools/class-board.html` | 一整天放在大屏上：时钟、课间倒计时、今日课表、今日值日（缺席的同学划掉）、今日作业、班级通知、本周积分之星和全班积分罐、倒数日；值日表可自动排班 |
| 随机点名 | `tools/name-picker.html` | 转盘、老虎机、翻牌 |
| 随机分组 | `tools/group-maker.html` | 数字 / 动物 / 太空 / 水果队名，可选组长，可打印 |
| 班级积分 | `tools/class-points.html` | 学生 / 小组 / 全班三种模式；宠物随积分成长；小卖部（老师自己上架奖品）；周 / 月 / 学期排行榜；撤销、导出 CSV、备份恢复 |
| 课堂骰子 | `tools/dice.html` | d6–d20，1–6 颗，三种配色 |

首页可以搜索工具、按分类筛选、点 ☆ 收藏到"我常用的"，并显示最近使用的工具（只保存在本机浏览器）。

所有工具都有 5 种舞台背景：默认、黑板、星空、日落、方格纸，并且支持浅色 / 深色主题。

**通用快捷键**：`F` 全屏 · `H` 隐藏右侧设置栏 · `空格` 开始 / 转动 / 掷骰子 · `R` 重置 · `M` 静音 / 开启声音（所有工具共用，记在这台电脑上）

## 给老师的说明（可以直接转发）

1. 双击 `start.bat`，浏览器会自动打开首页。
2. 用到麦克风的工具（音浪小球、安静挑战），点「开启麦克风」后在浏览器弹窗里点「允许」。
3. 先在教室平常的音量下点「自动校准」，再按需要微调灵敏度。
4. 班级名单在「随机点名」或「随机分组」右侧编辑，两个工具共用。名单只保存在这台电脑的浏览器里。
5. 请重点反馈：灵敏度是否合适、投影上是否看得清、有没有哪里看不懂、还想要什么工具。

## 已知限制

- **只显示相对音量 (0–100)，不显示分贝**：电脑麦克风没有经过校准，测不出真实分贝。
- **安静挑战 / 安静花园以环境底噪为 0**：开麦时会自动测量 2 秒环境声音（风扇、空调等），之后只计算比环境高出多少。所以开麦时要让教室先安静下来；换了环境可以点「重新测量安静环境」。
- **数据只在本机**：换电脑或换浏览器，名单不会同步；清除浏览器数据会丢失名单。
- **切到其他标签页时**，音浪小球和安静挑战会暂停（浏览器的省电机制）；计时器不受影响。
- 部分 emoji（水果、动物）的样子取决于系统字体，Windows、Mac、iPad 上看起来会略有不同。

## 开发说明

```
index.html              首页
privacy.html            隐私说明（含"关闭匿名统计"开关）
tools/*.html            每个工具一个页面
assets/js/config.js     网站设置：版本号、统计开关（默认关闭）
assets/js/analytics.js  匿名使用统计（默认不发送任何数据）
assets/js/feedback.js   右上角"反馈"按钮和窗口（离线时可复制内容，在线时直接发送）
assets/css/main.css     共用样式（顶部是颜色变量 tokens）；服务器页面（账号、生图工作台、课堂助手）也使用它和 core.js
assets/css/{account,workbench,assistant}.css   三个服务器页面各自的样式
assets/js/pages/*.js    账号、生图工作台、课堂助手的页面逻辑
assets/js/i18n.js       中英文所有文字
assets/js/core.js       语言、主题、统一顶栏（工具菜单、账号区）、全屏、音效（含全局静音）、彩带、内联 SVG 图标（CK.ICONS）
assets/fonts/            Manrope 可变字体（拉丁字母和数字，自托管，SIL OFL 许可证见 OFL-Manrope.txt）；中文用系统字体
assets/js/mic.js        麦克风音量（只在内存里分析，不录音）
assets/js/roster.js     班级名单（localStorage）
assets/js/ui.js         控件绑定、背景切换
assets/js/tools/*.js    每个工具的逻辑
serve.ps1 / start.bat   本地服务器（Windows 自带 PowerShell，无需安装）
server/                 正式服务器 + 运营看板（Node.js，部署说明见 server/README.md）
dev/                    开发测试脚本（不需要打包给老师）
```

- 没有构建步骤 (build step)，也不依赖外部 CDN，改完刷新浏览器就能看到效果。
- 不使用 ES 模块，是为了让双击 `index.html`（`file://` 协议）也能运行。
- **测试麦克风工具**：在网址后加 `?fakemic=1`，会用模拟信号代替真实麦克风；再加 `&fakebase=-32` 可以模拟底噪很大的麦克风（比如很吵的电脑风扇）。安静花园在这个模式下还可以在浏览器控制台用 `qgDebug.skip(秒数, 音量)` 快进。
- **麦克风逻辑测试**：`node dev/mic-test.js`（需要 Node.js），会模拟「测量时有人说话」「风扇很吵」等场景并输出结果。`dev/` 文件夹不需要打包给老师。
- **新增一种语言**：复制 `i18n.js` 里的 `en` 整块，翻译后在 `core.js` 的语言按钮里加一项。
- **运营看板**：本地预览 `node dev/stats-dev.mjs`（模拟数据），自动测试 `node dev/stats-test.mjs`。详见 `server/README.md`。

## 运营看板统计了什么

| 你想了解什么 | 统计内容 | 对应事件 |
|---|---|---|
| 网站有没有人用 | 每天访问次数、估算访客数 | `page_view` |
| 哪个工具受欢迎 | 各工具打开、使用、完成次数 | `tool_open` / `tool_start` / `tool_complete` |
| 使用是否顺畅 | 麦克风授权失败、功能错误、有效使用时长 | `mic_ok` / `mic_error` / `js_error` / `active_time` |
| 有没有持续使用 | 同一浏览器的回访情况 | 浏览器里的随机编号 |
| 能否变现 | 付费介绍查看、下单、支付成功 | `paywall_view` / `checkout_start` / `payment_success`（预留，付费功能上线后启用） |

## 上线前待办

- [ ] 确定网站名字和域名
- [ ] 每个工具做独立的中英文页面网址（例如 `/zh/timer`），方便 SEO
- [x] 添加隐私说明页面（`privacy.html`）；以后加入广告或付费功能时要更新
- [ ] 部署到自己的服务器（步骤见 `server/README.md`）
- [ ] 打开匿名统计和在线反馈（`config.js` 里的 `analyticsEndpoint`、`feedbackEndpoint`），并把给老师的说明从"不上传"改成"只收集匿名统计，可关闭"
- [ ] 隐私说明里补充联系邮箱
- [ ] 接入广告（建议工具全屏使用时不显示广告）
