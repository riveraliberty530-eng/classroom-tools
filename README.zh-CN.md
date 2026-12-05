[English](README.md) | [简体中文](README.zh-CN.md)

# ClassKit 课堂工具箱

https://github.com/riveraliberty530-eng/classroom-tools

投屏用的课堂小工具，中英双语。计时、点名、分组、课程表这些工具可以完全离线使用。生图工作台和课堂助手需要你自己的服务器，并调用你自己的 Grok 密钥。密钥不在这个仓库里，接法见 [docs/GROK.md](docs/GROK.md)。

English: bilingual classroom tools for a projector. Timers, name picking, groups and the schedule work offline. The image workbench and classroom assistant run on your own server and call Grok with a key you keep out of git.

> "ClassKit" 只是暂定名。改名时修改 `assets/js/i18n.js` 里的 `site.name`，并先确认域名和商标没有被占用。

## 怎么打开

| 方式 | 操作 | 适合 |
|---|---|---|
| **推荐** | 双击 `start.bat` | 自动打开浏览器。麦克风权限只需要允许一次 |
| 直接打开 | 双击 `index.html` | 计时、点名、分组、骰子可用。麦克风工具每次都会询问权限 |

推荐 Chrome 或 Edge。`start.bat` 的黑色窗口要一直开着。8765 被占用时会改用 8766、8767……，以窗口里的地址为准。

## 离线工具

| 工具 | 文件 | 说明 |
|---|---|---|
| 音浪小球 | `tools/noise-balls.html` | 鼓励大声朗读。声音越大，小球跳得越高 |
| 安静挑战 | `tools/quiet-challenge.html` | 火箭、小花、圆环。保持安静才能前进 |
| 安静花园 | `tools/quiet-garden.html` | 花园 / 森林 / 海底。安静时长出植物，太吵会下雨 |
| 音量等级图 | `tools/voice-levels.html` | 卡片或台阶，文字可以改 |
| 计时器 | `tools/timer.html` | 圆环、扇形、进度条、水箱、记分牌；结束有「时间到！」 |
| 课程表 | `tools/schedule.html` | 课间倒计时大屏，以及可打印的周课表 |
| 班务大屏 | `tools/class-board.html` | 时钟、课表、值日、作业、通知、积分和倒数日 |
| 随机点名 | `tools/name-picker.html` | 转盘、老虎机、翻牌 |
| 随机分组 | `tools/group-maker.html` | 数字 / 动物 / 太空 / 水果队名，可打印 |
| 班级积分 | `tools/class-points.html` | 学生、小组、全班；宠物、小卖部、排行榜。数据默认在本机 |
| 课堂骰子 | `tools/dice.html` | d6–d20，1–6 颗 |
| 学期花园 | `tools/semester-garden.html` | 每次安静种一株。离线可看本机记录；云端会员检查需要服务器 |

首页可以搜索、按分类筛选、收藏，并显示最近使用的工具。这些记录只在本机浏览器里。每个工具有 5 种舞台背景，并支持浅色 / 深色主题。

**快捷键**：`F` 全屏 · `H` 隐藏设置栏 · `空格` 开始 / 转动 / 掷骰子 · `R` 重置 · `M` 静音

麦克风只显示相对音量 0–100，不显示分贝，也不录音。开麦后的 2 秒会测量环境底噪。换教室后点「重新测量」。切到其他标签页时，音浪小球和安静挑战会暂停；计时器不受影响。

## 需要自己的服务器

| 功能 | 地址 | 说明 |
|---|---|---|
| 课堂助手 | `/assistant` | 登录后使用。模型名称和价格写在 `server/config.json` |
| 生图工作台 | `/workbench` | 登录后使用。公开示例使用 Grok 的 `aspect_ratio` 格式 |
| 账号和看板 | `/account`、`/admin` | 注册、点数、访问统计 |

部署、邮件和管理员密码见 [server/README.md](server/README.md)。提交前运行 `node dev/scan-secrets.mjs`。

## 仓库里有什么

| 路径 | 作用 |
|---|---|
| `index.html`、`tools/`、`assets/` | 网站页面。没有构建步骤，改完刷新即可 |
| `start.bat`、`serve.ps1` | 用 Windows 自带的 PowerShell 在本机打开 |
| `server/` | Node.js 22.13+ 服务器 |
| `docs/GROK.md` | 填写 Grok 密钥 |
| `docs/SMART-DISPLAY-MIC-COMPATIBILITY.md` | 教学大屏麦克风排查看法 |
| `secrets.example/` | 密钥文件样例。真实文件放在被忽略的 `secrets/` |
| `dev/` | 本地测试，不需要交给老师 |
| `deploy/` | 在自己的服务器上备份和更新 |
| `CHANGELOG.md` | 版本记录。版本号在 `assets/js/config.js` |

页面不使用 ES 模块，因此双击 `index.html` 也能运行。麦克风测试可在网址后加 `?fakemic=1`。逻辑测试运行 `node dev/mic-test.js`。
