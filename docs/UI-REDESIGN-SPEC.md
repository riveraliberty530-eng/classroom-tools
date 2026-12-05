# ClassKit 界面与交互改版规格 · UI Redesign Spec

> 版本：草稿 v1（2026-10-12）· 作者：设计负责人（Claude）· 实施：工程师按本文逐条实现
> 适用代码：`main` 分支 f30c43d 之后的工作区。本文只规定 **界面 (UI) 和交互 (interaction)**，不改服务器接口 (API)、计费和业务逻辑。
> 发布范围：本次改版和已提交的课堂助手优化一起作为 **v0.5** 发布（v0.5 尚未部署），更新记录写进 `CHANGELOG.md` 现有的 v0.5 小节，不新建版本号。

## 目录

1. 现状诊断
2. 设计原则
3. 信息架构与导航
4. 设计系统
5. 页面级方案
6. 交互规范
7. 实施计划
8. 不要做的事

---

## 1. 现状诊断

### 1.1 怎么看的

- 阅读了 `README.md`、`CHANGELOG.md`、`CODEX-HANDOFF.md`、`docs/COMPETITOR-OURTEACHER.md`、`docs/SMART-DISPLAY-MIC-COMPATIBILITY.md`，以及 `assets/css/main.css`、`assets/js/{core,ui,i18n,home,feedback,roster,semester}.js`、`server/{assistant,account,workbench,dashboard}.html`、`tools/*.html`、`server/*.mjs` 里和页面相关的部分。
- 实际渲染：`.claude/launch.json` 里的 `classkit`（:8765）没能启动，因为 8765 端口被另一个 `python.exe` 占用（返回 `{"error": "not found"}`，不是本项目）。所以全部页面都用 `classkit-node-test`（`dev/ui-test-server.mjs`，:8792，假 AI、临时数据库 `dev/data/ui-test.db`）查看，它同时提供静态页面和服务器页面。
- 截图尺寸：1440×900（桌面）、1920×1080（大屏）、375×812（手机）；浅色和深色；中文界面为主。
- 登录状态：注册了一个临时测试账号（只在 `dev/data/ui-test.db` 里），看了"未登录"和"免费会员、0 点数"两种状态。**没有实际看到 Pro 状态**：给测试账号开通 Pro 的命令被权限规则拦下，Pro 相关界面按代码推断。运营看板需要管理员登录，只看了登录页，看板本身按代码判断。
- 对比度用 WCAG 2.x 公式计算（脚本在本次会话的临时目录，不进仓库）。

### 1.2 最严重的问题：像两个产品

| # | 问题 | 证据 | 影响 |
|---|---|---|---|
| D1 | 服务器页面不用 `main.css`，各自内联一套样式和颜色 | `server/account.html:8-46`、`server/workbench.html:8-51`、`server/assistant.html:8-167`（160 行 CSS）、`server/dashboard.html:8-86`。令牌名也不同：服务器页用 `--card`/`--soft`/`--ok`，`main.css` 用 `--surface`/`--surface-2`/`--good`；红色 `--bad` 一个是 `#c53030`，一个是 `#e11d48` | 从工具进入助手/账号/工作台，颜色、按钮、圆角、字号都变了，像换了网站 |
| D2 | 顶栏有 4 种写法 | 工具和首页：`core.js:355-441` 生成的 `.topbar`；助手：`assistant.html:195-202` 的 `.topbar`（其实是模型选择栏）；看板：`dashboard.html:89-104` 的 `<header class="top">`；账号页、工作台、学期花园：**没有顶栏**（工作台只有 `workbench.html:55` 一行文字链接） | 没有统一的"回首页 / 换工具 / 我的账号"位置 |
| D3 | 主题偏好互不相通 | 工具用 `ck.theme`（`core.js:109`）；助手用 `ck.assistant.theme`（`assistant.html:299-302`）；工作台用 `wb-theme`，而且**每次打开都把系统主题写进去**（`workbench.html:165-168`）；账号页没有主题按钮。实测：在工具里选深色（`ck.theme = "dark"`）后打开 `/account`，页面仍是浅色 | 老师在工具里调好的深色，进账号页又变回浅色 |
| D4 | 语言偏好互不相通 | 工具用 `i18n.js` + `ck.lang` 切换；服务器页面全部写死"中文 · English"并排（例如 `assistant.html:173-175`、`account.html:63-67`），没有语言按钮；服务器返回的模型名也是中文（`server/assistant.mjs:49` 的 `TIER_LABEL`） | 英文老师在助手里看到一半中文；中文老师看到满屏英文括注，信息密度翻倍 |
| D5 | 字体栈不同 | `main.css:20` 有 `-apple-system`、`'Noto Sans SC'`；服务器页（如 `account.html:13`）没有 | Mac / Linux / 部分大屏上字体不一致 |
| D6 | 学期花园（Pro）是"孤岛" | `tools/semester-garden.html` 引用了 `main.css`，但没有顶栏、没有加载 `core.js`/`i18n.js`（只有 `semester.js`，第 109 行），文字写死双语 | 没有回首页的路；主题和语言都不跟随 |

### 1.3 导航和流程

| # | 问题 | 证据 | 影响 |
|---|---|---|---|
| N1 | 首页和工具页**没有任何账号入口** | `core.js:394-440` 顶栏右侧只有反馈、语言、主题、设置栏、全屏 | 老师不知道在哪登录、在哪看点数 |
| N2 | 账号页**没有回首页的链接**；登录后的会员页也**没有课堂助手的链接** | `account.html` 全文只有 `/workbench`、`/tools/semester-garden.html`（第 133 行）和条款链接（第 88 行） | 从账号页出去只能按浏览器后退 |
| N3 | 账号页副标题误导 | `account.html:51`"注册后可以使用 Pro 高级功能"——注册得到的是免费会员，不是 Pro；而且登录后仍然显示 | 期望落差 |
| N4 | 新账号 0 点数是"死胡同" | 实测：新注册账号 `credits: "0"`；进助手后可以正常输入和发送，发出后才在气泡里显示红字"点数不足……你的余额是 0"，没有任何下一步按钮；工作台的"生成图片（消耗 0.1 点）"按钮在 0 点数时仍可点 | 第一次使用就失败，而且不知道怎么办 |
| N5 | 工具菜单是 14 项的平铺列表，在线功能混在里面 | `core.js:378-385` 遍历全部 `CK.TOOLS`；`semester-garden`（Pro）、`assistant`、`workbench`（需登录）没有任何标记 | 上课时切工具要在 14 项里找；点到需登录的功能才知道 |
| N6 | 离线（`file://`）时在线功能链接是坏的 | `core.js:349-353` 的 `toolHref` 对 `path: '/assistant'` 生成 `./assistant`、`../assistant`；`file://` 下指向不存在的文件 | README 推荐的离线用法里，首页"课堂助手"卡片点开是浏览器错误页 |
| N7 | Pro 的"下一步"不存在 | 账号页 `account.html:322`"开通方式以后会在这里说明"；所有 Pro 提示（助手模型下拉、工作台 Pro 模型、学期花园、积分云同步）各说各的，没有共同的目的地 | 用户看到 Pro 但找不到说明页 |
| N8 | 登录后回跳只支持 4 个页面 | `account.html:211-216` 的 `NEXT_PAGES` 只有工作台、助手、学期花园、班级积分 | 从首页或其他工具去登录，登录后停在账号页 |
| N9 | 工作台"生成"按钮在首屏之外 | 1440×900 实测按钮位于 y≈1246px，前面是使用指南和 3 张步骤卡 | 每次生成都要往下滚；投屏演示时看不到结果区 |

### 1.4 投屏、触控和大屏

实测（1440×900，`getBoundingClientRect` + `getComputedStyle`）：

| 控件 | 现在 | 目标（见第 4 节） | 位置 |
|---|---|---|---|
| 顶栏图标按钮 `.icon-btn`（主题、设置栏） | 38×38 | 44×44 | `main.css:128` |
| 语言切换 `.lang-seg button` | 34px 高 | 44px | `main.css:131-133` |
| 设置栏分段按钮 `.seg button` | 34px 高、14px 字 | 44px、15px | `main.css:132` |
| 收藏星 `.fav-btn` | 32×32 | 44×44 | `main.css:198` |
| 分类标签 `.cat-chip` | 36px 高 | 44px | `main.css:188` |
| 卡片标签 `.tag` | 11px 字、19px 高 | 12px 字 | `main.css:205` |
| 缺席名单 `.chip` | 约 30px 高（按 CSS 推算）、13px 字 | 36px（触屏 44px） | `main.css:148` |
| 复选框 `.check input` | 18×18（整行 24px 高） | 整行 ≥44px，框 22px | `main.css:143-144` |
| 输入框 `.input` | 15px 字 | 16px（iOS 小于 16px 会自动放大页面） | `main.css:137` |
| 设置栏小标题 `.panel h3`、快捷键说明 `.keys` | 13px | 14px | `main.css:242-243` |
| 计时器"开始" `.btn-xl` | 170×68 ✓ | 保持 | `main.css:125` |
| 计时数字 `.big-time` | 150px（隐藏设置栏 190px）✓ | 保持 | `main.css:297-298` |

其他问题：

- **全屏后"退出全屏"按钮看不见**：`.fs-exit` 的 `opacity: 0`，只在鼠标悬停时出现（`main.css:249-251`）。触摸屏没有悬停，老师在一体机上全屏后**没有可见的退出方法**（只能按 Esc）。
- **全屏失败时没有替代方案**：`core.js:192-200` 只弹提示"当前环境无法全屏"。教学软件内嵌的 Android WebView 常常不支持全屏 API（和 `docs/SMART-DISPLAY-MIC-COMPATIBILITY.md` 里麦克风权限是同一类限制）。
- **原生 `alert/confirm/prompt` 共 33 处**（清单见 7.7 节）。字很小、样式不受控；在部分内嵌 WebView 里（宿主应用没处理 JS 对话框时）可能根本不显示，`confirm()` 直接返回 false，表现为"点删除没反应"。**这一点没有在真机上验证。**
- 计时器设置栏"自定义时长"的"设定"按钮在中文下被挤成两行（38×57px，`main.css:310` 的 `.time-inputs`）。
- 1920×1080 隐藏设置栏后，舞台主题（如"日落"）是浅色，而顶栏仍跟随应用主题是深色，顶部有一条明显的深色带（只在非全屏时出现）。
- 手机 375 宽：工具页顶栏挤了 8 个控件，"全屏"按钮被压到边缘（36px 宽，文字隐藏）；助手页顶栏折成 3 行。

### 1.5 对比度（WCAG AA：正文 4.5:1，大字和控件边框 3:1）

| 组合 | 对比度 | 结论 | 用在哪 |
|---|---|---|---|
| 浅色 `--good #16a34a` / 白 | 3.30 | ✗ 小字不合格 | `.cp-sync-status.ok`、`.fb-error.ok`、`.cp-hrow b.pos` 等 |
| 浅色 `--warn #e69100` / 白 | 2.50 | ✗ | `.cp-item-cost`（小卖部价格）、`.sc-sample` |
| 深色 `--bad #e11d48` / `#171b24` | 3.67 | ✗ 小字不合格（深色主题没有单独的红色） | 所有错误提示 |
| 浅色 `--line #e3dccd` / 白 | 1.36 | ✗ 输入框边框看不出来（投影上完全消失） | `.input`、`.btn` 边框 |
| 标签"新" 白 / `#f97316` | 2.80 | ✗ | `main.css:208` |
| 标签"需登录" 白 / `#0ea5e9` | 2.77 | ✗ | `main.css:210` |
| 标签 PRO 白 / `#8b5cf6` | 4.23 | ✗（11px 小字） | `main.css:209` |
| 日落舞台 `--muted #6d4f63` / 渐变深端 `#b5838d` | 2.24 | ✗ | `main.css:418` |
| 安静花园主按钮 白 / `#16a34a` | 3.30 | ✗ | `main.css:617` |
| 浅色 `--ink` / `--bg` | 14.35 | ✓ | 正文 |
| 浅色 `--muted` / `--bg` | 5.28 | ✓ | 说明文字 |
| 深色 `--muted` / `--bg` | 7.39 | ✓ | 说明文字 |
| 主按钮 白 / `--brand #2f5bea` | 5.52 | ✓ | `.btn-primary` |

另外两个深色模式的实际 bug：

- **助手的模型下拉框在深色下几乎看不见**：`assistant.html:16` 只给 `select` 设了 `color: inherit`（浅色字），没有背景色，也没有声明 `color-scheme: dark`，结果是白底浅字（手机深色模式实测）。
- 助手、账号、工作台的深色令牌都没有 `color-scheme: dark`，原生控件（下拉、日期、滚动条）保持浅色。

### 1.6 其他发现

- `a.btn` 有下划线：`.btn` 没写 `text-decoration: none`（`main.css:111-116`），首页"打开音浪小球""查看全部工具"两个按钮实测 `text-decoration-line: underline`。
- 首页标签 `.tag` 用 11px、字重 800，投影上很难读。
- 首页移动端：英雄区动画画布占了大半屏，工具列表从第 792px 才开始。
- 学期花园、积分云同步里的 Pro 提示各自写文案，按钮去向不同（`../account?next=...` 或 `/account?next=...`）。

### 1.7 代码结构问题（影响改版方式）

- `server/assistant.html` 共 1170 行：CSS 第 8-167 行，HTML 第 168-275 行，JS 第 276-1168 行（约 890 行，含 Markdown 渲染、10 种产出物渲染、投屏问答、单词卡、应用库、发送流式请求）。
- **类名冲突**：服务器页的类名和 `main.css` 重名但含义不同，直接引入 `main.css` 会互相污染：
  - `.btn`：服务器页里默认就是蓝色主按钮，`main.css` 里默认是白色次按钮；服务器页的 `.btn.ghost`、`.btn.small` 在 `main.css` 里不存在。
  - `.stage`：助手里是全屏投屏层（`position: fixed`，`assistant.html:95`），`main.css` 里是工具舞台。
  - `.topbar`：助手里是模型栏（`assistant.html:36`），`main.css` 里是全站顶栏（`position: sticky; height: 60px`）。
  - `.card`：账号页、工作台里是普通容器，`main.css` 里是首页工具卡片（flex 布局、悬停上浮）。
  - `.seg`：工作台里是大选项卡片（`workbench.html:25-28`），`main.css` 里是分段按钮。
  - `.brand`：助手侧栏标题 vs 顶栏商标。
- 服务器启动时一次性读入页面（`server/accounts.mjs:34`、`server/image-workbench.mjs:31`、`server/assistant.mjs:35`、`server/node-server.mjs:85`）：**改了 `server/*.html` 必须重启服务器才看得到**。
- 静态文件白名单 `server/node-server.mjs:97`：只公开 `/`、`/index.html`、`/privacy.html`、`/terms.html`、`/tools/*.html`、`/assets/**`。**新的共用 CSS/JS 必须放在 `assets/` 下**，否则线上 404。
- `core.js` 的 `buildTopbar()` 用"`data-page` 是否在 `CK.TOOLS` 里"判断是不是工具页（`core.js:359`）。`assistant` 和 `workbench` 也在 `CK.TOOLS` 里，所以如果服务器页直接用现在的 `core.js`，会多出"设置栏""全屏"两个按钮。
- 会员会话 cookie `ck_member` 是 `HttpOnly`（`server/accounts.mjs:176`），前端读不到，只能用 `GET /api/account/me` 判断登录状态（返回 401 = 未登录；200 = `{ email, phone, plan, proUntil, credits }`）。

## 2. 设计原则

1. **投屏优先 (Projection first)**：舞台区（学生看的部分）的文字在 1920×1080 下不小于 24px，关键数字用 `vmin` 随屏幕放大；舞台上不放只给老师看的小字和细线。正文对比度至少 4.5:1，舞台文字建议 7:1——投影仪在亮教室里会把对比度"吃掉"一半以上。
2. **一个产品、一个外壳 (One product, one shell)**：所有面向老师的页面（首页、工具、助手、工作台、账号、学期花园、隐私、条款）使用同一个顶栏、同一套令牌 (design tokens)、同一个主题偏好 `ck.theme` 和语言偏好 `ck.lang`。只有运营看板（管理员专用）例外，见 5.7。
3. **免费工具安静、不打扰 (Free tools stay quiet)**：免费工具永远不弹登录框、不弹升级框、不挡住舞台。账号入口只以一个小图标出现在顶栏；登录提示只出现在真正需要登录的功能旁边。
4. **先说明，再收费 (Explain before charging)**：凡是要登录、要点数、要 Pro 的地方，在老师点击**之前**就写清楚：要什么、花多少、现在余额多少、不够怎么办。失败时一定给出下一步按钮，不能只显示一行红字。
5. **按触屏的手指设计 (Touch-sized)**：可点控件不小于 44×44px（唯一例外是设置栏里主要用鼠标编辑的密集行，桌面 36px、触屏设备自动放大到 44px，见 4.4）；舞台上的主要操作不小于 56px，最重要的一个不小于 64px；任何功能都不能只靠鼠标悬停才看得到。
6. **离线可用，在线增强 (Offline first, progressive enhancement)**：用 `file://` 双击打开时，免费工具 100% 可用，不报错、不出现坏链接；检测到服务器后，账号和在线功能才出现。
7. **演进，不推倒 (Evolve, don't replace)**：保留 `main.css` 的令牌名、所有 localStorage 键、`i18n.js` 机制、页面元素 ID 和服务器接口；以"新增令牌和组件 + 替换内联样式"为主，不重写工具逻辑。

## 3. 信息架构与导航

### 3.1 站点地图 (sitemap)

```
ClassKit
├── 首页  /  (index.html)                                   公开 · 离线可用
├── 课堂工具（免费 · 不需要登录 · 离线可用）
│   ├── 音量与声音   noise-balls · quiet-challenge · quiet-garden · voice-levels
│   ├── 时间         timer · schedule · class-board · semester-garden〔Pro · 需在线〕
│   ├── 学生与分组   name-picker · group-maker · class-points〔云同步 = Pro〕
│   └── 课堂小游戏   dice
├── AI 助手（需要登录 + 点数 · 只能在线）        ← 原分组"创作 / Create"改名
│   ├── 课堂助手   /assistant    标准模型：会员；Pro 模型：Pro 会员
│   └── 生图工作台 /workbench    基础模型：会员；Pro 模型：Pro 会员
├── 我的账号  /account（只能在线）
│   ├── 未登录：登录 · 注册 · 找回密码
│   └── 已登录：概览 · Pro 会员 (#plan) · 点数 (#credits) · 邀请好友 (#invite) · 账号与安全 (#security)
├── 隐私说明 /privacy.html · 服务条款 /terms.html             公开 · 离线可用
└── 运营看板 /admin（管理员专用，不出现在任何导航里）
```

分组 id 不变（`CK.TOOLS[].group` 仍是 `noise/time/people/fun/create`，`ck.home.cat` 里存的值不受影响），只改 `group.create` 的显示文字：中文"AI 助手"，英文"AI tools"。

### 3.2 页面类型与外壳

`core.js` 按下面的规则自动判断页面类型，**不需要**在 HTML 里新增属性：

| 类型 | 判断规则 | 页面 | 顶栏左侧 | 顶栏页面操作 | 账号区 |
|---|---|---|---|---|---|
| 首页 | `data-page="home"` | `index.html` | 商标 | 无 | 完整 (full) |
| 舞台工具 | 页面里有 `.tool` | `tools/*.html`（学期花园除外） | 商标 + 当前工具 ▾ | ☰ 设置栏、⛶ 全屏 | 紧凑 (compact) |
| 在线应用 / Pro 页 | `data-page` 在 `CK.TOOLS` 里但没有 `.tool` | `/assistant`、`/workbench`、`tools/semester-garden.html` | 商标 + 当前应用 ▾ | 无 | 完整 |
| 普通页面 | 其他 | `/account`、`privacy.html`、`terms.html` | 商标 + "全部工具" ▾ | 无 | 完整 |
| 管理 | 不加载 `core.js` 的顶栏 | `/admin` | 自己的顶栏（见 5.7） | — | — |

### 3.3 统一顶栏 (global top bar)

桌面（宽度 ≥ 821px）：

```
舞台工具页（未登录）
┌──────────────────────────────────────────────────────────────────────────────────────────┐
│ ●●● ClassKit │ ⏱ 计时器 ▾ │                      │💬 反馈│ EN│中文 │ ◐ │ 👤 ┃ ☰ │ ⛶ 全屏 │
└──────────────────────────────────────────────────────────────────────────────────────────┘
  商标→首页     工具菜单                              全局设置 ─────────── 账号  页面操作（最常用，放最右）

在线应用 / 普通页面（未登录）
│ ●●● ClassKit │ 💬 课堂助手 ▾ │                         │💬 反馈│ EN│中文 │ ◐ │ [ 登录 ] │

已登录（免费会员）                                                         头像 + 点数
│ ●●● ClassKit │ 🧰 全部工具 ▾ │                     │💬 反馈│ EN│中文 │ ◐ │ (W) 点数 1.20 ▾ │

已登录（Pro 会员）
│ ●●● ClassKit │ 🧰 全部工具 ▾ │                 │💬 反馈│ EN│中文 │ ◐ │ (W)ᴾᴿᴼ 点数 8.40 ▾ │
```

手机 / 窄屏（宽度 ≤ 820px）：反馈、语言、主题收进"⋯ 更多"菜单，商标只显示圆点，工具菜单只显示图标。

```
│ ●●● │ ⏱ ▾ │                         │ ⋯ │ 👤 │ ☰ │ ⛶ │     ← 舞台工具页：最多 6 个 44px 按钮
│ ●●● │ 🧰 ▾ │                             │ ⋯ │ 登录 │     ← 其他页面
```

"⋯ 更多"菜单内容（只在 ≤ 820px 出现）：语言（EN / 中文 分段按钮）、主题（浅色 / 深色）、反馈（调用 `CK.feedback.open()`）、隐私说明、服务条款；舞台工具页再加"快捷键"一项（打开快捷键对话框，内容同设置栏底部 `.keys`）。

### 3.4 账号状态 (account state)

由 `core.js` 新增的 `CK.account` 统一判断，每个页面只请求一次：

| 状态 | 判断 | 首页 / 应用 / 普通页面的账号区 | 舞台工具页的账号区 | 在线功能入口（首页卡片、工具菜单） |
|---|---|---|---|---|
| `none` 无服务器 | `location.protocol === 'file:'`；或 `GET /api/account/me` 网络失败、返回 401/200 以外的状态 | 不显示 | 不显示 | 显示"在线"标签；点击不跳转，弹出说明（F7） |
| `guest` 未登录 | 401 | 文字按钮"登录"（`.btn.btn-sm`） | 👤 图标按钮，点开是说明小窗（见下） | 显示"需登录"标签，正常跳转 |
| `member` 免费会员 | 200 且 `plan === 'free'` | 头像 + "点数 X" ▾ | 只显示头像 ▾ | 同上 |
| `member` Pro 会员 | 200 且 `plan === 'pro'` | 头像（带 PRO 角标）+ "点数 X" ▾ | 头像（带 PRO 角标）▾ | 同上 |

说明：在 `/account` 页面本身（`data-page="account"`），未登录时顶栏**不显示**"登录"按钮（页面主体就是登录表单）。管理员 cookie 和会员 cookie 是分开的。管理员没登录会员账号时，顶栏显示"登录"，但助手仍按 `info.admin` 正常工作——这是现状，不改。

会员菜单（点击头像打开）：

```
┌────────────────────────────────┐
│ (W)  w***@school.org            │  邮箱只在菜单打开时显示，并做部分遮挡（见 6.6）
│      免费版 · 点数 1.20          │  Pro：Pro 会员 · 到期 2026-11-30
├────────────────────────────────┤
│ 👤 我的账号                      │  /account
│ 🪙 点数与记录                    │  /account#credits
│ 🎁 邀请好友得点数                 │  /account#invite
├────────────────────────────────┤
│ 💬 课堂助手                      │  /assistant
│ 🎨 生图工作台                    │  /workbench
├────────────────────────────────┤
│ ✨ 了解 Pro                     │  /account#plan（只对免费会员显示）
│ ↩ 退出登录                      │  POST /api/account/logout，然后 location.reload()
└────────────────────────────────┘
```

舞台工具页未登录时 👤 的说明小窗（不是对话框，不遮挡舞台中心）：

```
┌──────────────────────────────────────────┐
│ 账号（可选）                                │
│ 这个工具不需要登录，数据只保存在这台电脑上。       │
│ 登录后可以使用课堂助手、生图工作台和 Pro 功能。    │
│ [ 登录 ]   [ 注册 ]                        │
└──────────────────────────────────────────┘
```

### 3.5 工具菜单（分组）

工具菜单出现在除首页以外的所有页面，替代现在的 14 项平铺列表。

```
┌─────────────────────────────────────────────────────────────┐
│ 🏠 首页 · 全部工具                                            │
│ 最近使用  [⏱ 计时器] [🎡 随机点名] [⭐ 班级积分] [🔵 音浪小球]      │  ← 读 ck.recent，最多 4 个，不含当前页
├──────────────────────────────┬──────────────────────────────┤
│ 音量与声音                      │ 学生与分组                     │
│  🔵 音浪小球                    │  🎡 随机点名                    │
│  🤫 安静挑战                    │  👥 随机分组                    │
│  🌳 安静花园                    │  ⭐ 班级积分                    │
│  🔈 音量等级图                  │ 课堂小游戏                      │
│ 时间                           │  🎲 课堂骰子                    │
│  ⏱ 计时器              ✓ 当前   │ AI 助手                        │
│  📅 课程表                     │  💬 课堂助手          〔需登录〕  │
│  🖥 班务大屏                    │  🎨 生图工作台        〔需登录〕  │
│  🌱 学期花园            〔PRO〕  │                               │
└──────────────────────────────┴──────────────────────────────┘
```

- 宽度 ≥ 900px：两栏，面板宽 560px；更窄：一栏，宽 `min(360px, 100vw - 16px)`。
- 最大高度 `calc(100dvh - var(--topbar-h) - 16px)`，超出时面板内部滚动。
- 每一行高 44px；当前页加 `aria-current="page"` 和 ✓。
- 离线（状态 `none`）时，AI 助手两项显示"在线"标签，点击走 F7。

### 3.6 关键流程 (user flows)

**F1 免费工具 → 课堂助手（未登录）→ 登录 → 回到助手**

1. 老师在计时器页打开工具菜单 → "AI 助手 › 课堂助手〔需登录〕"。
2. `/assistant` 显示外壳顶栏 + 登录门槛卡 `.gate`：标题、三条"能帮你做什么"、费用说明、主按钮"登录"、次按钮"注册新账号"、文字链接"返回首页"。
3. 点"登录" → `/account?next=%2Fassistant`；账号页顶部 `.notice`："登录或注册后，会自动回到「课堂助手」。"，旁边有"← 返回「课堂助手」"链接（不登录也能回去）。
4. 登录成功 → 自动回到 `/assistant`（现有逻辑）；顶栏变成头像 + 点数。
5. 如果余额为 0 → 输入框上方出现"点数不足"提示条（F3），"发送"按钮禁用。

**F2 注册（含邀请链接 `?ref=`）**

1. `/account?ref=CODE` → 直接显示"注册"；顶部 `.notice.is-ok` 显示现有的邀请说明。
2. 邮箱 → "获取验证码"（60 秒倒计时，现有）→ 验证码 → 手机号（选填）→ 密码 → 勾选"我是成年老师……" → 注册。
3. 成功：有 `next` 时显示邀请奖励结果，2.5 秒后回跳（现有）；没有 `next` 时停在会员概览，概览卡显示"下一步"按钮：课堂助手 / 生图工作台。

**F3 点数不足**

- 位置：助手输入框上方；工作台生成按钮上方；账号页点数卡。
- 样式：`.notice.is-warn`。文案见 i18n `gate.credits.*`（第 4.6 节）："现在余额 {balance} 点。课堂助手按实际用量扣点数，生成一张图 {price} 点。目前可以通过邀请好友获得点数，在线充值还没有开通。"
- 按钮：[邀请好友得点数] → `/account#invite`；[刷新余额] → 重新请求 `/api/assistant/info` 或 `/api/workbench/info`。
- 余额为 0 且不是管理员：助手"发送"、工作台"生成"按钮禁用（`disabled` + `aria-describedby` 指向提示条）。
- 余额大于 0 但可能不够：不预先拦截（扣多少由服务器估算），服务器返回 402 或"点数不足"错误后显示同一个提示条。服务器仍是唯一的判断依据。

**F4 免费会员 → Pro 功能**

- 入口：助手模型选择（Pro 选项禁用 + "了解 Pro"链接）、工作台 Pro 模型卡片（PRO 徽章）、学期花园门槛卡、班级积分"云同步（Pro）"、助手侧栏底部存储说明。
- 统一去向：`/account#plan`。
- "Pro 会员"一节：Pro 包含什么（云端保存助手对话、Pro 对话模型、Pro 生图模型、学期花园、班级积分云同步）、当前状态、怎么开通（**文案待用户确定**，见第 8 节后的开放问题）。不放"购买"按钮，因为在线支付没有开通。

**F5 账号页 → 回去工作**

- 会员概览卡：大号点数余额、套餐、Pro 到期日、三个快捷按钮（课堂助手、生图工作台、学期花园；免费会员的学期花园按钮带 PRO 徽章，仍可点，点进去看到门槛卡）。
- 有 `next` 时，概览卡第一行是主按钮"继续去「课堂助手」→"。

**F6 退出登录**

- 顶栏菜单"退出登录" → `POST /api/account/logout` → `location.reload()`。
- 账号页的"退出登录"按钮：保持现有行为（切回登录表单），同时刷新顶栏账号区（调用 `CK.account.refresh()`）。

**F7 离线时点在线功能**

- `file://` 下首页"AI 助手"分组的卡片、工具菜单里的在线项显示"在线"标签；点击不跳转，弹出对话框：标题"需要联网使用"，正文"课堂助手和生图工作台需要通过 ClassKit 网站使用，并且要登录。现在打开的是离线版，所以打不开。"，按钮 [知道了]。
- 学期花园保留现有的"请在网站上打开"门槛内容，只换成 `.gate` 样式。

### 3.7 返回与退出规则

| 场景 | 规则 |
|---|---|
| 任何页面 | 点商标回首页。浏览器"后退"始终有效：菜单、弹出层、提示条都**不写入**浏览历史 |
| 菜单 / 弹出层 | Esc、点击外面、再点一次触发按钮都关闭；关闭后焦点回到触发按钮 |
| 对话框 | Esc 和"取消"关闭；危险操作（删除、注销）的对话框点遮罩**不**关闭 |
| 全屏 | Esc（浏览器自带）或右上角"退出全屏"按钮（始终可见，见 6.4） |
| 伪全屏（全屏 API 不可用时） | 同一个"退出全屏"按钮；Esc；F 键 |
| 助手投屏层（问答游戏、单词卡） | Esc 或"✕ 退出"；同时退出真全屏（现有逻辑） |
| 账号页带 `next` | 登录 / 注册成功自动回跳；未登录时顶部提示条里有"← 返回「X」"链接，已登录时有"继续去「X」→"按钮 |
| 门槛页 `.gate` | 提供"返回首页"链接；**不**自动跳转到登录页 |

### 3.8 登录和升级提示出现在哪里

| 位置 | 什么时候出现 | 形式 | 去向 |
|---|---|---|---|
| 顶栏账号区 | 在线时始终 | 文字按钮 / 图标 | `/account?next=当前页`（当前页在白名单里时） |
| 首页工具卡片 | 始终 | 卡片标签"需登录 · 消耗点数" / "PRO" | 卡片本身 |
| 工具菜单 | 打开菜单时 | 行尾标签 | 同上 |
| `/assistant` 未登录 | 打开页面 | 整页门槛卡 `.gate` | 登录 / 注册 |
| `/workbench` 未登录 | 打开页面 | 生成区域内嵌门槛（表单仍可看、可填） | 登录 / 注册 |
| 学期花园 未登录 / 免费会员 | 打开页面 | 门槛卡 `.gate`（Pro 变体） | 登录 / 了解 Pro |
| 班级积分设置栏"云同步" | 在线时 | 现有区块，换成 `.upsell` 样式 | 登录 / 了解 Pro |
| 安静挑战 / 安静花园完成时 | 只对 Pro 会员 | 现有 toast"已在学期花园种下一株"（不变） | — |
| 助手模型选择 | Pro 选项不可用时 | 下拉框旁的文字链接"了解 Pro" | `/account#plan` |
| 工作台 Pro 模型 | 免费会员 / 未登录 | 卡片 PRO 徽章；选中后生成按钮禁用并说明原因 | `/account#plan` |
| 点数不足 | 余额 0，或服务器返回点数不足 | `.notice.is-warn` | `/account#invite` |

**禁止**：在免费工具的舞台上弹窗；打开页面时自动弹登录框；倒计时或动画催促；出现"立即购买""免费试用"等目前不存在的功能。

### 3.9 登录回跳白名单 (`next`)

- 账号页的 `NEXT_PAGES`（`account.html:211-216`）改为按规则校验，允许：`/`、`/index.html`、`/assistant`、`/workbench`，以及 `/tools/<id>.html`（`<id>` 必须是 `CK.TOOLS` 里的 id，且没有 `path` 字段）。其他值一律忽略——保持"只允许跳回本站页面"的安全性质。
- 校验：`/^\/tools\/([a-z-]+)\.html$/` 匹配后再查 `CK.TOOLS`；不用 `startsWith`，不接受 `//`、协议、`..`、查询参数。
- 显示名用 i18n：工具用 `tool.<id>.name`；首页用 `nav.home`。
- 顶栏"登录"按钮只有在当前页面在白名单里时才带 `next`。

## 4. 设计系统

所有令牌写在 `assets/css/main.css` 顶部的 `:root`，深色值同时写进 `@media (prefers-color-scheme: dark) { :root:not([data-theme='light']) {…} }` 和 `:root[data-theme='dark'] {…}` 两处（和现在一样，两处必须一模一样）。**现有令牌名和数值不改**，只新增；唯一的数值调整是"日落"舞台的 `--muted`（见 4.1.3）。

### 4.1 颜色令牌

#### 4.1.1 现有令牌（保留，补充用途约束）

| 令牌 | 浅色 | 深色 | 用途（新约束） |
|---|---|---|---|
| `--bg` | `#f6f3ec` | `#0f1218` | 页面底色 |
| `--surface` | `#ffffff` | `#171b24` | 卡片、顶栏、设置栏、对话框 |
| `--surface-2` | `#efeae0` | `#212734` | 次级底色：分段控件底、悬停、标签底 |
| `--ink` | `#1c2230` | `#eef1f6` | 正文 |
| `--muted` | `#5d6576` | `#9aa3b5` | 说明文字（≥ 4.88:1） |
| `--line` | `#e3dccd` | `#2b3242` | **只用于装饰**：分隔线、卡片边框。不能作为输入框边框 |
| `--brand` | `#2f5bea` | `#6b8cff` | 主按钮、链接、选中态、焦点环 |
| `--brand-ink` | `#ffffff` | `#0b1020` | 主按钮上的文字 |
| `--good` | `#16a34a` | `#16a34a` | **只用于填充、边框、图形**（作文字只有 3.30:1） |
| `--warn` | `#e69100` | `#e69100` | 同上（作文字只有 2.50:1） |
| `--bad` | `#e11d48` | `#e11d48` | 同上（深色下作文字只有 3.67:1） |
| `--stage` | `#fbfaf6` | `#12161e` | 舞台底色 |
| `--shadow` | 不变 | 不变 | 卡片悬停、浮层 |
| `--radius` | `16px` | — | 卡片 |
| `--topbar-h` | `60px` | — | 顶栏高度（不变） |
| `--panel-w` | `330px` | — | 设置栏宽（≥1600px 时改为 360px，见 4.3） |
| `--font` | 不变 | — | 全站字体（服务器页面也改用它） |

#### 4.1.2 新增令牌

| 令牌 | 浅色 | 深色 | 用途 | 对比度（实测） |
|---|---|---|---|---|
| `--line-strong` | `#857c69` | `#75829e` | 输入框、次按钮、复选框、未选中选项卡的边框 | 浅：对白 4.13、对 `--bg` 3.73、对 `--surface-2` 3.45；深：对 `--surface` 4.47、对 `--surface-2` 3.88 |
| `--good-ink` | `#15803d` | `#4ade80` | 绿色**文字**（成功、加分） | 浅：对白 5.02、对 `--bg` 4.53；深：对 `--bg` 10.76 |
| `--warn-ink` | `#b45309` | `#fbbf24` | 橙色文字（价格、提醒） | 浅：对白 5.02、对 `--bg` 4.53；深：11.23 |
| `--bad-ink` | `#be123c` | `#fb7185` | 红色文字（错误、扣分） | 浅：对白 6.29；深：对 `--bg` 6.97、对 `--surface-2` 5.56 |
| `--brand-soft` | `color-mix(in srgb, var(--brand) 10%, var(--surface))` | 同公式 | 信息提示底、菜单当前项 | `--brand` 文字在其上 4.80（浅）/ 4.95（深） |
| `--good-soft` | `color-mix(in srgb, var(--good) 12%, var(--surface))` | 同公式 | 成功提示底 | 文字一律用 `--ink` |
| `--warn-soft` | `color-mix(in srgb, var(--warn) 14%, var(--surface))` | 同公式 | 警告提示底 | 文字用 `--ink`（14.0） |
| `--bad-soft` | `color-mix(in srgb, var(--bad) 10%, var(--surface))` | 同公式 | 错误提示底 | 文字用 `--ink` |
| `--pro` | `#6d28d9` | `#7c3aed` | Pro 徽章底色 | 白字 7.10 / 5.70 |
| `--pro-ink` | `#6d28d9` | `#c4b5fd` | Pro 相关文字链接 | — |
| `--danger-ink` | `#ffffff` | `#1a0b10` | 实心危险按钮上的文字（底色 `--bad-ink`） | 6.29 / 7.10 |
| `--focus` | `var(--brand)` | `var(--brand)` | 焦点环 | 对 `--bg` 4.98 / 6.09 |
| `--overlay` | `rgba(15, 18, 24, .45)` | `rgba(0, 0, 0, .6)` | 对话框遮罩 | — |
| `--tag-new` | `#c2410c` | `#c2410c` | 标签"新"底色 | 白字 5.18 |
| `--tag-login` | `#0369a1` | `#0369a1` | 标签"需登录"底色 | 白字 5.93 |
| `--shadow-sm` | `0 1px 2px rgba(28,34,48,.06)` | `0 1px 2px rgba(0,0,0,.3)` | 静止卡片 | — |
| `--shadow-lg` | `0 2px 6px rgba(28,34,48,.08), 0 16px 48px rgba(28,34,48,.18)` | `0 2px 6px rgba(0,0,0,.4), 0 16px 48px rgba(0,0,0,.5)` | 菜单、对话框、toast | — |

规则：**文字用 `*-ink`，填充和边框用不带 `-ink` 的令牌**。`main.css` 里现有的 `color: var(--good|--warn|--bad)` 全部改成对应的 `*-ink`（清单在 7.2 节 P1）；`background`、`border-color`、`box-shadow` 里的不改。

#### 4.1.3 舞台主题的补充覆盖

舞台主题（`.stage.bg-*`）现在只覆盖了 `--stage/--ink/--muted/--surface/--surface-2/--line/--brand/--brand-ink`。新增令牌也要覆盖，否则浅色值会出现在深色黑板上：

| 主题 | `--line-strong` | `--good-ink` | `--warn-ink` | `--bad-ink` | 其他调整 |
|---|---|---|---|---|---|
| `bg-chalk`（黑板） | `#8fb8a6` | `#86efac` | `#fde68a` | `#ffb3c1` | — |
| `bg-night`（星空） | `#8a95d6` | `#4ade80` | `#fbbf24` | `#fb7185` | — |
| `bg-sunset`（日落） | `#7a5a6c` | `#14532d` | `#7c2d12` | `#9f1239` | `--muted` 从 `#6d4f63` 改为 `#4d3344`（对渐变中段 4.96，原值对深端只有 2.24） |
| `bg-grid`（方格纸） | `#857c69` | `#15803d` | `#b45309` | `#be123c` | — |
| `bg-plain` | 不覆盖，跟随应用主题 | | | | |

同时把 `main.css:427` 的 `.stage.bg-chalk .btn, .stage.bg-night .btn, .stage.bg-sunset .btn { … border-color: var(--line); }` 改成 `border-color: var(--line-strong)`。

### 4.2 字体与字号

字体：全站使用 `var(--font)`；等宽 `--font-mono: ui-monospace, Consolas, 'Cascadia Mono', monospace`（只用于 `.kbd`）。数字一律 `font-variant-numeric: tabular-nums`（计时、点数、表格）。

界面字号（老师操作的部分）：

| 令牌 | 值 | 行高 | 用途 |
|---|---|---|---|
| `--text-xs` | `12px` | 1.3 | 只用于标签 `.tag`、徽章 `.badge-pro`、`.kbd` |
| `--text-meta` | `13px` | 1.4 | 只用于时间戳、字数统计、表格脚注（不能用于说明文字） |
| `--text-sm` | `14px` | 1.5 | 说明文字 `.hint`、字段标题、小按钮、菜单分组标题、设置栏小标题 |
| `--text-md` | `16px` | 1.55 | 正文、输入框（iOS 小于 16px 会放大页面）、默认按钮、菜单项 |
| `--text-lg` | `18px` | 1.4 | 大按钮、卡片标题、对话框正文强调 |
| `--text-xl` | `20px` | 1.3 | 对话框标题、页面区块标题 |
| `--text-2xl` | `24px` | 1.25 | 应用页、门槛卡标题 |
| `--text-3xl` | `32px` | 1.2 | 说明页 h1、账号页点数余额大数字 |
| `--text-hero` | `clamp(34px, 5vw, 54px)` | 1.15 | 首页 h1（现有值） |

舞台字号（学生看的部分，按视口缩放；1920×1080 下的结果写在括号里）：

| 令牌 | 值 | 用途 |
|---|---|---|
| `--stage-text-s` | `clamp(16px, 2.2vmin, 24px)`（24px） | 舞台说明、HUD、角标 |
| `--stage-text-m` | `clamp(20px, 3.2vmin, 36px)`（35px） | 状态文字、选项、副标题 |
| `--stage-text-l` | `clamp(28px, 5vmin, 56px)`（54px） | 题目、大标题 |
| `--stage-text-xl` | `clamp(40px, 9vmin, 110px)`（97px） | 抽中的名字、结果 |
| `--stage-num` | `min(17vmin, 150px)`（150px） | 计时数字（= 现在的 `.big-time`） |
| `--stage-num-full` | `min(19vmin, 190px)`（190px） | 隐藏设置栏 / 全屏时（= 现在的值） |

规则：舞台上给学生读的文字在 1920×1080 下不小于 24px。必做阶段只把新组件（助手投屏层、门槛卡）接到这些令牌上；现有工具的舞台字号在可选阶段 P8 再迁移（现在的值大多已经达标）。

字重：400 正文；600 按钮、标签；700 标题；800 大数字和徽章。

### 4.3 间距、圆角、阴影、动效、层级、断点

```css
:root {
  /* 间距（4px 基准） */
  --space-1: 4px;  --space-2: 8px;  --space-3: 12px; --space-4: 16px;
  --space-5: 20px; --space-6: 24px; --space-8: 32px; --space-10: 40px;
  --space-12: 48px; --space-16: 64px;

  /* 圆角 */
  --radius-xs: 6px;    /* .kbd、标签内角 */
  --radius-sm: 10px;   /* 小按钮、菜单项 */
  --radius-md: 12px;   /* 按钮、输入框、提示条 */
  /* --radius: 16px;      卡片（现有） */
  --radius-lg: 22px;   /* 对话框、门槛卡、舞台浮层 */
  --radius-pill: 999px;

  /* 动效 */
  --dur-1: 120ms;      /* 悬停、按下 */
  --dur-2: 200ms;      /* 菜单、toast */
  --dur-3: 320ms;      /* 对话框、抽屉 */
  --ease-out: cubic-bezier(.2, .8, .2, 1);
  --ease-pop: cubic-bezier(.2, 1.4, .4, 1);

  /* 层级 z-index */
  --z-stage-ui: 5;     /* 舞台内浮层（麦克风授权卡、HUD） */
  --z-sticky: 20;      /* 首页搜索条 */
  --z-topbar: 50;      /* 顶栏 */
  --z-menu: 60;        /* 下拉菜单、弹出层 */
  --z-fs-exit: 70;     /* 退出全屏按钮（现在是 60） */
  --z-present: 80;     /* 助手投屏层（现在是 50，和顶栏冲突） */
  --z-confetti: 90;
  --z-dialog: 120;     /* 非原生对话框（反馈窗）；原生 <dialog> 在顶层，不受 z-index 影响 */
  --z-toast: 130;
}
```

阴影：`--shadow-sm`（静止卡片）、`--shadow`（现有，悬停和浮层）、`--shadow-lg`（菜单、对话框、toast）。

断点（CSS 媒体查询里不能用变量，下面是约定值）：

| 名称 | 条件 | 变化 |
|---|---|---|
| 手机 | `max-width: 520px` | 首页卡片一列；对话框底部按钮占满宽 |
| 窄屏 | `max-width: 820px`（现有主断点） | 顶栏收起为图标 + "⋯ 更多"；工具页舞台在上、设置栏在下；助手侧栏变抽屉 |
| 平板 / 小笔记本 | `821px – 1279px` | 工作台改为单栏；助手侧栏 260px |
| 桌面 | `≥ 1280px` | 默认布局 |
| 大屏 | `min-width: 1600px` | `--panel-w: 360px`；工具菜单两栏 |
| 触屏 | `any-pointer: coarse` | 小号控件（`.btn-sm`、`.chip`、编辑行里的 `.icon-btn`）放大到 44px |
| 减少动态 | `prefers-reduced-motion: reduce` | 见 6.7 |

### 4.4 触控尺寸总规则

| 控件 | 最小尺寸 | 说明 |
|---|---|---|
| `.btn`、`.icon-btn`、`.seg button`、`.input`、`select.input`、菜单项、`.cat-chip`、`.fav-btn`、`.swatch`、`.check` 整行、顶栏所有控件 | 44px 高（图标按钮 44×44） | 基线，不依赖媒体查询 |
| 舞台次要操作 `.btn-lg` | 56px | 例如"重置""+1 分钟" |
| 舞台主操作 `.btn-xl` | 64px（实际 68px，和现在一样） | 例如"开始""转动" |
| 例外：设置栏里的密集编辑行（`.cp-brow`、`.sc-prow`、`.sc-srow`、`.cb-erow`、`.cp-item.edit` 里的输入框和删除按钮）、`.btn-sm`、`.chip` | 36px；`any-pointer: coarse` 时 44px | 这些主要在讲台电脑上用鼠标编辑；触屏设备自动放大 |

### 4.5 组件规格

以下 CSS 是**目标样式**，工程师按此写入 `main.css`（替换同名旧规则，或在末尾新增）。没有写到的属性保持现状。

#### 4.5.1 顶栏 `.topbar`

```css
.topbar {
  height: var(--topbar-h);
  display: flex; align-items: center; gap: var(--space-2);
  padding: 0 var(--space-4);
  background: var(--surface); color: var(--ink);
  border-bottom: 1px solid var(--line);
  position: sticky; top: 0; z-index: var(--z-topbar);
}
.topbar .brand { min-height: 44px; padding: 0 var(--space-2) 0 var(--space-1); border-radius: var(--radius-sm); }
.topbar .brand:focus-visible { outline: 3px solid var(--focus); outline-offset: 2px; }
.topbar-sep { width: 1px; height: 28px; background: var(--line); margin: 0 var(--space-1); flex: none; }
.topbar-actions { display: flex; align-items: center; gap: var(--space-2); }
.topbar .icon-btn { width: 44px; height: 44px; }
.topbar .fb-open { min-height: 44px; }
.topbar-more { display: none; }              /* "⋯ 更多"，只在窄屏出现 */
.fs-btn .fs-label { margin-left: 4px; }

@media (max-width: 820px) {
  .topbar { padding: 0 var(--space-2); gap: var(--space-1); }
  .brand-name { display: none; }
  .tool-menu summary .tool-menu-name { display: none; }   /* 替代现在 520px 断点的规则 */
  .topbar .fb-open, .topbar .lang-seg, .topbar .theme-btn, .topbar .topbar-sep { display: none; }
  .topbar-more { display: block; }
  .fs-btn .fs-label, .acct-credits { display: none; }
}
```

在 P2（不是 P1）删除被替代的旧规则：`main.css:98`（`@media (max-width: 520px) { .tool-menu summary [data-i18n] { display: none; } }`）和 `main.css:259`（`.topbar .btn-sm span + span { display: none; }`）。

DOM 顺序（由 `core.js` 生成，见 7.3 P2）：

```html
<header class="topbar" id="topbar">
  <a class="brand" href="{root}/index.html">…</a>
  <details class="tool-menu">…</details>              <!-- 首页不生成 -->
  <div class="spacer"></div>
  <!-- feedback.js 把 .fb-open 插在 .lang-seg 前面（保持现有逻辑，不改 feedback.js） -->
  <div class="seg lang-seg" role="group" aria-label="…">…</div>
  <button class="icon-btn theme-btn">◐</button>
  <details class="topbar-more">…</details>
  <div class="acct" data-state="unknown">…</div>
  <span class="topbar-sep"></span>                     <!-- 只在舞台工具页 -->
  <div class="topbar-actions">☰ ⛶</div>               <!-- 只在舞台工具页 -->
</header>
```

#### 4.5.2 菜单和弹出层 `.menu`（工具菜单、账号菜单、更多菜单共用）

继续用 `<details><summary>` 实现开关（不需要 JS 就能键盘开关），面板用 `.menu`：

```css
.topbar details { position: relative; }        /* 菜单面板相对 <details> 定位 */
.topbar details > summary { list-style: none; }
.topbar details > summary::-webkit-details-marker { display: none; }
.menu {
  position: absolute; top: calc(100% + 6px);
  min-width: 260px; max-height: calc(100dvh - var(--topbar-h) - 16px); overflow: auto;
  background: var(--surface); color: var(--ink);
  border: 1px solid var(--line); border-radius: var(--radius-md);
  box-shadow: var(--shadow-lg); padding: var(--space-2); z-index: var(--z-menu);
}
.menu-left { left: 0; }  .menu-right { right: 0; }
.menu-item {
  display: flex; align-items: center; gap: var(--space-3); width: 100%;
  min-height: 44px; padding: 0 var(--space-3); border: 0; border-radius: var(--radius-sm);
  background: none; color: var(--ink); font: inherit; font-size: var(--text-md); font-weight: 500;
  text-align: left; text-decoration: none; cursor: pointer;
}
.menu-item:hover, .menu-item:focus-visible { background: var(--surface-2); outline: none; }
.menu-item[aria-current='page'] { background: var(--brand-soft); font-weight: 700; }
.menu-item .tag, .menu-item .badge-pro { margin-left: auto; }
.menu-group-title { padding: var(--space-3) var(--space-3) var(--space-1); font-size: var(--text-sm); font-weight: 700; color: var(--muted); }
.menu-sep { height: 1px; margin: var(--space-2) 0; background: var(--line); }
.menu-head { display: flex; align-items: center; gap: var(--space-3); padding: var(--space-3); }
.menu-head small { display: block; color: var(--muted); font-size: var(--text-sm); }
.menu-recent { display: flex; flex-wrap: wrap; gap: var(--space-2); padding: 0 var(--space-3) var(--space-2); }
.menu-cols { display: grid; grid-template-columns: 1fr 1fr; gap: 0 var(--space-2); }
.tool-menu .menu { width: 560px; }
@media (max-width: 899px) {
  .menu-cols { grid-template-columns: 1fr; }
  .tool-menu .menu { width: min(360px, calc(100vw - 16px)); }
}
```

现有 `.tool-menu-list` 和 `.tile-sm` 保留类名（`.tool-menu-list` 加上 `.menu`），行内图标仍用 `.tile-sm`（30×30）。

#### 4.5.3 账号区 `.acct`

```css
.acct { display: flex; align-items: center; }
.acct[data-state='unknown'], .acct[data-state='none'] { display: none; }
.acct-btn {
  display: inline-flex; align-items: center; gap: var(--space-2);
  min-height: 44px; padding: 4px 12px 4px 4px; border-radius: var(--radius-pill);
  border: 1px solid var(--line); background: var(--surface); color: var(--ink);
  font: inherit; font-size: var(--text-sm); font-weight: 600; cursor: pointer; list-style: none;
}
.acct-btn::-webkit-details-marker { display: none; }
.acct-btn.is-compact { padding: 4px; }             /* 舞台工具页：只有头像 */
.avatar {
  position: relative; flex: none; width: 34px; height: 34px; border-radius: 50%;
  display: grid; place-items: center;
  background: var(--brand); color: var(--brand-ink); font-weight: 800; font-size: 15px;
}
.avatar .pro-dot {
  position: absolute; right: -3px; bottom: -3px; width: 14px; height: 14px; border-radius: 50%;
  background: var(--pro); border: 2px solid var(--surface);
}
.acct-credits { color: var(--muted); font-variant-numeric: tabular-nums; }
.acct-credits b { color: var(--ink); }
.acct-pop { width: 320px; padding: var(--space-4); }   /* 舞台工具页未登录时的说明小窗，用 .menu.menu-right */
.acct-pop p { margin: 0 0 var(--space-3); color: var(--muted); font-size: var(--text-sm); }
```

头像字母：邮箱第一个字母转大写；非字母时用"👤"。

#### 4.5.4 按钮 `.btn`

```css
.btn {
  font: inherit; font-size: var(--text-md); font-weight: 600;   /* 行高继承 body 的 1.55，不要改：.btn-xl 因此保持 68px 高 */
  min-height: 44px; padding: 9px 16px; border-radius: var(--radius-md);
  border: 1px solid var(--line-strong); background: var(--surface); color: var(--ink);
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  text-align: center; text-decoration: none;          /* 修复 a.btn 的下划线 */
  cursor: pointer;
  transition: transform var(--dur-1) ease, background var(--dur-1) ease, border-color var(--dur-1) ease;
}
.btn:hover { background: color-mix(in srgb, var(--ink) 5%, var(--surface)); border-color: var(--ink); }
.btn:active { transform: translateY(1px); }
.btn:disabled, .btn[aria-disabled='true'] { opacity: .55; cursor: not-allowed; transform: none; }
.btn:focus-visible { outline: 3px solid var(--focus); outline-offset: 2px; }

.btn-primary { background: var(--brand); color: var(--brand-ink); border-color: transparent; }
.btn-primary:hover { background: color-mix(in srgb, var(--brand) 88%, #000); border-color: transparent; }
.btn-ghost { background: transparent; border-color: transparent; }
.btn-ghost:hover { background: var(--surface-2); border-color: transparent; }
.btn-danger { background: var(--bad-ink); color: var(--danger-ink); border-color: transparent; }
.btn-danger:hover { background: color-mix(in srgb, var(--bad-ink) 88%, #000); border-color: transparent; }
.btn-ghost-danger { color: var(--bad-ink); }        /* 现有类，改用 -ink */
.btn-block { width: 100%; }

.btn-sm { min-height: 36px; padding: 6px 12px; font-size: var(--text-sm); border-radius: var(--radius-sm); }
.btn-lg { min-height: 56px; padding: 14px 26px; font-size: var(--text-lg); border-radius: 14px; }
.btn-xl { min-height: 64px; padding: 16px 34px; font-size: 22px; border-radius: 16px; min-width: 170px; }
@media (any-pointer: coarse) { .btn-sm { min-height: 44px; } }

.icon-btn {
  font: inherit; font-size: 18px; width: 44px; height: 44px; flex: none;
  display: inline-grid; place-items: center; border-radius: var(--radius-md);
  border: 1px solid var(--line); background: var(--surface); color: var(--ink); cursor: pointer;
}
.icon-btn:hover { background: var(--surface-2); }
.icon-btn:focus-visible { outline: 3px solid var(--focus); outline-offset: 2px; }
```

按钮使用规则：每个区域最多一个 `.btn-primary`；危险操作的最终确认用 `.btn-danger`，入口用 `.btn-ghost-danger`；只有图标的按钮必须有 `aria-label`（i18n）。

#### 4.5.5 输入框和表单字段

```css
.input {
  font: inherit; font-size: var(--text-md); width: 100%; min-height: 44px;
  padding: 10px 12px; border-radius: var(--radius-md);
  border: 1px solid var(--line-strong); background: var(--bg); color: var(--ink);
}
.input:hover { border-color: var(--ink); }
.input:focus-visible { outline: 3px solid var(--focus); outline-offset: 1px; border-color: var(--brand); }
.input[aria-invalid='true'] { border-color: var(--bad-ink); }
textarea.input { min-height: 88px; resize: vertical; line-height: 1.5; }
select.input { padding-right: 32px; }
.field { margin-bottom: var(--space-4); }
.field-label { display: flex; justify-content: space-between; gap: var(--space-2); font-weight: 600; font-size: var(--text-sm); margin: var(--space-4) 0 6px; }
.hint { color: var(--muted); font-size: var(--text-sm); margin-top: 6px; }       /* 13px → 14px */
.field-error { color: var(--bad-ink); font-size: var(--text-sm); font-weight: 600; margin-top: 6px; min-height: 1.2em; }
.check { display: flex; align-items: center; gap: 10px; min-height: 44px; font-size: 15px; margin: 2px 0; cursor: pointer; }
.check input { width: 22px; height: 22px; flex: none; accent-color: var(--brand); }
.chip { min-height: 36px; padding: 6px 12px; font-size: var(--text-sm); }          /* 其他属性不变 */
input[type='range'] { width: 100%; min-height: 32px; accent-color: var(--brand); }  /* 加大可点区域，滑轨本身不变 */
@media (any-pointer: coarse) {
  .chip { min-height: 44px; }
  input[type='range'] { min-height: 44px; }
}
```

字段规则：每个输入框都有可见的 `<label for>`（不能只靠 placeholder）；错误信息放在字段下方 `.field-error`，同时给输入框加 `aria-invalid="true"` 和 `aria-describedby`；表单级错误放在提交按钮上方的 `.notice.is-error`。

#### 4.5.6 卡片

- 首页工具卡 `.card`：保留现有样式，补 `.card:focus-visible { outline: 3px solid var(--focus); outline-offset: 2px; }`。
- **通用容器 `.box`（新增）**——服务器页面里原来的 `.card` 全部改用它，避免和首页 `.card` 冲突：

```css
.box { background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius); padding: var(--space-5); box-shadow: var(--shadow-sm); }
.box + .box { margin-top: var(--space-4); }
.box-head { display: flex; align-items: center; gap: var(--space-3); margin-bottom: var(--space-3); flex-wrap: wrap; }
.box-title { flex: 1; margin: 0; font-size: var(--text-lg); font-weight: 700; }
.box-sub { margin: 0; color: var(--muted); font-size: var(--text-sm); }
.box-danger { border-color: color-mix(in srgb, var(--bad) 40%, var(--line)); }
```

#### 4.5.7 设置栏 `.panel`（工具页）

保留结构和宽度，只改：

```css
.panel h3 { font-size: var(--text-sm); margin: 24px 0 6px; }    /* 13px → 14px，其他属性不变 */
.panel .keys { font-size: var(--text-sm); }                      /* 13px → 14px */
.kbd { font-family: var(--font-mono); font-size: var(--text-meta); min-width: 24px; text-align: center; padding: 2px 6px; border-radius: var(--radius-xs); }
.time-inputs .btn { flex: none; white-space: nowrap; }           /* 修复"设定"折行 */
.swatch { width: 44px; height: 44px; }                            /* 背景色块 40px → 44px */
@media (min-width: 1600px) { :root { --panel-w: 360px; } }
```

密集编辑行（4.4 的例外）：输入框和删除按钮在桌面是 36px，触屏 44px；网格列宽要给删除按钮留位置：

```css
.cp-brow .input, .sc-prow .input, .sc-srow .input, .cb-erow .input, .cp-item.edit .input,
.cp-mrow .input, .vl-edit .input, .cb-jobedit .input, .sc-table td select.input,
.cb-duty-table textarea.input { min-height: 36px; }
.cp-brow .icon-btn, .sc-prow .icon-btn, .sc-srow .icon-btn, .cb-erow .icon-btn, .cb-del .icon-btn, .cp-item.edit .icon-btn { width: 36px; height: 36px; }
@media (any-pointer: coarse) {
  .cp-brow .input, .sc-prow .input, .sc-srow .input, .cb-erow .input, .cp-item.edit .input,
  .cp-mrow .input, .vl-edit .input, .cb-jobedit .input, .sc-table td select.input { min-height: 44px; }
  .cp-brow .icon-btn, .sc-prow .icon-btn, .sc-srow .icon-btn, .cb-erow .icon-btn, .cb-del .icon-btn, .cp-item.edit .icon-btn { width: 44px; height: 44px; }
  .cp-brow { grid-template-columns: 46px 1fr 58px 44px; }
  #groupsEditor .cp-brow { grid-template-columns: 46px 1fr 44px; }
  .sc-prow { grid-template-columns: minmax(0, 1fr) 86px 86px 44px; }
  .sc-srow { grid-template-columns: 46px 1fr 40px 44px; }
  .cb-erow { grid-template-columns: minmax(0, 1fr) 140px 44px; }
}
```

（`.cp-brow` 现在是 `46px 1fr 58px 38px`，`.sc-prow` 是 `… 34px`，`.sc-srow` 是 `46px 1fr 40px 38px`，`.cb-erow` 是 `… 34px`：桌面保持，触屏加宽。）

#### 4.5.8 分段控件 `.seg` 和标签页

```css
.seg { display: inline-flex; background: var(--surface-2); border-radius: var(--radius-md); padding: 3px; gap: 2px; }
.seg button { min-height: 44px; padding: 6px 12px; font-size: 15px; font-weight: 600; border-radius: 9px; }   /* 其他属性不变 */
.seg button.on, .seg button[aria-selected='true'] { background: var(--surface); color: var(--ink); box-shadow: 0 1px 3px rgba(0,0,0,.12); }
.seg button:focus-visible { outline: 3px solid var(--focus); outline-offset: 1px; }
```

- 用作"切换显示内容"的标签页（账号页"登录 / 注册"）时：容器 `role="tablist"`，按钮 `role="tab"` + `aria-selected` + `aria-controls`，面板 `role="tabpanel"`；左右方向键在标签之间移动。
- 用作"选一个设置值"时（工具设置栏）：保持现在的 `aria-pressed`（`ui.js:13` 已经这样做）。

#### 4.5.9 对话框 `dialog.dialog`

统一使用原生 `<dialog>` + `showModal()`（助手已在用；Chrome 37+、Safari 15.4+ 支持）。

```css
dialog.dialog {
  width: min(520px, calc(100vw - 32px)); max-height: calc(100dvh - 32px);
  padding: 0; border: 1px solid var(--line); border-radius: var(--radius-lg);
  background: var(--surface); color: var(--ink); box-shadow: var(--shadow-lg);
}
dialog.dialog.wide { width: min(880px, calc(100vw - 32px)); }
dialog.dialog::backdrop { background: var(--overlay); }        /* 不用 backdrop-filter：低配一体机上会卡 */
dialog.dialog[open] { animation: popin var(--dur-2) var(--ease-out); }
.dialog-head { display: flex; align-items: center; gap: var(--space-3); padding: var(--space-5) var(--space-5) var(--space-2); }
.dialog-title { flex: 1; margin: 0; font-size: var(--text-xl); font-weight: 700; }
.dialog-body { padding: 0 var(--space-5); overflow: auto; }
.dialog-foot { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: var(--space-2); padding: var(--space-4) var(--space-5) var(--space-5); }
@media (max-width: 520px) { .dialog-foot .btn { flex: 1; } }
```

结构：`.dialog-head`（标题 + 右上角 `.icon-btn` ✕，`aria-label` = `common.close`）→ `.dialog-body` → `.dialog-foot`（次按钮在左，主按钮在右）。打开时焦点放到第一个输入框（没有输入框时放到主按钮；危险对话框放到"取消"）；关闭后焦点回到触发按钮。

可选阶段 P6 提供 `CK.dialog`，替换原生 `alert/confirm/prompt`：

```js
CK.dialog.alert({ title, text, ok })                         // → Promise<void>
CK.dialog.confirm({ title, text, ok, cancel, danger })       // → Promise<boolean>
CK.dialog.prompt({ title, label, value, ok, cancel, maxLength }) // → Promise<string|null>
```

#### 4.5.10 提示条 `.notice`、toast、空状态、加载

```css
.notice {
  display: flex; gap: var(--space-3); align-items: flex-start;
  padding: var(--space-3) var(--space-4); border-radius: var(--radius-md);
  background: var(--brand-soft); color: var(--ink); font-size: var(--text-sm);
  border: 1px solid color-mix(in srgb, var(--brand) 30%, var(--line)); border-left: 4px solid var(--brand);
}
.notice-icon { flex: none; font-size: 18px; line-height: 1.3; }
.notice-title { display: block; font-weight: 700; font-size: var(--text-md); }
.notice-actions { display: flex; flex-wrap: wrap; gap: var(--space-2); margin-top: var(--space-2); }
.notice.is-ok    { background: var(--good-soft); border-color: color-mix(in srgb, var(--good) 35%, var(--line)); border-left-color: var(--good); }
.notice.is-warn  { background: var(--warn-soft); border-color: color-mix(in srgb, var(--warn) 40%, var(--line)); border-left-color: var(--warn); }
.notice.is-error { background: var(--bad-soft);  border-color: color-mix(in srgb, var(--bad) 35%, var(--line));  border-left-color: var(--bad); }

.toast {
  position: fixed; left: 50%; bottom: 24px; z-index: var(--z-toast);
  max-width: min(560px, calc(100vw - 32px)); padding: 12px 20px; border-radius: var(--radius-md);
  background: var(--ink); color: var(--bg); font-size: var(--text-md); font-weight: 600;
  box-shadow: var(--shadow-lg); pointer-events: none;
  opacity: 0; transform: translate(-50%, 16px);
  transition: opacity var(--dur-2) ease, transform var(--dur-2) var(--ease-out);
}
.toast.show { opacity: 1; transform: translate(-50%, 0); }
.toast.is-error { background: var(--bad-ink); color: var(--danger-ink); }

.empty-state { text-align: center; padding: var(--space-10) var(--space-4); color: var(--muted); }
.empty-state-icon { font-size: 44px; line-height: 1; }
.empty-state-title { margin: var(--space-3) 0 var(--space-1); font-size: var(--text-lg); font-weight: 700; color: var(--ink); }
.empty-state p { max-width: 36em; margin: 0 auto var(--space-4); }

.spinner {
  display: inline-block; width: 18px; height: 18px; vertical-align: -3px; border-radius: 50%;
  border: 2.5px solid color-mix(in srgb, currentColor 25%, transparent); border-top-color: currentColor;
  animation: ck-spin .8s linear infinite;
}
@keyframes ck-spin { to { transform: rotate(360deg); } }   /* 不能叫 spin：main.css:454 的 spin 带 translateX(-50%)，给水箱波浪用 */
.hidden { display: none !important; }                       /* 新增工具类，服务器页面在用 */
```

`CK.toast(msg, opts)` 扩展（向后兼容，旧调用不变）：`opts.kind = 'error'` 时加 `.is-error`、`role="alert"`、默认显示 5000ms；其他默认 2600ms。toast 元素插入到当前打开的 `dialog[open]` 里（如果有），否则插到 `body`——原生模态对话框在浏览器"顶层"，插在 body 里的 toast 会被挡住。

#### 4.5.11 门槛卡 `.gate`（登录 / Pro / 离线）

```css
.gate {
  max-width: 560px; margin: clamp(24px, 8vh, 80px) auto; padding: var(--space-8) var(--space-6);
  text-align: center; background: var(--surface); border: 1px solid var(--line);
  border-radius: var(--radius-lg); box-shadow: var(--shadow);
}
.gate-icon { font-size: 48px; line-height: 1; }
.gate-title { margin: var(--space-3) 0 var(--space-2); font-size: var(--text-2xl); font-weight: 800; }
.gate-lead { margin: 0 0 var(--space-4); color: var(--muted); font-size: var(--text-md); }
.gate-list { list-style: none; max-width: 420px; margin: 0 auto var(--space-5); padding: 0; display: grid; gap: var(--space-2); text-align: left; }
.gate-list li { display: flex; gap: var(--space-2); }
.gate-list li::before { content: '✓'; color: var(--good-ink); font-weight: 800; }
.gate-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: var(--space-2); }
.gate-foot { margin-top: var(--space-4); color: var(--muted); font-size: var(--text-sm); }
.gate.is-inline { margin: 0; padding: var(--space-5); box-shadow: none; }   /* 嵌在工作台生成区域 */
```

结构：

```html
<section class="gate" aria-labelledby="gateTitle">
  <div class="gate-icon" aria-hidden="true">💬</div>
  <h1 class="gate-title" id="gateTitle" data-i18n="gate.asst.title"></h1>
  <p class="gate-lead" data-i18n="gate.asst.lead"></p>
  <ul class="gate-list">
    <li data-i18n="gate.asst.b1"></li><li data-i18n="gate.asst.b2"></li><li data-i18n="gate.asst.b3"></li>
  </ul>
  <div class="gate-actions">
    <a class="btn btn-primary btn-lg" href="/account?next=%2Fassistant" data-i18n="gate.login"></a>
    <a class="btn btn-lg" href="/account?next=%2Fassistant#register" data-i18n="gate.register"></a>
  </div>
  <p class="gate-foot"><span data-i18n="gate.asst.cost"></span> · <a href="/" data-i18n="gate.backHome"></a></p>
</section>
```

Pro 变体：标题上方加 `<span class="badge-pro">PRO</span>`，主按钮改为"了解 Pro"（`/account#plan`）。账号页要支持 `#register`：打开页面时如果 hash 是 `#register` 就切到注册（新增几行 JS）。

#### 4.5.12 Pro 徽章、升级提示、点数标签、卡片标签

```css
.badge-pro {
  display: inline-flex; align-items: center; height: 20px; padding: 0 7px;
  border-radius: var(--radius-pill); background: var(--pro); color: #fff;
  font-size: var(--text-xs); font-weight: 800; letter-spacing: .04em; line-height: 1;
}
.upsell {
  display: flex; gap: var(--space-3); align-items: flex-start;
  padding: var(--space-3) var(--space-4); border-radius: var(--radius-md); font-size: var(--text-sm);
  border: 1px dashed color-mix(in srgb, var(--pro) 50%, var(--line));
  background: color-mix(in srgb, var(--pro) 6%, var(--surface));
}
.upsell a { color: var(--pro-ink); font-weight: 700; }
.credits {
  display: inline-flex; align-items: center; gap: 6px; min-height: 32px; padding: 0 12px;
  border-radius: var(--radius-pill); background: var(--surface-2);
  font-size: var(--text-sm); font-weight: 600; white-space: nowrap;
}
.credits b { font-variant-numeric: tabular-nums; }
.credits.is-low { background: var(--warn-soft); }

.tag { font-size: var(--text-xs); font-weight: 800; letter-spacing: .02em; padding: 2px 8px; border-radius: var(--radius-pill); line-height: 1.4; }
.tag-free  { color: var(--muted); background: var(--surface-2); }
.tag-pop   { color: var(--brand); background: var(--brand-soft); }
.tag-new   { color: #fff; background: var(--tag-new); }
.tag-pro   { color: #fff; background: var(--pro); }
.tag-login { color: #fff; background: var(--tag-login); }
.tag-online { color: var(--muted); background: transparent; border: 1px solid var(--line-strong); }   /* 新增：离线时的"在线" */
```

#### 4.5.13 全屏退出按钮 `.fs-exit`

```css
.fs-exit {
  position: fixed; right: 16px; top: 16px; z-index: var(--z-fs-exit);
  display: none; align-items: center; gap: 6px; min-height: 44px; padding: 0 16px;
  border-radius: var(--radius-pill); border: 1px solid var(--line-strong);
  background: color-mix(in srgb, var(--surface) 92%, transparent); color: var(--ink);
  font: inherit; font-size: var(--text-sm); font-weight: 600; cursor: pointer;
  opacity: .9; transition: opacity var(--dur-3) ease;
}
body.is-fs .fs-exit { display: inline-flex; }
body.is-fs.fs-idle .fs-exit { opacity: .35; }       /* 闲置 3 秒后变淡，但永远不为 0 */
body.is-fs .fs-exit:hover, body.is-fs .fs-exit:focus-visible { opacity: 1; }
```

#### 4.5.14 助手投屏层 `.present`（问答游戏、单词卡）

```css
.present { position: fixed; inset: 0; z-index: var(--z-present); display: flex; flex-direction: column; padding: 3vh 4vw; background: var(--stage); color: var(--ink); }
.present-bar { display: flex; align-items: center; gap: var(--space-3); font-size: var(--stage-text-s); }
.present-q { margin: 4vh 0 3vh; font-size: var(--stage-text-l); font-weight: 800; line-height: 1.25; }
.present-opts { display: grid; grid-template-columns: 1fr 1fr; gap: 2vh 2vw; }
.present-opt { display: flex; gap: 14px; align-items: center; padding: 2.2vh 2vw; border: 3px solid var(--line-strong); border-radius: 18px; background: var(--surface); font-size: var(--stage-text-m); }
.present-opt .l { font-weight: 800; color: var(--brand); }
.present-opt.right { border-color: var(--good); background: var(--good-soft); }
.present-opt.dim { opacity: .45; }
.present-exp { margin-top: 3vh; color: var(--muted); font-size: var(--stage-text-m); }
.present-nav { margin-top: auto; padding-top: 2vh; display: flex; justify-content: center; gap: var(--space-3); }
.present-card { flex: 1; margin: 3vh 0; padding: 4vh 4vw; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; border: 3px solid var(--line-strong); border-radius: 28px; background: var(--surface); cursor: pointer; user-select: none; }
.present-card .front { font-size: var(--stage-text-xl); font-weight: 800; line-height: 1.15; }
.present-card .back { margin-top: 2vh; font-size: var(--stage-text-l); font-weight: 700; }
.present-card .ex { margin-top: 2vh; color: var(--muted); font-size: var(--stage-text-m); font-style: italic; }
.present-card .tap { margin-top: 3vh; color: var(--muted); font-size: var(--stage-text-s); }
@media (max-width: 820px) { .present-opts { grid-template-columns: 1fr; } }
```

投屏层底部导航按钮用 `.btn btn-lg`（主按钮 `.btn btn-primary btn-lg`）。

### 4.6 新增 i18n 键（共用部分，必须中英都加）

命名空间：`nav.*`（外壳）、`gate.*`（门槛和点数不足）、`common.*`（补充）、`acct.*`（账号页）、`wb.*`（工作台）、`asst.*`（助手）、`sg.*`（学期花园，已有 1 个键）。下面列出**外壳和门槛**的全部新键；页面内容键的拆分规则见 4.7。

| 键 | 中文 | English |
|---|---|---|
| `nav.home` | 首页 | Home |
| `nav.allTools` | 全部工具 | All tools |
| `nav.homeAll` | 首页 · 全部工具 | Home · all tools |
| `nav.recent` | 最近使用 | Recent |
| `nav.toolsMenu` | 工具菜单 | Tools menu |
| `nav.more` | 更多 | More |
| `nav.language` | 语言 | Language |
| `nav.theme` | 主题 | Theme |
| `nav.themeLight` | 浅色 | Light |
| `nav.themeDark` | 深色 | Dark |
| `nav.shortcuts` | 快捷键 | Keyboard shortcuts |
| `nav.privacy` | 隐私说明 | Privacy |
| `nav.terms` | 服务条款 | Terms |
| `nav.login` | 登录 | Log in |
| `nav.register` | 注册 | Sign up |
| `nav.account` | 我的账号 | My account |
| `nav.credits` | 点数与记录 | Credits & history |
| `nav.invite` | 邀请好友得点数 | Invite friends, earn credits |
| `nav.learnPro` | 了解 Pro | About Pro |
| `nav.logout` | 退出登录 | Log out |
| `nav.planFree` | 免费版 | Free plan |
| `nav.planPro` | Pro 会员 · 到期 {date} | Pro · until {date} |
| `nav.creditsShort` | 点数 {n} | Credits {n} |
| `nav.accountMenu` | 账号菜单 | Account menu |
| `nav.optional.title` | 账号（可选） | Account (optional) |
| `nav.optional.text` | 这个工具不需要登录，数据只保存在这台电脑上。登录后可以使用课堂助手、生图工作台和 Pro 功能。 | This tool works without an account, and its data stays on this computer. Log in to use the Classroom Assistant, the Image Workbench and Pro features. |
| `nav.tag.login` | 需登录 | Log in |
| `nav.tag.online` | 在线 | Online |
| `nav.current` | 当前 | Current |
| `nav.offline.title` | 需要联网使用 | Needs the website |
| `nav.offline.text` | 课堂助手和生图工作台需要通过 ClassKit 网站使用，并且要登录。现在打开的是离线版，所以打不开。 | The Classroom Assistant and the Image Workbench only work on the ClassKit website, with an account. This offline copy can't open them. |
| `nav.logoutFailed` | 网络错误，没有退出成功，请稍后再试。 | Network error — you are still logged in. Please try again. |
| `nav.skip` | 跳到主要内容 | Skip to main content |
| `home.aiNote` | 需要登录，按实际用量消耗点数。上面的免费工具都不需要登录。 | Needs an account and uses credits by actual usage. All the tools above are free and need no account. |
| `common.ok` | 知道了 | OK |
| `common.cancel` | 取消 | Cancel |
| `common.confirm` | 确定 | OK |
| `common.save` | 保存 | Save |
| `common.delete` | 删除 | Delete |
| `common.retry` | 重试 | Try again |
| `common.loading` | 加载中… | Loading… |
| `common.copy` | 复制 | Copy |
| `common.copied` | 已复制 | Copied |
| `common.networkError` | 网络错误，请检查网络后再试。 | Network error. Check the connection and try again. |
| `common.pseudoFs` | 已进入投屏模式。这个浏览器不支持真正的全屏，按 Esc 或右上角按钮退出。 | Presentation mode is on. This browser can't go truly fullscreen — press Esc or the button at the top right to exit. |
| `gate.login` | 登录 | Log in |
| `gate.register` | 注册新账号 | Create an account |
| `gate.backHome` | 返回首页 | Back to home |
| `gate.learnPro` | 了解 Pro | About Pro |
| `gate.asst.title` | 课堂助手 | Classroom Assistant |
| `gate.asst.lead` | 登录后，用 AI 帮你备课、出题、写评语。 | Log in to plan lessons, make practice and write comments with AI. |
| `gate.asst.b1` | 教案、练习纸、课堂问答游戏，可以打印或直接投屏 | Lesson plans, worksheets and quiz games — print them or show them on the big screen |
| `gate.asst.b2` | 批量评语、家长邮件、单词卡 | Report comments, parent emails, flashcards |
| `gate.asst.b3` | 作业和通知一键放到班务大屏 | Post homework and notices to the Class Board in one click |
| `gate.asst.cost` | 按实际用量扣点数 | Charged in credits by actual usage |
| `gate.wb.title` | 登录后才能生成图片 | Log in to make images |
| `gate.wb.lead` | 每生成一张图消耗点数，生成失败会自动退回。 | Each image costs credits. Failed images are refunded automatically. |
| `gate.sg.title` | 学期花园是 Pro 功能 | Semester Garden is a Pro feature |
| `gate.sg.lead` | 每完成一次安静时间种一株植物，一学期长成一片森林。 | One plant for each quiet day — by the end of the semester it's a forest. |
| `gate.sg.guest` | 请先登录，再开通 Pro 会员。 | Log in first, then upgrade to Pro. |
| `gate.sg.free` | 你的账号还是免费版，开通 Pro 会员后即可使用。 | Your account is on the free plan. Upgrade to Pro to use it. |
| `gate.sg.offline` | 学期花园需要通过网站打开，才能检查 Pro 会员。 | Open Semester Garden on the website so it can check your Pro membership. |
| `gate.sg.error` | 暂时无法检查会员，请稍后刷新页面。 | Couldn't check your membership. Please refresh in a moment. |
| `gate.credits.title` | 点数不足 | Not enough credits |
| `gate.credits.asst` | 现在余额 {balance} 点。课堂助手按实际用量扣点数。目前可以通过邀请好友获得点数，在线充值还没有开通。 | You have {balance} credits. The assistant charges by actual usage. For now you can earn credits by inviting friends; online top-up isn't available yet. |
| `gate.credits.wb` | 现在余额 {balance} 点，生成一张图需要 {price} 点。目前可以通过邀请好友获得点数，在线充值还没有开通。 | You have {balance} credits; one image needs {price}. For now you can earn credits by inviting friends; online top-up isn't available yet. |
| `gate.credits.invite` | 邀请好友得点数 | Invite friends for credits |
| `gate.credits.refresh` | 刷新余额 | Refresh balance |
| `gate.pro.asstModel` | Pro 模型需要 Pro 会员。 | The Pro model needs a Pro membership. |
| `gate.pro.wbModel` | Pro 高级模型只对 Pro 会员开放，可以先用基础模型。 | The Pro model is for Pro members. You can use the basic model. |
| `gate.pro.cloud` | 对话只保存在这台电脑的浏览器里。Pro 会员可以保存到云端。 | Chats are saved only in this browser. Pro members can save them to the cloud. |
| `gate.expired` | 登录已过期，请重新登录。 | Your session has expired. Please log in again. |

改动的现有键：`group.create` → 中文"AI 助手"，英文"AI tools"；`home.loginCredits` 不变。

### 4.7 页面文字的 i18n 拆分规则

服务器页面现在的文字大多已经是"中文 · English"或"中文 (English)"并排，按下面的规则机械拆分即可：

1. 每一处界面文字变成一个键：账号页 `acct.*`、工作台 `wb.*`、助手 `asst.*`、学期花园 `sg.*`。键名用英文短语描述用途，例如 `acct.login.submit`、`wb.mode.text`、`asst.composer.placeholder`。
2. 中文值取中文部分，英文值取英文部分；去掉连接用的" · "和括号。
3. 原来**只有中文**的句子（例如 `account.html:197`"验证码已发送到你的邮箱……"），由工程师补英文，并在提交说明里列出所有新翻译，请用户审阅。
4. 静态文字用 `data-i18n` / `data-i18n-attr`；JS 里动态生成的文字用 `CK.t(key, vars)`，并在 `document` 的 `ck:lang` 事件里重新渲染当前视图。
5. **不翻译**：服务器返回的错误文字（`x.j.error`，原样显示在错误位置下面）；用户自己写的内容；发给 AI 的请求文字（`CKApps.compose()` 的结果、`FOLLOWUPS` 里第二列的提示词）。
6. 服务器返回的模型名（`TIER_LABEL`，中文）不显示，改用 `asst.tier.basic`（标准 / Standard）和 `asst.tier.pro`（Pro / Pro）。
7. 金额、点数用服务器给的字符串原样显示，不做四舍五入。
8. 日期：`new Date(x).toLocaleDateString(CK.lang === 'zh' ? 'zh-CN' : 'en-US')`。

## 5. 页面级方案

### 5.1 首页 `index.html`

桌面：

```
┌──────────────────────────────────────────────────────────────────────────────────┐
│ ●●● ClassKit                                       💬 反馈 │ EN│中文 │ ◐ │ [ 登录 ] │
├──────────────────────────────────────────────────────────────────────────────────┤
│   打开就能用的                                    ┌──────────────────────────┐      │
│   课堂小工具                                      │  音浪小球演示动画（不变）   │      │
│   让全班看见音量有多大，计时、点名、分组……            │                          │      │
│   [ 打开音浪小球 ]  [ 查看全部工具 ]                 └──────────────────────────┘      │
│   ✓ 免费  ✓ 可离线使用  ✓ 无需注册  ✓ 声音不会离开你的电脑                              │
├─ 吸顶条 ──────────────────────────────────────────────────────────────────────────┤
│ [🔍 搜索工具…   / ] (全部)(★ 我常用的)(音量与声音)(时间)(学生与分组)(课堂小游戏)(AI 助手) │
├──────────────────────────────────────────────────────────────────────────────────┤
│ 最近使用  [⏱ 计时器] [🎡 随机点名] [⭐ 班级积分]                                      │
│ 音量与声音                                                                         │
│ ┌ 🔵 音浪小球 [常用][免费] ☆┐ ┌ 🤫 安静挑战 ☆┐ ┌ 🌳 安静花园 ☆┐ ┌ 🔈 音量等级图 ☆┐       │
│ ……                                                                                │
│ AI 助手                                                                            │
│ 需要登录，按实际用量消耗点数。上面的免费工具都不需要登录。                                │
│ ┌ 💬 课堂助手 [需登录 · 消耗点数] ☆┐ ┌ 🎨 生图工作台 [需登录 · 消耗点数] ☆┐                │
│ 课堂小贴士 ……                                                                       │
│ 页脚：…… 隐私 · 条款                                                                │
└──────────────────────────────────────────────────────────────────────────────────┘
```

手机（≤ 640px）：隐藏 `.hero-art`（演示动画），英雄区上边距 24px，工具列表提前约 330px 出现；分类标签保持横向滚动（现有）。

改动：

1. 顶栏换成统一外壳（首页不显示工具菜单，因为页面本身就是全部工具）。
2. 分组"创作"显示为"AI 助手"（只改 `group.create` 的文字）；该分组标题下加一行说明，新键 `home.aiNote`：中文"需要登录，按实际用量消耗点数。上面的免费工具都不需要登录。"，英文"Needs an account and uses credits by actual usage. All the tools above are free and need no account."（`home.js` 的 `render()` 在 `g === 'create'` 时，在网格前插入 `<p class="hint">`）。
3. 标签换成 4.5.12 的新配色和 12px 字；收藏星 `.fav-btn` 改为 44×44（位置 `top: 6px; right: 6px`）。
4. 离线（`CK.account.state === 'none'`）时，有 `path` 的卡片（课堂助手、生图工作台）标签换成"在线"（`.tag-online`），点击时 `preventDefault()` 并弹出 F7 对话框。用 `#toolResults` 上的事件委托实现，不改卡片结构。
5. `a.btn` 下划线问题由 P1 的全局修复解决。
6. 首页 `.cat-chip` 改为 `min-height: 44px`。

### 5.2 工具页模板（`tools/*.html`，学期花园除外）

桌面：

```
┌───────────────────────────────────────────────────────────────────────────────────────────┐
│ ●●● ClassKit │ ⏱ 计时器 ▾ │                      │💬 反馈│ EN│中文 │ ◐ │ 👤 ┃ ☰ │ ⛶ 全屏 │
├──────────────────────────────────────────────────────────────────┬────────────────────────┤
│ STAGE  .stage                                                     │ PANEL  .panel 330px    │
│                                                                   │ 显示                    │
│                    现在做什么？（点击输入）                           │ 样式 [圆环|扇形|进度条|水箱]│ ← 44px
│                         ╭──────────╮                              │ 背景 ■ ■ ■ ■ ■（44px）   │
│                         │   5:00   │   ← --stage-num               │ 模式 [倒计时|正计时]      │
│                         ╰──────────╯                              │ 常用时长 1 2 3 5 10 …    │
│                                                                   │ 自定义 [ 5 ]分[ 0 ]秒[设定]│ ← 不再折行
│            [   开始   ]  [  重置  ]  [ +1 分钟 ]                    │ ☑ 屏幕闪烁提醒（整行 44px）│
│              64px+        56px        56px                        │ 快捷键  Space R F H      │
└──────────────────────────────────────────────────────────────────┴────────────────────────┘
```

全屏或伪全屏（顶栏和设置栏隐藏）：

```
┌──────────────────────────────────────────────────────────────────────── ( ⤢ 退出全屏 ) ┐
│                                                                  ↑ 44px，始终可见，     │
│                        舞台占满整个屏幕                              闲置 3 秒后变淡到 .35 │
│                              5:00                                                    │
│                    [ 开始 ]  [ 重置 ]  [ +1 分钟 ]                                      │
└──────────────────────────────────────────────────────────────────────────────────────┘
```

手机：

```
┌ ●●● │ ⏱ ▾ │          │ ⋯ │ 👤 │ ☰ │ ⛶ ┐
├─────────────────────────────────────┤
│ STAGE（min-height 62vh，现有）         │
├─────────────────────────────────────┤
│ PANEL（在舞台下方，现有）               │
└─────────────────────────────────────┘
```

改动（除第 6 条外，全部通过 `main.css` 和 `core.js` 完成，**不改** `tools/*.html` 和 `assets/js/tools/*.js`）：

1. 顶栏：统一外壳，分组工具菜单，紧凑账号区，"⋯ 更多"菜单。
2. 控件尺寸按 4.4；设置栏小标题和快捷键说明 14px；"设定"不折行。
3. 退出全屏按钮始终可见；全屏 API 不可用时进入伪全屏（6.4）。
4. 舞台主题补齐 `*-ink` 和 `--line-strong`；日落 `--muted` 加深。
5. 安静花园主按钮 `.qg-btns .btn-primary` 底色 `#16a34a` → `#15803d`（白字 5.02:1）。
6. 班级积分"云同步"区块：`class-points.js` 的 `renderSync()` 在 `login/free` 状态外层加 `.upsell`（只加一层容器和类名，文字和链接不变）。这是必做阶段里工具 JS 的**唯一**改动，放在 P3。

### 5.3 课堂助手 `/assistant`

文件拆分（P4）：

| 新文件 | 内容 | 来源 |
|---|---|---|
| `server/assistant.html` | 只剩 HTML 骨架（约 120 行）+ 引用 | 原文件第 168-275 行 |
| `assets/css/assistant.css` | 助手专用样式，全部写在 `.asst` 之下 | 原第 8-167 行，按 4.5 改用令牌 |
| `assets/js/pages/assistant.js` | 页面逻辑（立即执行函数，不用 ES 模块） | 原第 282-1167 行 |

`assistant.html` 的 `<head>` 和脚本顺序：

```html
<link rel="icon" href="/assets/img/favicon.svg">
<link rel="stylesheet" href="/assets/css/main.css">
<link rel="stylesheet" href="/assets/css/assistant.css">
…
<body data-page="assistant" data-root="" data-title="tool.assistant.name">
<header class="topbar" id="topbar"></header>
…
<script src="/assets/js/config.js"></script>
<script src="/assets/js/i18n.js"></script>
<script src="/assets/js/core.js"></script>
<script src="/assets/js/analytics.js"></script>
<script src="/assets/js/feedback.js"></script>
<script src="/assets/js/assistant-apps.js"></script>
<script src="/assets/js/pages/assistant.js"></script>
```

（`data-root=""`：`core.js` 的 `root()` 会退回 `'.'`，在 `/assistant` 这一层生成的 `./index.html`、`./tools/x.html` 都能正确解析。删除原第 278-280 行手写的 `ck.recent` 脚本，由 `core.js` 的 `rememberTool('assistant')` 代替。）

未登录（门槛卡，在统一外壳里）：

```
┌ ●●● ClassKit │ 💬 课堂助手 ▾ │                    │💬 反馈│ EN│中文 │ ◐ │ [ 登录 ] ┐
│                                                                                │
│                    ┌──────────────────────────────────────┐                     │
│                    │                 💬                    │                     │
│                    │              课堂助手                  │                     │
│                    │   登录后，用 AI 帮你备课、出题、写评语。     │                     │
│                    │  ✓ 教案、练习纸、课堂问答游戏……              │                     │
│                    │  ✓ 批量评语、家长邮件、单词卡               │                     │
│                    │  ✓ 作业和通知一键放到班务大屏               │                     │
│                    │     [  登录  ]   [ 注册新账号 ]          │                     │
│                    │   按实际用量扣点数 · 返回首页               │                     │
│                    └──────────────────────────────────────┘                     │
```

已登录（桌面 ≥ 821px）：

```
┌ ●●● ClassKit │ 💬 课堂助手 ▾ │               │💬 反馈│ EN│中文 │ ◐ │ (W) 点数 1.20 ▾ ┐
├──────────────────┬───────────────────────────────────────────────────────────────┤
│ [＋ 新对话]         │ 模型 [标准 ▾]  了解 Pro        💻 只保存在这台电脑    点数 1.20   │ ← .asst-head 56px
│ [🧰 教学应用]       ├───────────────────────────────────────────────────────────────┤
│ [⚙ 我的班级]       │                                                               │
│ ──────────────── │           你好！我是课堂助手 👋                                   │
│ 💻 教案 · 分数   ✎ 🗑 │           选一个应用，填几项就能生成；也可以直接在下面输入。          │
│ 💻 练习纸 · 水循环    │           [🔍 搜索应用……                     ]                  │
│ ……               │           (全部)(备课)(出题练习)(批改评价)……                       │
│                  │           常用  ┌📘 教案┐ ┌📝 练习纸┐ ┌🎮 问答游戏┐ ┌✍ 作文批改┐       │
│                  │                                                               │
│ ──────────────── ├───────────────────────────────────────────────────────────────┤
│ 💻 对话只保存在这台   │ ⚠ 点数不足  现在余额 0 点…… [邀请好友得点数] [刷新余额]  ← 只在余额 0 时 │
│ 电脑的浏览器里。      │ ┌─────────────────────────────────────────────┐ [ 发送 ]      │
│ Pro 会员可以保存到   │ │ 问我任何教学问题……                              │ [■ 停止]      │
│ 云端 · 了解 Pro     │ └─────────────────────────────────────────────┘                │
│                  │ 按实际用量扣点数；请不要输入学生的姓名、照片等个人信息。              │
└──────────────────┴───────────────────────────────────────────────────────────────┘
  .asst-side 280px（821–1279px 时 260px）
```

手机（≤ 820px）：

```
┌ ●●● │ 💬 ▾ │                │ ⋯ │ (W) ┐
├ [☰] 模型[标准▾]        点数 1.20 ┤   ← .asst-head 单行，超出时横向滚动
│ 对话内容……                        │
├──────────────────────────────────┤
│ [输入框………………………………] [发送]      │
└──────────────────────────────────┘
侧栏 = 左侧抽屉：宽 min(320px, 85vw)，下面有半透明遮罩 .asst-scrim；
Esc / 点遮罩 / 选中一个对话后关闭；打开时焦点放到"新对话"按钮。
```

类名对照（只改冲突的；其余类名保留，但 CSS 全部写在 `.asst` 下）：

| 原类名 | 新类名 | 原因 |
|---|---|---|
| `.app`（`#app`） | `.asst`（ID 不变） | 根容器；`.app` 太通用 |
| `.side` / `.side-top` / `.side-foot` | `.asst-side` / `.asst-side-top` / `.asst-side-foot` | — |
| `.brand`（侧栏标题） | 删除 | 顶栏已有商标；页面名在工具菜单上 |
| `.main` | `.asst-main` | — |
| `.topbar`（模型栏） | `.asst-head` | 和全站顶栏冲突 |
| `.menu-btn` | `.icon-btn.asst-menu-btn` | — |
| `.pill`（`#balance`） | `.credits`（ID 不变） | 4.5.12 |
| `.conv-list` / `.conv` | `.asst-convs` / `.asst-conv` | — |
| `.empty` | `.asst-empty` | — |
| `.gate`（`#gate`） | 共用 `.gate`（ID 不变，内容按 4.5.11） | — |
| `.stage`（`#stage`、`#flash`） | `.present`（ID 不变） | 和工具舞台 `.stage` 冲突 |
| `.stage .bar/.q/.opts/.opt/.exp/.nav` | `.present-bar/-q/-opts/-opt/-exp/-nav` | 4.5.14 |
| `.fcard`（`#fcCard`） | `.present-card`（ID 不变） | 4.5.14 |
| `.btn`（默认蓝色） | `.btn.btn-primary` | 新对话、发送、生成、保存、投屏开始 |
| `.btn.ghost` | `.btn` | 次按钮 |
| `.btn.small` / `.btn.ghost.small` | `.btn.btn-sm` | — |
| 裸 `dialog` | `dialog.dialog` | 4.5.9 |
| `.dlg-head` | `.dialog-head` | — |
| `.form-err` | `.field-error` | — |
| `.starters` / `.starter` | 删除 | CSS 里有，但 JS 从未使用 |

保留不变的 ID（`assistant.js` 依赖）：`gate app side newChat appsBtn profileBtn convList storageNote menuBtn tier balance themeBtn msgs thread input composeHint count stopBtn sendBtn profileDlg profileForm pGrade pSubject pSize pLang pNotes profileWhere profileSave appsDlg appsClose appsLib formDlg appForm formTitle formClose formDesc formFields formErr formNote formCancel formGo flash fcTitle fcCount fcShuffle fcClose fcCard fcPrev fcFlip fcNext stage stTitle stCount stClose stQ stOpts stExp stPrev stReveal stNext`。其中 `themeBtn` 删除（主题由顶栏负责），相关 JS（原第 298-302 行）一起删除。

行为改动：

1. **主题**：删除页面自己的主题逻辑。`core.js` 启动时做一次迁移：如果 `ck.theme` 没有值、而 `localStorage['ck.assistant.theme']` 有 `"light"` 或 `"dark"`，就把它写进 `ck.theme`。不迁移 `wb-theme`（工作台每次打开都会自动写入，不代表老师的选择）。
2. **模型选择**：保留 `<select id="tier">`，加 `class="input"`（修复深色下看不见的问题）。选项文字改用 `asst.tier.basic` / `asst.tier.pro`，不可用时追加 `asst.tier.unavailable`（暂未开放 / Not available yet）或 `asst.tier.needPro`（需要 Pro 会员 / Needs Pro）。Pro 不允许时，下拉框右边显示文字链接"了解 Pro"→ `/account#plan`。
3. **点数**：`#balance` 显示为 `.credits`；余额为 0 且 `!info.admin` 时：
   - 输入框上方显示 F3 的 `.notice.is-warn`（`gate.credits.*`），`#sendBtn` 禁用并 `aria-describedby` 指向提示条；
   - "刷新余额"重新请求 `/api/assistant/info`，更新余额后自动去掉提示；
   - 窗口重新获得焦点（`visibilitychange` → visible）时也刷新一次。
   - 服务器流式返回的错误里包含点数不足时（现有测试断言文字含"点数不足"，`dev/assistant-test.mjs:536`），在错误文字下方显示同一个提示条的按钮行。
4. **顶栏同步**：收到 `done` 事件且有 `ev.balance` 时，除了更新 `#balance`，再调用 `CK.account.update({ credits: ev.balance })`，让顶栏的点数同步。
5. **存储说明**（`#storageNote`）：免费会员显示 `gate.pro.cloud` + "了解 Pro"链接；Pro 显示 `asst.storage.cloud`（☁️ 对话保存在云端，换电脑也能看到 / ☁️ Chats are saved to your account and follow you to any computer）。
6. **侧栏底部链接**（原第 190 行"首页 / 我的账号 / 生图"）删除——顶栏已经提供。
7. **文字**：P4 只把外壳层的文字（门槛卡、侧栏按钮、模型栏、输入区、提示条、空状态标题、对话列表空状态、"我的班级"对话框）接入 i18n；产出物、应用库英文、跟进按钮、投屏层的文字在可选阶段 P5 处理。P4 完成后，这些未迁移的文字保持现在的双语写法，不能出现半中半英的新文字。
8. **原生对话框**：P4 保持现有 `alert/confirm/prompt`；P6 统一替换。
9. **高度**：`.asst { height: calc(100vh - var(--topbar-h)); height: calc(100dvh - var(--topbar-h)); }`，消息区 `.asst-thread-wrap` 自己滚动；页面本身不出现第二个滚动条。

### 5.4 我的账号 `/account`

未登录（桌面 ≥ 960px 两栏；更窄时说明栏移到表单下方）：

```
┌ ●●● ClassKit │ 🧰 全部工具 ▾ │                       │💬 反馈│ EN│中文 │ ◐ │ [ 登录 ] ┐
│ ┌ .notice ───────────────────────────────────────────────────────────────────┐ │
│ │ ℹ 登录或注册后，会自动回到「课堂助手」。          ← 返回「课堂助手」               │ │ ← 只在有 next 时
│ └────────────────────────────────────────────────────────────────────────────┘ │
│  我的账号                                                                        │
│  登录后可以使用课堂助手、生图工作台和 Pro 功能。免费课堂工具不需要账号。                    │
│ ┌ 为什么要注册？ ──────────────────┐   ┌ .box 440px ──────────────────────────┐    │
│ │ 💬 课堂助手：备课、出题、写评语       │   │ [  登录  |  注册  ]   ← .seg tablist  │    │
│ │ 🎨 生图工作台：给课程做插图          │   │ 邮箱                                  │    │
│ │ ✨ Pro：云端保存、更好的模型、        │   │ [                    ]               │    │
│ │    学期花园、积分云同步             │   │ 密码                     忘记密码？     │    │
│ │ 免费工具（计时器、点名、音量……）      │   │ [                    ]               │    │
│ │ 一直不需要账号。                    │   │ [         登录         ]  ← primary   │    │
│ └────────────────────────────────┘   │ .field-error / .notice                │    │
│                                      └──────────────────────────────────────┘    │
│ 隐私说明 · 服务条款                                                                 │
```

- "忘记密码"不再是第三个标签，而是密码框标题右侧的链接；点开后表单换成"找回密码"，顶部有"← 返回登录"。三个 `<form>` 的 ID（`loginForm`、`regForm`、`resetForm`）和全部输入框 ID 不变。
- 标签页按 4.5.8 的 tablist 规范；`location.hash === '#register'` 时默认打开注册。
- 注册表单：字段顺序不变；"获取验证码"按钮用 `.btn`（不是主按钮），倒计时文字走 i18n（`acct.code.wait` = `{n} 秒后可重发` / `Resend in {n}s`）。
- 邀请链接进入时（`?ref=`），顶部 `.notice.is-ok` 显示现有邀请说明。
- 有 `next` 时，`#nextHint` 是一个 `.notice`：未登录显示 `acct.next.before`（登录或注册后，会自动回到「{page}」。/ After you log in or sign up, you'll go back to "{page}".）+ 链接 `acct.next.back`（← 返回「{page}」/ ← Back to "{page}"）；已登录显示主按钮 `acct.next.after`（继续去「{page}」→ / Continue to "{page}" →）。
- 未登录副标题 `acct.guest.lead`：中文"登录后可以使用课堂助手、生图工作台和 Pro 功能。免费课堂工具不需要账号。"，英文"Log in to use the Classroom Assistant, the Image Workbench and Pro features. The free classroom tools don't need an account."

已登录（单栏 760px，顶部有区块导航）：

```
┌ topbar …                                                         (W) 点数 1.20 ▾ ┐
│ 我的账号                                                                          │
│ (概览)(Pro 会员)(点数)(邀请好友)(账号与安全)   ← 锚点链接，吸顶，横向滚动                    │
│ ┌ 概览 .box ─────────────────────────────────────────────────────────────────┐   │
│ │ [继续去「课堂助手」→]   ← 只在有 next 时，primary                                │   │
│ │ 免费版                          点数余额                                      │   │
│ │ wang@school.org                1.20   ← --text-3xl                         │   │
│ │ 手机：未填写                     [ 💬 课堂助手 ] [ 🎨 生图工作台 ] [ 🌱 学期花园 PRO ] │   │
│ └────────────────────────────────────────────────────────────────────────────┘   │
│ ┌ Pro 会员  #plan ────────────────────────────────────────────────────────────┐   │
│ │ 状态：未开通 / 有效期至 2026-11-30                                             │   │
│ │ Pro 包含：✓ 云端保存助手对话和"我的班级" ✓ Pro 对话模型 ✓ Pro 生图模型              │   │
│ │           ✓ 学期花园 ✓ 班级积分云同步                                          │   │
│ │ 怎么开通：【文案待用户确定】                                                     │   │
│ └────────────────────────────────────────────────────────────────────────────┘   │
│ ┌ 点数  #credits ────────────────────────────────────────────────────────────┐   │
│ │ 说明（现有文案）                                                               │   │
│ │ 时间 │ 类型 │ 变动 │ 余额      ← 表格直接显示，不再折叠在 <details> 里；空时 .empty-state │   │
│ └────────────────────────────────────────────────────────────────────────────┘   │
│ ┌ 邀请好友  #invite ──────────────────────────────────────────────────────────┐   │
│ │ 规则（现有）  [ https://…/account?ref=XXXX      ] [ 复制 ]   已邀请 0 人……       │   │
│ └────────────────────────────────────────────────────────────────────────────┘   │
│ ┌ 账号与安全  #security  .box-danger ─────────────────────────────────────────┐   │
│ │ [ 退出登录 ]                                                                 │   │
│ │ ▸ 注销账号（<details>，展开后：说明、密码、确认勾选、[ 永久注销账号 ] .btn-danger）    │   │
│ └────────────────────────────────────────────────────────────────────────────┘   │
```

- 页面 ID 全部保留（`guest member nextHint refHint planBadge m-email m-phone m-pro m-credits creditBox ledger ledgerEmpty inviteBox inviteTitle inviteRules inviteLink copyInvite inviteStats proHint logout d-credits d-pass d-confirm deleteBtn deleteMsg memberMsg guestMsg`）。`#creditBox` 从 `<details>` 改成普通 `<section>`。
- 新增 ID：区块锚点 `plan`、`credits`、`invite`、`security`。
- 副标题按登录状态切换：未登录用 `acct.guest.lead`；已登录不显示副标题（修复 N3）。账号页是老师自己的页面，显示完整邮箱（顶栏菜单里才遮挡，见 6.6）。
- 状态消息 `.msg`（`guestMsg`、`memberMsg`、`deleteMsg`）：错误用 `.notice.is-error`，成功用 `.notice.is-ok`，空时隐藏；保留 `role="status"`，错误时改为 `role="alert"`。
- 登录 / 注册 / 退出 / 注销成功后调用 `CK.account.refresh()`，顶栏立即更新。
- CSS 放在 `assets/css/account.css`（`.acct-page` 下）；JS 留在页面里或移到 `assets/js/pages/account.js`（推荐移出，方便以后改）。

### 5.5 生图工作台 `/workbench`

桌面（≥ 1024px）两栏，"生成"按钮在首屏内：

```
┌ ●●● ClassKit │ 🎨 生图工作台 ▾ │                 │💬 反馈│ EN│中文 │ ◐ │ (W) 点数 1.20 ▾ ┐
│ 生图工作台                                                    ▸ 使用指南（<details>）│
│ 给课程和课堂活动做图片                                                                 │
│ ┌ 左栏 .box（1fr）────────────────────────────┐  ┌ 右栏 结果（440px，吸顶）──────────┐ │
│ │ 模型                                        │  │                                  │ │
│ │ ┌ 基础模型 ●      ┐ ┌ Pro 高级模型  PRO   ┐ │  │   🖼                              │ │
│ │ │ 每张 0.1 点      │ │ 每张 0.12 点       │ │  │   生成的图片会显示在这里           │ │
│ │ └────────────────┘ └──────────────────┘ │  │   写好提示词，点"生成图片"。          │ │
│ │ 方式  [ 文生图 | 图生图 ]                    │  │   通常需要几十秒。                  │ │
│ │ （图生图时：参考图上传 + 预览）                 │  │                                  │ │
│ │ 提示词                          0/1000      │  │  生成中：spinner + "正在生成……"     │ │
│ │ [                                       ]  │  │  完成：图片 + [ 下载图片 ]           │ │
│ │ 快速示例 (水循环)(活动海报)(提示牌)            │  │  失败：.notice.is-error + 现有文字   │ │
│ │ 画面比例 [16:9 ▾]（Pro 模型时禁用并说明）       │  └──────────────────────────────────┘ │
│ │ ┌ 生成区 ───────────────────────────────┐  │                                       │
│ │ │ 未登录：.gate.is-inline（登录 / 注册）     │  │                                       │
│ │ │ 点数不足：.notice.is-warn                │  │                                       │
│ │ │ [   生成图片（消耗 0.1 点）   ] primary   │  │                                       │
│ │ │ 点数余额 1.20                            │  │                                       │
│ │ └──────────────────────────────────────┘  │                                       │
│ └──────────────────────────────────────────┘                                       │
```

窄于 1024px：单栏，结果区放在生成按钮下面（和现在一样）。

改动：

1. 外壳顶栏替代第 55 行的文字链接；删除页面自己的主题按钮和 `wb-theme` 逻辑（第 63、164-168 行）。
2. 使用指南从常驻卡片改成标题右侧的 `<details>`：第一次访问默认展开，之后按 `wb-guide`（保留这个键）记住开关。
3. 四张步骤卡合并成左栏一个 `.box`，用 `.field-label` 分段；模型选择的两个大按钮改用新类 `.choice`（避免和 `.seg` 冲突）：

```css
.choice-row { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-2); }
.choice { text-align: left; min-height: 64px; padding: 10px 14px; border-radius: var(--radius-md); border: 1px solid var(--line-strong); background: var(--surface); color: var(--ink); font: inherit; cursor: pointer; }
.choice small { display: block; color: var(--muted); font-size: var(--text-sm); }
.choice[aria-pressed='true'] { border-color: var(--brand); background: var(--brand-soft); box-shadow: inset 0 0 0 1px var(--brand); }
@media (max-width: 520px) { .choice-row { grid-template-columns: 1fr; } }
```

   文生图 / 图生图用 `.seg seg-block`（两个选项，`aria-pressed`）。
4. 未登录：生成区显示 `.gate.is-inline`（`gate.wb.*`），表单其余部分仍可看、可填；"生成图片"按钮隐藏。
5. 免费会员选了 Pro 模型：生成按钮禁用，按钮上方 `.notice`（`gate.pro.wbModel` + "了解 Pro"）。
6. 余额小于当前模型单价：生成按钮禁用，显示 `gate.credits.wb`（F3）。
7. 结果区：空状态 `.empty-state`；生成中 `aria-busy="true"` + `.spinner`；成功显示图片和下载按钮；失败 `.notice.is-error`（服务器文字原样）。
8. 所有现有 ID（`guideToggle guide m-basic m-pro modelHint who x-text x-image uploadRow file preview prompt count aspect aspectLabel aspectNote go quota status result out dl`）保留；`themeToggle` 删除。
9. 删除第 142-144 行手写的 `ck.recent` 脚本（由 `core.js` 负责，`data-page="workbench"`）。
10. CSS 放 `assets/css/workbench.css`（`.wb` 下），JS 可留在页面或移到 `assets/js/pages/workbench.js`。

### 5.6 学期花园 `tools/semester-garden.html`

- 加 `<header class="topbar" id="topbar"></header>`，`<body data-page="semester-garden" data-root=".." data-title="tool.semester-garden.name">`，按工具页的顺序加载 `config.js → i18n.js → core.js → analytics.js → feedback.js → semester.js → 页面脚本`。没有 `.tool`，所以顶栏是"应用页"样式（无设置栏、全屏按钮）。
- 锁定状态（`#locked`）改为 `.gate`（Pro 变体）：图标 🌱、`badge-pro`、`gate.sg.title`，正文按情况用 `gate.sg.guest / free / offline / error`，按钮：未登录"登录"（`../account?next=%2Ftools%2Fsemester-garden.html`），免费会员"了解 Pro"（`../account#plan`），离线"返回首页"，出错"重试"（刷新页面）。
- 页面文字按 4.7 拆进 `sg.*`；`confirm()` 两处留到 P6。
- `.sg-card` 改用 `.box`；`.sg-badge` 改用 `.badge-pro`；页面自带的 `.hidden` 规则删除（P1 已加到 `main.css`）。
- 数据键 `classkit.semesterGarden.v1` 不变。

### 5.7 运营看板 `/admin`（可选 P8）

只给管理员用，不纳入统一外壳（不加载 `core.js` 的顶栏，避免出现账号区和工具菜单）。可选的统一工作：

- 引入 `/assets/css/main.css`，把看板的 `--text`、`--text-2`、`--surface`、`--bg`、`--line` 映射到 `main.css` 的令牌，字体改用 `var(--font)`；保留图表专用色 `--s1/--s2/--s3/--grid`（看板 CSP 允许同源样式，`node-server.mjs:105`）。
- 类名冲突：看板的 `.btn`、`.seg`、`.badge`、`.tip`、`.empty`、`.hint` 都要先加 `.dash` 前缀作用域再引入 `main.css`。
- 看板内容保持中文（只有用户自己看）。
- 管理员登录页是 `server/node-server.mjs` 里的内联 HTML，**不改**（属于服务器代码）。

### 5.8 隐私说明、服务条款

- 两个页面已经使用 `main.css` 和 `core.js` 顶栏，P2 完成后自动得到新外壳，**不需要改文件**。
- 用户目前在这两个文件上有未提交的修改：本轮任何阶段都**不要编辑** `privacy.html`、`terms.html`。如果之后要把正文改成按语言切换，等用户提交后再单独做。

## 6. 交互规范

### 6.1 键盘

| 范围 | 按键 | 动作 | 状态 |
|---|---|---|---|
| 舞台工具页 | `F` | 全屏；全屏 API 不可用时进入伪全屏 | 保留，扩展 |
| 舞台工具页 | `H` | 显示 / 隐藏设置栏 | 保留 |
| 各工具 | `Space` | 开始 / 暂停 / 转动 / 掷骰子 | 保留 |
| 各工具 | `R` | 重置 | 保留 |
| 班级积分 | `S` / `L` / `U` | 小卖部 / 排行榜 / 撤销 | 保留 |
| 首页 | `/` | 跳到搜索框；搜索框里 `Enter` 打开第一个结果，`Esc` 清空 | 保留 |
| 任何页面 | `Esc` | 依次关闭：打开的菜单 → 对话框 → 助手侧栏抽屉 → 伪全屏 | 新增统一处理 |
| 打开的菜单 | `↑` `↓` `Home` `End` | 在菜单项之间移动焦点 | 新增（P2） |
| 课堂助手 | `Enter` / `Shift+Enter` | 发送 / 换行（输入法组字时不发送，现有） | 保留 |
| 课堂助手 | `Esc`（回答生成中、焦点在输入框） | 停止生成（等同点"■ 停止"） | 新增（P4） |
| 助手投屏层 | `Space` / `←` `→` / `Esc` | 显示答案或翻面 / 上一题下一题 / 退出 | 保留 |

规则：

- 单键快捷键在以下情况一律不触发：焦点在输入框里（`CK.isTyping`，现有）；按着 Ctrl / Cmd / Alt（现有）；页面上有打开的 `dialog[open]`、`.fb-overlay`，或顶栏里有打开的 `details[open]` 菜单（**新增**，改 `core.js` 的 `CK.onKey`）。
- 新增的快捷键都要写进设置栏底部 `.keys` 和"快捷键"对话框。

### 6.2 焦点

- 统一焦点环：`outline: 3px solid var(--focus); outline-offset: 2px;`，只在 `:focus-visible` 时显示。禁止只写 `outline: none` 而不给替代样式（现有 `.task-label:focus` 用虚线下边框代替，保留）。
- Tab 顺序：顶栏从左到右 → 页面主体 → 设置栏。顶栏第一个元素前加"跳到主要内容"链接（`nav.skip`：跳到主要内容 / Skip to main content），平时隐藏，获得焦点时出现在左上角——可选，放 P7。
- 对话框：打开时焦点按 4.5.9；用 `showModal()`，背后的页面自动不可操作；关闭时手动把焦点还给打开它的按钮（不是所有浏览器都会自动还）。
- 菜单：`Esc` 关闭后焦点回到 `<summary>`；点击菜单里的链接后菜单自动关闭。
- 助手发送后焦点留在输入框（现有）；侧栏抽屉关闭后焦点回到 ☰ 按钮。

### 6.3 加载、错误、空状态

加载：

| 情况 | 表现 |
|---|---|
| 按钮触发的请求（登录、注册、发送验证码、保存） | 按钮 `disabled` + `aria-busy="true"` + 前面加 `.spinner`；文字不变（避免宽度跳动） |
| 页面首次加载数据（助手 `/api/assistant/info`、账号页 `/api/account/me`） | 主体区显示 `.empty-state` + `.spinner` + "加载中…"；超过 10 秒仍没结果，换成网络错误状态 + [重试] |
| 助手生成中 | 现有"思考中…"状态行，加 `role="status"`；结束时状态行读出"回答完成"（屏幕阅读器用，视觉上可隐藏） |
| 工作台生成中 | 结果区 `aria-busy="true"` + `.spinner` + 现有文字"正在生成，通常需要几十秒……" |
| 顶栏账号区 | 检测完成前 `data-state="unknown"`，不显示任何东西（不闪"登录"） |

错误：

| 类型 | 表现 | 例子 |
|---|---|---|
| 字段校验 | 字段下方 `.field-error` + 输入框 `aria-invalid="true"`；提交时焦点移到第一个出错的字段 | 没填邮箱、密码太短 |
| 服务器业务错误（返回 `{ error }`） | 提交按钮上方 `.notice.is-error`，显示服务器原文；不自动消失 | "验证码不对或已过期" |
| 401 会话过期（助手、工作台使用中） | `.notice.is-warn`："登录已过期，请重新登录。"（`gate.expired`：登录已过期，请重新登录。/ Your session has expired. Please log in again.）+ [登录] 按钮；调用 `CK.account.refresh()` | — |
| 点数不足 | F3 提示条 | — |
| 429 太频繁 | `.notice.is-warn` + 服务器原文 | "请等 1 分钟后再获取验证码" |
| 503 繁忙 | 账号接口保留现有"自动重试一次"逻辑和提示 | — |
| 网络错误 | `common.networkError` + [重试] | — |
| 浏览器存储写入失败 | `CK.toast(msg, { kind: 'error' })` | 助手"放到班务大屏"失败 |

空状态（统一用 `.empty-state`）：首页搜索无结果（现有文字）、"我常用的"为空（现有提示）、助手对话列表为空、点数记录为空、工作台结果区、班级积分没有学生（现有 `.cp-empty`，P8 再统一）。

成功：短暂确认用 toast（已复制、已保存）；账号操作结果用 `.notice.is-ok`（"密码已重置，请用新密码登录"）。

### 6.4 全屏与投屏模式

`CK.toggleFullscreen()`（`core.js:192-200`）改为：

1. 已经是真全屏（`document.fullscreenElement`）→ `exitFullscreen()`；已经是伪全屏（`body.is-pseudo-fs`）→ 去掉 `is-fs is-pseudo-fs`。
2. 否则如果有 `requestFullscreen` → 调用；Promise 被拒绝时进入伪全屏。
3. 没有 `requestFullscreen` → 直接进入伪全屏。

伪全屏：`body.classList.add('is-fs', 'is-pseudo-fs')`，触发一次 `resize`，第一次进入时显示 toast `common.pseudoFs`。现有 CSS（`body.is-fs .topbar, body.is-fs .panel { display: none }`、`.tool` 高度 100vh）直接生效。`fullscreenchange` 处理函数改成：`body.classList.toggle('is-fs', !!document.fullscreenElement || body.classList.contains('is-pseudo-fs'))`。

退出全屏按钮 `.fs-exit`：进入全屏后显示，3 秒没有 `pointermove / pointerdown / keydown` 时加 `body.fs-idle`（变淡到 .35），有任何操作就去掉并重新计时。`Esc` 退出伪全屏（真全屏由浏览器处理）。屏幕常亮 `CK.keepAwake` 不变。

助手投屏层（问答、单词卡）：保留现有"打开时尝试对投屏层元素请求全屏，失败也能用"的逻辑，只换样式。

### 6.5 响应式

| 页面 | ≤ 520px | ≤ 820px | 821–1279px | ≥ 1280px | ≥ 1600px |
|---|---|---|---|---|---|
| 顶栏 | 同左 | 收起：商标圆点、工具菜单图标、⋯、账号、页面操作 | 完整 | 完整 | 完整 |
| 首页 | 卡片一列；隐藏演示动画（≤ 640px） | 英雄区一列（现有） | 两栏英雄区 | 同左 | 同左 |
| 工具页 | 同左 | 舞台在上、设置栏在下（现有） | 舞台 + 330px 设置栏 | 同左 | 设置栏 360px |
| 助手 | 同左 | 侧栏变抽屉；模型栏单行 | 侧栏 260px | 侧栏 280px | 同左；消息区最大宽 860px（现有） |
| 账号页 | 表单占满宽 | 说明栏在表单下面 | 两栏（未登录）/ 760px 单栏（已登录） | 同左 | 同左 |
| 工作台 | 模型卡片一列 | 单栏 | 单栏 | 两栏（表单 + 440px 结果区） | 同左 |

（工作台两栏的断点实际取 1024px：`@media (min-width: 1024px)`。）

### 6.6 无障碍 (accessibility)

- **对比度**：全站正文 ≥ 4.5:1，大字（≥ 24px 或 ≥ 18.66px 粗体）≥ 3:1，输入框等控件边界 ≥ 3:1（`--line-strong`）。舞台上给学生看的文字建议 ≥ 7:1（投影会损失对比度）。第 4.1 节的数值都是实测。
- **语言**：`core.js` 已按 `CK.lang` 设置 `<html lang>`；服务器页面去掉写死的 `lang="zh-CN"`，交给 `core.js`。
- **图标按钮**：全部有 `aria-label`（i18n）；装饰性 emoji 包在 `aria-hidden="true"` 里。
- **状态播报**：toast `role="status"`（错误 `role="alert"`）；表单消息区同理；助手流式文字**不要**放进 `aria-live`（会反复朗读），只播报状态行。
- **对话框**：`aria-labelledby` 指向标题；危险对话框默认焦点在"取消"。
- **不只靠颜色**：标签都有文字；错误同时有文字和图标；加减分有 +/− 号（现有）。
- **投屏隐私**：顶栏账号菜单里的邮箱部分遮挡（第一个字符 + `***` + `@` 后面的域名），防止老师在投屏时打开菜单暴露完整邮箱；账号页本身显示完整邮箱。
- **缩放**：浏览器放大到 200% 时页面不出现横向滚动（顶栏会自动进入窄屏样式）。

### 6.7 减少动态效果

在 `main.css` 末尾加：

```css
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: .01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: .01ms !important;
    scroll-behavior: auto !important;
  }
}
```

- 已确认项目 JS 里没有依赖 `transitionend` / `animationend` 的逻辑，这条规则不会卡住流程。
- 画布动画（音浪小球、安静花园、转盘、首页演示）是工具本身的功能，由 JS 驱动，不受影响，也不要关闭；首页演示已经在减少动态时只画一帧（`home.js`，现有）。
- `CK.confetti()` 在减少动态时直接返回，不放彩带（`core.js`，P2 顺手加一行判断）。

### 6.8 文案规范

术语表（新文案必须遵守；旧文案在迁移时顺手统一）：

| 中文 | English | 说明 |
|---|---|---|
| 点数 | credits | 付费用的点数（课堂助手、生图） |
| 积分 | points | 班级积分工具里的学生积分，**不要和点数混用** |
| 会员 / 免费版 | member / Free plan | 注册后的默认状态 |
| Pro 会员 | Pro | 不翻译成"专业版" |
| 登录 / 注册 / 退出登录 | Log in / Sign up / Log out | 按钮上英文用动词短语 |
| 课堂助手 / 生图工作台 / 学期花园 | Classroom Assistant / Image Workbench / Semester Garden | 产品名，首字母大写 |
| 全屏 / 投屏模式 | Fullscreen / Presentation mode | 投屏模式 = 伪全屏 |
| 设置栏 | controls | 工具页右侧面板 |

- 中文用全角标点；中英文、数字之间加一个空格（和现有文案一致）。
- 按钮用动词开头（"生成图片""复制""下载 Word"）。
- 错误信息写清楚"发生了什么 + 现在可以怎么做"。
- 不写"立即""马上""限时"等催促词；不提还没上线的功能（在线充值、退款、试用）。

## 7. 实施计划

### 7.1 总览

| 阶段 | 内容 | 必做 / 可选 | 预计 | 依赖 | 改动文件 |
|---|---|---|---|---|---|
| **P1** | 令牌 + 基础组件（只改 CSS） | **必做** | 2 小时 | — | `assets/css/main.css` |
| **P2** | 统一外壳：顶栏、账号状态、分组工具菜单、伪全屏 | **必做** | 3 小时 | P1 | `assets/js/core.js`、`assets/js/home.js`、`assets/js/i18n.js`（+ `main.css` 微调） |
| **P3** | 账号页、生图工作台、学期花园接入外壳（含 i18n） | **必做** | 3 小时 | P2 | `server/account.html`、`server/workbench.html`、`tools/semester-garden.html`、新 `assets/css/{account,workbench}.css`、新 `assets/js/pages/{account,workbench}.js`、`i18n.js`、`assets/js/tools/class-points.js`（一处） |
| **P4** | 课堂助手接入外壳：拆分文件、类名冲突、主题语言、点数不足、外壳层 i18n | **必做** | 4 小时 | P2 | `server/assistant.html`、新 `assets/css/assistant.css`、新 `assets/js/pages/assistant.js`、`i18n.js` |
| P5 | 课堂助手完整 i18n（产出物、应用库、跟进按钮、投屏层） | 可选 | 3 小时 | P4 | `assets/js/pages/assistant.js`、`assets/js/assistant-apps.js`、`i18n.js` |
| P6 | 页内对话框 `CK.dialog`，替换 33 处原生 `alert/confirm/prompt` | 可选 | 3 小时 | P2 | `core.js`、`roster.js`、`tools/*.js`、`pages/assistant.js`、`semester-garden.html`、`i18n.js` |
| P7 | 打磨：跳转链接、工具里的 AI 入口、工作台草稿保存、共用账号请求 | 可选 | 2 小时 | P3、P4 | 见 7.8 |
| P8 | 舞台字号令牌迁移、空状态统一、运营看板接入令牌 | 可选 | 3 小时 | P1 | `main.css`、`server/dashboard.html` |

P1–P4 是一个工程师一次会话可以完成的范围（约 12 小时的工作量）。**每个阶段单独提交一次 git commit**，提交前跑完该阶段的验收；不要把多个阶段混在一个提交里。

开始前：

1. 确认工作区：用户在 `privacy.html`、`terms.html` 有未提交的修改，还有未跟踪的 `docs/SMART-DISPLAY-MIC-COMPATIBILITY.md`。**不要**改动、还原或提交这些文件；每次提交用 `git add <具体文件>`，不要 `git add -A`。
2. 跑一遍基线测试（7.9），记下结果。
3. 启动预览：`node --no-warnings dev/ui-test-server.mjs` → http://127.0.0.1:8792（同时提供静态页面和服务器页面，假 AI，不花钱；验证码打印在这个终端里）。**改了 `server/*.html` 后必须重启它**（页面在启动时读入内存）。离线检查：直接双击 `index.html`（`file://`）。
4. 代码风格：沿用现有写法——ES5（`var`、`function`），不用箭头函数、`let/const`、可选链、ES 模块；所有 `localStorage` 访问用 try/catch（`CK.store` 已经包好）。原因：教室一体机的内嵌浏览器版本可能很旧，`file://` 下不能用模块。

### 7.2 P1 令牌与基础组件【必做】

**文件**：只改 `assets/css/main.css`。

**做什么**：

1. 在 `:root` 和两处深色块里加 4.1.2、4.2、4.3 的全部新令牌（`--line-strong`、`--good-ink`、`--warn-ink`、`--bad-ink`、`--*-soft`、`--pro`、`--pro-ink`、`--danger-ink`、`--focus`、`--overlay`、`--tag-new`、`--tag-login`、`--shadow-sm`、`--shadow-lg`、`--text-*`、`--stage-*`、`--space-*`、`--radius-*`、`--dur-*`、`--ease-*`、`--z-*`、`--font-mono`）。
2. 舞台主题按 4.1.3 补覆盖；日落 `--muted` 改 `#4d3344`；`main.css:427` 的边框改 `--line-strong`；删除 `main.css:433`（`.stage.bg-chalk .ring-sub.alert, .stage.bg-night .ring-sub.alert { color: #ff8fa3; }`，由舞台的 `--bad-ink` 代替）。
3. 按 4.5 替换这些规则：`.btn` 全家（4.5.4）、`.icon-btn`、`.input` / `.field-label` / `.hint` / `.check` / `.chip` / `input[type=range]`（4.5.5）、`.seg`（4.5.8）、`.tag` 全家（4.5.12）、`.toast`（4.5.10）、`.fs-exit`（4.5.13）、`.panel h3` / `.keys` / `.kbd` / `.time-inputs .btn` / 密集编辑行（4.5.7）。另外：`.swatch { width: 44px; height: 44px; }`；`.cat-chip { min-height: 44px; }`；`.fav-btn { width: 44px; height: 44px; top: 6px; right: 6px; }`；`.card:focus-visible` 焦点环；`.qg-btns .btn-primary { background: #15803d; }`。
4. 新增组件样式：`.menu` 全家（4.5.2）、`.acct` 全家（4.5.3）、`.box`（4.5.6）、`dialog.dialog`（4.5.9）、`.notice` / `.empty-state` / `.spinner` / `@keyframes ck-spin` / `.hidden`（4.5.10）、`.gate`（4.5.11）、`.badge-pro` / `.upsell` / `.credits` / `.tag-online`（4.5.12）、`.present` 全家（4.5.14）、顶栏补充规则（4.5.1，P2 之前不会生效，没关系）、`.choice`（5.5）。
5. 文字颜色改用 `*-ink`（只改 `color:`，`border-color` / `background` 不动）：`.btn-ghost-danger`、`.mic-gate-err`、`.qc-status.good`、`.qc-status.bad`、`.ring-sub.alert`、`.fb-error`、`.fb-error.ok`、`.cp-pts`、`.cp-pts.neg`、`.cp-float.up`、`.cp-float.down`、`.cp-beh b`、`.cp-beh.neg b`、`.cp-item-cost`（→ `--warn-ink`）、`.cp-in-num.neg`、`.cp-buyer b`、`.cp-step b`、`.cp-ranks li b`、`.cp-hrow b.pos`、`.cp-hrow b.neg`、`.cp-sync-status.ok`、`.cp-sync-status.error`、`.sc-board.soon .sc-count`、`.sc-sample`（→ `--warn-ink`）、`.sc-warn`、`.cb-board.soon .sc-count`、`.cb-pts`、`.cb-today-tag`。
6. 首页：`@media (max-width: 640px) { .hero-art { display: none; } .hero { padding-top: 24px; } }`。
7. 文件末尾加 6.7 的减少动态规则。

**验收**（逐条在浏览器里检查）：

- [ ] `git diff --name-only` 只有 `assets/css/main.css`。
- [ ] 首页、12 个工具页在 1440×900 和 375×812、浅色和深色下都没有错位、溢出或被截断的控件；计时器"设定"在一行内。
- [ ] 首页两个英雄区按钮没有下划线（`getComputedStyle(document.querySelector('.hero-cta a.btn')).textDecorationLine === 'none'`）。
- [ ] 在每个工具页的控制台运行 7.9 的"尺寸检查"脚本，除 4.4 列出的例外，没有低于 44px 的可见控件。
- [ ] 计时器、班级积分（打开小卖部对话框）依次切换 5 种背景：输入框边框、按钮边框、红绿文字都看得清。
- [ ] 计时器控制台执行 `document.body.classList.add('is-fs')`：右上角"退出全屏"按钮可见（不透明度 0.9）。
- [ ] 系统开启"减少动态效果"后，品牌圆点不跳、卡片不上浮；音浪小球等画布照常工作。
- [ ] 控制台没有报错。

**风险**：

- 控件变高后设置栏变长（会多滚动一些），属于预期；但要确认班级积分、课程表、班务大屏的编辑行没有挤坏（4.5.7 的例外规则就是为它们准备的）。
- `.btn` 边框颜色变深是有意的（投影上看得见），不要改回 `--line`。
- 不要新建叫 `spin` 的动画（已被水箱波浪占用）。

### 7.3 P2 统一外壳【必做】

**文件**：`assets/js/core.js`（主要）、`assets/js/home.js`、`assets/js/i18n.js`；必要时微调 `assets/css/main.css`。**不改** `assets/js/feedback.js` 和任何 HTML。

**做什么**（`core.js`）：

1. **账号状态** `CK.account`（放在"Top bar"一节之前）：

```js
CK.account = {
  state: 'unknown',   // 'unknown' | 'none' | 'guest' | 'member'
  user: null,         // GET /api/account/me 的结果：{ email, phone, plan, proUntil, credits }
  ready: null,        // Promise，第一次检查完成后 resolve
  refresh: function () {},  // 重新请求；完成后重画账号区并派发 'ck:account'
  update: function (patch) {},  // 合并进 user（例如 { credits: '1.2' }），重画并派发事件
  logout: function () {}    // POST /api/account/logout；成功后 location.reload()；失败 toast nav.logoutFailed
};
```

   判断规则见 3.4：`file:` 或没有 `window.fetch` → `none`；`fetch('/api/account/me', { cache: 'no-store', credentials: 'same-origin' })` 200 → `member`，401 → `guest`，其他状态或网络失败 → `none`。每次状态变化派发 `document.dispatchEvent(new CustomEvent('ck:account'))`。整页只请求一次（`ready` 缓存）。

2. **重写 `buildTopbar()`**，DOM 结构按 4.5.1：
   - 页面类型按 3.2 判断：`stage = !!document.querySelector('.tool')`；`home = page === 'home'`；`appPage = CK.TOOLS 里有 page 且 !stage`。**不要再用"page 在 CK.TOOLS 里"来决定是否显示设置栏 / 全屏按钮**（`core.js:359` 的现有逻辑），改用 `stage`。
   - 工具菜单（首页不生成）：`<details class="tool-menu">`，`<summary>` 里放图标 + `<span class="tool-menu-name">` + `▾`：`data-page` 在 `CK.TOOLS` 里时（舞台工具、助手、工作台、学期花园）显示该工具的图标和名字；其他页面（账号、隐私、条款）显示 🧰 + `nav.allTools`。面板 `<div class="menu menu-left tool-menu-list">`：第一行"首页 · 全部工具"；然后"最近使用"（读 `ck.recent`，去掉当前页，最多 4 个，用 `.recent-link` 样式）；然后 `.menu-cols` 两栏分组（分组顺序 `noise, time, people, fun, create`，标题用 `group.*`）。每项 `.menu-item` = `.tile-sm` + 名称 + 行尾标签：`t.pro` → `.badge-pro`；`t.path` 且状态 `none` → `.tag.tag-online`（点击走 F7）；`t.login` → `.tag.tag-login`（`nav.tag.login`）。当前页 `aria-current="page"` + `nav.current`。
   - 右侧：`.lang-seg`（保持类名，`feedback.js` 靠它定位）→ `.icon-btn.theme-btn` → `<details class="topbar-more">`（⋯，面板 `.menu.menu-right`：语言分段用**另一个类名** `.seg.lang-seg-menu`，避免 `feedback.js` 找错位置；主题；反馈（点击时调用 `CK.feedback && CK.feedback.open()`）；舞台页加"快捷键"（打开对话框，内容复制设置栏的 `.keys`）；隐私说明、服务条款，链接 `root() + '/privacy.html'`、`root() + '/terms.html'`）→ `.acct` → （舞台页）`.topbar-sep` + `.topbar-actions`（现有的 ☰ 按钮 + 全屏按钮，全屏按钮加类 `fs-btn`，文字放进 `<span class="fs-label">`）。
   - 账号区按 3.4 的表格渲染：`renderAccount()` 在 `ck:account` 时重画。舞台页用紧凑样式（`.acct-btn.is-compact`，未登录时是 👤 图标 + 3.4 的说明小窗）；其他页面未登录时是 `<a class="btn btn-sm" href="{root}/account?next=…">登录</a>`，已登录是头像 + `.acct-credits` + 菜单。头像菜单内容见 3.4；邮箱按 6.6 遮挡。
   - 菜单行为：同一时间只开一个 `details`（打开一个时关闭其他）；点外面关闭（现有写法）；`Esc` 关闭并把焦点还给 `summary`；`↑↓ Home End` 在 `.menu-item` 之间移动焦点；点击菜单里的链接后关闭。
3. **`CK.onKey`**：在现有的 `.fb-overlay` 判断旁边，加上 `document.querySelector('dialog[open], .topbar details[open]')` 时直接返回。
4. **全屏**：按 6.4 改 `CK.toggleFullscreen()` 和 `fullscreenchange` 处理；`addFsExit()` 的按钮内容改为 `⤢ ` + `common.exitFullscreen`；加 3 秒闲置变淡逻辑；`Esc` 退出伪全屏。
5. **`CK.toast(msg, opts)`**：按 4.5.10 扩展；toast 插入 `document.querySelector('dialog[open]') || document.body`。
6. **`CK.confetti`**：`matchMedia('(prefers-reduced-motion: reduce)').matches` 时直接返回。
7. **主题迁移**（5.3 第 1 条）：在 `applyTheme(CK.store.get('theme', null))` 之前，若 `ck.theme` 为空且 `localStorage['ck.assistant.theme']` 解析为 `"light"`/`"dark"`，先写入 `ck.theme`。
8. **离线说明**：`CK.offlineNotice()` 打开一个 `dialog.dialog`（`nav.offline.title` / `nav.offline.text` / `common.ok`），按需创建、复用。和"快捷键"对话框共用一个内部函数 `infoDialog(titleKey, body)`（标题 + 内容 + 一个"知道了"按钮）；可选阶段 P6 在它的基础上扩展成完整的 `CK.dialog`。
9. 全局 `keydown`（`Esc`）：按 6.1 的顺序关闭打开的菜单 → 伪全屏。
10. **`main.css`**：删除 4.5.1 末尾提到的两条旧规则（`main.css:98` 和 `main.css:259`），它们已被新的顶栏规则代替。

**`home.js`**：`group === 'create'` 的分区标题下插入 `home.aiNote`；监听 `ck:account`，状态为 `none` 时把有 `path` 的卡片标签换成 `.tag-online`，并用 `#toolResults` 上的事件委托拦截这些卡片的点击 → `CK.offlineNotice()`。

**`i18n.js`**：加入 4.6 表格里的全部键（中英两块都要加，位置放在各自 `common.*` 附近）；改 `group.create` 的文字。

**验收**：

- [ ] `file://` 打开 `index.html` 和任一工具：没有账号区，没有控制台错误；工具菜单里 AI 两项显示"在线"，点击弹出说明，不跳转。
- [ ] 8792 预览、未登录：首页右上角是"登录"按钮；工具页是 👤，点开是说明小窗；"登录"链接在工具页带 `next=%2Ftools%2Ftimer.html`。
- [ ] 登录测试账号后（7.9 有注册方法）：首页显示头像 + 点数；菜单各项都能打开；"退出登录"后页面刷新回未登录。
- [ ] 工具菜单：分组两栏、当前页有 ✓、最近使用正确、学期花园有 PRO、AI 两项有"需登录"；键盘能打开、上下移动、`Esc` 关闭。
- [ ] 375×812：`document.documentElement.scrollWidth === innerWidth`（顶栏不溢出）；⋯ 菜单里有语言、主题、反馈、隐私、条款，语言切换后两处分段按钮状态一致。
- [ ] 打开任一菜单时按 `F`、`H`、空格，工具没有反应；关闭菜单后快捷键恢复。
- [ ] 全屏：真全屏时有退出按钮，3 秒后变淡，移动鼠标恢复；控制台执行 `document.documentElement.requestFullscreen = undefined` 再按 `F` → 进入伪全屏 + 提示；`Esc` 退出。
- [ ] 在工具页切换主题 / 语言，再打开 `privacy.html`、首页，保持一致。
- [ ] 每个工具页的核心功能抽查一遍（开始计时、转盘、分组、掷骰子、开麦克风 `?fakemic=1`、班级积分加分）。

**风险**：

- `core.js` 被所有页面加载：任何语法错误都会让全部工具失效。每改一步就刷新几个工具页看控制台。
- `feedback.js` 用 `bar.querySelector('.lang-seg')` 定位插入点：顶栏里的语言分段必须在 ⋯ 菜单之前，且菜单里的副本不能用 `.lang-seg` 类名。
- 在线时每个页面会多一个 `GET /api/account/me` 请求（同源、带会员 cookie）。这不新增任何数据收集（服务器不记录访问日志，学期花园和班级积分本来就在请求它）。
- 不要在 `file://` 下发请求（会在控制台报 CORS / 文件错误）。

### 7.4 P3 账号页、生图工作台、学期花园【必做】

**文件**：`server/account.html`、`server/workbench.html`、`tools/semester-garden.html`；新建 `assets/css/account.css`、`assets/css/workbench.css`、`assets/js/pages/account.js`、`assets/js/pages/workbench.js`；`assets/js/i18n.js`；`assets/js/tools/class-points.js`（只改 `renderSync()` 一处）。

**每个服务器页面的通用步骤**：

1. 删除内联 `<style>`，改为引用 `/assets/css/main.css` + 页面自己的 CSS（选择器全部写在页面根类下：账号 `.acct-page`，工作台 `.wb`）。
2. `<html>` 去掉写死的 `lang`；`<body data-page="…" data-root="" data-title="…">`；最前面加 `<header class="topbar" id="topbar"></header>`；正文包在 `<main id="main">` 里。
3. 脚本顺序：`/assets/js/config.js` → `i18n.js` → `core.js` → `analytics.js` → `feedback.js` → 页面 JS。
4. 页面里原来的 `.card` 改 `.box`，`.btn`（默认蓝）改 `.btn.btn-primary`，`.btn.ghost` 改 `.btn`，`.btn.small` 改 `.btn.btn-sm`，`.hidden` 继续用（P1 已加到 `main.css`）。
5. 所有文字按 4.7 拆进 i18n；监听 `ck:lang` 重新渲染动态文字。
6. 保留所有元素 ID 和全部接口调用（URL、方法、请求体字段一个都不改）。

**账号页**：按 5.4 重排；`NEXT_PAGES` 改为 3.9 的规则（借助 `CK.TOOLS`）；支持 `#register`；"忘记密码"改成链接；消息区改用 `.notice`；登录 / 注册 / 退出 / 注销成功后 `CK.account.refresh()`；邀请链接区、点数表格、注销区按 5.4。

**工作台**：按 5.5 重排；删除主题按钮和 `wb-theme` 逻辑；保留 `wb-guide`；未登录的内嵌门槛；Pro / 点数不足时禁用生成按钮并说明；生成成功后 `CK.account.update({ credits: x.j.balance })`；快速示例改为 i18n 键 `wb.ex.*`（英文界面给英文示例提示词）；删除手写的 `ck.recent` 脚本。

**学期花园**：按 5.6。

**班级积分**：`class-points.js` 的 `renderSync()` 里，`login`/`free` 两种状态时给 `box` 加类 `upsell`（或把两行内容包进 `<div class="upsell">`）；文字、链接、逻辑都不变。

**验收**：

- [ ] `grep -c "<style" server/account.html server/workbench.html tools/semester-garden.html` 都是 0；`grep -nE "#[0-9a-fA-F]{3,8}\b" server/account.html server/workbench.html` 没有颜色值。
- [ ] 三个页面都有统一顶栏，主题和语言跟随工具页的设置（先在计时器切深色 + English，再打开这三个页面）。
- [ ] 账号页：`/account`、`/account?next=%2Fassistant`、`/account?ref=ABCDEF12`、`/account#register` 显示正确；完整走一遍注册（验证码在预览服务器终端里）→ 退出 → 登录 → 输错密码 → 找回密码 → 复制邀请链接 → 注销测试账号。
- [ ] 回跳白名单：`?next=/tools/timer.html` 登录后到计时器；`?next=https://example.com`、`?next=//example.com`、`?next=/tools/../server/auth.mjs` 都被忽略。
- [ ] 工作台：未登录看到内嵌门槛、表单可填；免费会员 0 点数时生成按钮禁用并显示 F3 提示；加点数后（7.9）用基础模型生成一张图成功、顶栏点数同步减少；免费会员选 Pro 模型时按钮禁用并说明；1440×900 下"生成图片"按钮在首屏内。
- [ ] 学期花园：`file://` 显示离线门槛；未登录 / 免费会员显示对应门槛；顶栏可回首页。
- [ ] 班级积分设置栏底部云同步区块显示为 `.upsell` 样式（在线、未登录时）。
- [ ] 7.9 的测试全部通过。

**风险**：账号接口的 503 自动重试（`account.html:161-164`）、验证码 60 秒倒计时、"我是成年老师"勾选校验、手机号选填——这些逻辑原样搬过去，只换文字。改了 HTML 要重启 8792 预览服务器。

### 7.5 P4 课堂助手【必做】

**文件**：`server/assistant.html`（瘦身为骨架）、新建 `assets/css/assistant.css`、`assets/js/pages/assistant.js`；`assets/js/i18n.js`。

**做什么**：按 5.3 全部条目——文件拆分、`<head>` 和脚本顺序、类名对照表、保留 ID、删除页面主题逻辑和 `ck.recent` 手写脚本、模型下拉框修复和 i18n、点数不足状态、顶栏点数同步、存储说明、删除侧栏底部链接、外壳层文字 i18n、布局高度、手机抽屉。JS 搬运时**逻辑不改**（Markdown 渲染、产出物渲染、发送和流式解析、存储格式、`CKApps.compose()` 的调用、跟进提示词全部原样），只做：类名替换、文字换 `CK.t`、新增的状态逻辑。

**验收**：

- [ ] `server/assistant.html` 不超过 150 行，没有 `<style>`，没有内联脚本。
- [ ] 未登录：统一顶栏 + 门槛卡；登录后回到助手。
- [ ] 0 点数：提示条 + 发送按钮禁用；用 7.9 的命令加点数后点"刷新余额"，提示消失、可以发送。
- [ ] 有点数时依次发送包含这些词的消息，假 AI 会返回对应产出物，逐个检查显示和按钮：`练习纸`、`游戏`（再点"投屏开始"，用空格 / ← → / Esc 操作）、`评分`、`计时`、`图片`、`评语`（复制、复制全部）、`单词卡`（投屏翻卡、打乱）、`班务大屏`（放到班务大屏，然后打开班务大屏确认）、`加分项`（加到班级积分）、`教案`（复制、下载 Word、打印）。
- [ ] 停止生成按钮和 `Esc` 停止都有效；跟进按钮出现在最新回答下面。
- [ ] 对话重命名、删除；教学应用对话框、应用表单（必填校验）、"我的班级"保存。
- [ ] 深色模式下模型下拉框清楚可读；Pro 选项不可用时有"了解 Pro"链接。
- [ ] 375×812：侧栏是抽屉，遮罩点击和 `Esc` 能关闭；页面没有横向滚动。
- [ ] 发送一条消息后顶栏点数和助手里的点数一致。
- [ ] 打开助手后回首页，"最近使用"第一个是课堂助手。
- [ ] `node --no-warnings dev/assistant-test.mjs`（22 项）、`dev/assistant-cost-test.mjs`、`dev/image-response-test.mjs` 通过。

**风险**：

- JS 里大量用字符串拼类名（`class: 'btn small'` 等），替换时逐个搜索 `class:` 和 `className`，不要漏。
- 投屏层的 ID 是 `stage`、`flash`，类名改成 `.present` 后，`main.css` 的 `.stage` 规则就不会再误伤它；反过来，不能再给它加 `stage` 类。
- `downloadDoc()`、`printNode()` 里按类名删除 / 隐藏元素（`.noprint,.actions,.art-head,.followups,button`），这些类名保持不变。
- 打印窗口和 Word 文件里的内联 CSS 是给打印用的，保留原样（不要换成令牌，新窗口里没有 `main.css`）。

### 7.6 P5 课堂助手完整 i18n【可选】

- 产出物标题和按钮（"📝 练习纸 · Worksheet""打印 / 存为 PDF""下载 Word""复制全部"等）→ `asst.art.*`、`asst.btn.*`。
- 状态文字（"思考中…""处理中…""本次消耗 {cost} 点""网络错误……"）→ `asst.status.*`。
- 跟进按钮：只翻译**按钮文字**（`FOLLOWUPS` 第一列）→ `asst.fu.*`；第二列发给 AI 的提示词不变。
- 应用库：卡片标题按语言用 `app.zh` / `app.en`；中文界面副标题用 `app.desc`；英文界面用 `app.descEn`（`assistant-apps.js` 的数据里新增的可选字段，没有时不显示副标题）；分类用 `c.zh` / `c.en`（已有）；表单字段标题用 `f.zh` / `f.en`（已有）。补 64 条 `descEn` 是内容工作，要不要做见开放问题。
- 投屏层按钮和提示 → `asst.present.*`。
- 不翻译：打印材料本身的文字（练习纸上的"Name / Date"、"Answer Key"）——它们跟随材料语言，不跟随界面语言。
- 验收：切到 English 后，在控制台运行 `[...document.querySelectorAll('.asst button, .asst label, .asst .hint, .asst .status, .asst-head, .asst-side')].filter(function (e) { return /[一-鿿]/.test(e.textContent); }).map(function (e) { return e.textContent; })`，结果只剩用户 / AI 的对话内容和没有 `descEn` 的应用。

### 7.7 P6 页内对话框 `CK.dialog`【可选】

在 `core.js` 实现 4.5.9 的 `CK.dialog.alert / confirm / prompt`：按需创建 `dialog.dialog`，一次只显示一个（后来的排队）；`confirm({ danger: true })` 的主按钮用 `.btn-danger`、初始焦点在"取消"；`prompt` 的输入框有 `<label>`、支持 `maxLength`、回车提交；`Esc` 等于取消（返回 `false` / `null`），**除非**传入 `requireChoice: true`（此时没有取消，`Esc` 和遮罩都不关闭）。浏览器不支持 `HTMLDialogElement.prototype.showModal` 时，退回原生 `window.confirm/prompt/alert` 并包成 Promise。

替换方式：`if (!confirm(t)) return; doIt();` → `CK.dialog.confirm({ title: …, text: t, danger: true }).then(function (ok) { if (ok) doIt(); });`。注意原来同步执行的后续代码要一起放进 `then`。

全部 33 处（行号为改版前的位置；助手的行号在 P4 拆分后会变到 `pages/assistant.js`）：

| 文件:行 | 现在 | 换成 |
|---|---|---|
| `assets/js/roster.js:176` | `prompt(roster.newPrompt)` | `CK.dialog.prompt` |
| `assets/js/roster.js:179` | `prompt(roster.renamePrompt)` | `CK.dialog.prompt` |
| `assets/js/roster.js:183` | `confirm(roster.deleteConfirm)` | `confirm`，danger |
| `assets/js/tools/class-board.js:299` | `confirm(cb.deleteJob)` | `confirm`，danger |
| `assets/js/tools/class-board.js:315` | `confirm(cb.autoConfirm)` | `confirm` |
| `assets/js/tools/class-board.js:320` | `confirm(cb.clearConfirm)` | `confirm`，danger |
| `assets/js/tools/class-board.js:398` | `confirm(cb.importConfirm)` | `confirm` |
| `assets/js/tools/class-points.js:121` | `confirm(cp.sync.conflict)` | **两个明确按钮**，`requireChoice: true`（见下） |
| `assets/js/tools/class-points.js:208` | `confirm(cp.sync.confirmOn)` | `confirm` |
| `assets/js/tools/class-points.js:214` | `confirm(cp.sync.confirmOff)` | `confirm`，danger |
| `assets/js/tools/class-points.js:590` | `confirm(cp.confirmRedeem)` | `confirm` |
| `assets/js/tools/class-points.js:760` | `confirm(cp.deleteReward)` | `confirm`，danger |
| `assets/js/tools/class-points.js:772` | `confirm(cp.confirmRedeem)` | `confirm` |
| `assets/js/tools/class-points.js:789` | `confirm(cp.confirmRedeem)` | `confirm` |
| `assets/js/tools/class-points.js:918` | `confirm(cp.deleteGroup)` | `confirm`，danger |
| `assets/js/tools/class-points.js:1032` | `confirm(cp.importConfirm)` | `confirm` |
| `assets/js/tools/class-points.js:1044` | `confirm(cp.resetConfirm)` | `confirm`，danger |
| `assets/js/tools/class-points.js:1117` | `confirm(cp.undoConfirm)` | `confirm` |
| `assets/js/tools/schedule.js:245` | `confirm(sc.deletePeriod)` | `confirm`，danger |
| `assets/js/tools/schedule.js:284` | `confirm(sc.deleteSubject)` | `confirm`，danger |
| `assets/js/tools/schedule.js:338` | `confirm(sc.importConfirm)` | `confirm` |
| `assets/js/tools/schedule.js:389` | `confirm(sc.resetConfirm)` | `confirm`，danger |
| `server/assistant.html:376` | `alert`（弹窗被拦截） | `CK.toast(…, { kind: 'error' })` |
| `server/assistant.html:589` | `alert`（保存失败） | `CK.toast(…, { kind: 'error' })` |
| `server/assistant.html:616` | `alert`（保存失败） | `CK.toast(…, { kind: 'error' })` |
| `server/assistant.html:617` | `alert`（加分项都已存在） | `CK.toast` |
| `server/assistant.html:787` | `prompt`（新标题） | `CK.dialog.prompt`，`maxLength: 60` |
| `server/assistant.html:794` | `confirm`（删除对话） | `confirm`，danger |
| `server/assistant.html:878` | `alert`（上一条还在回答） | `CK.toast` |
| `server/assistant.html:1133` | `alert`（保存失败） | `CK.toast(…, { kind: 'error' })` |
| `tools/semester-garden.html:228` | `confirm`（导入替换） | `confirm` |
| `tools/semester-garden.html:241` | `confirm`（开始新学期） | `confirm`，danger |
| `server/dashboard.html:576` | `confirm`（删除反馈） | 保留（管理员页面，不在本次范围） |

班级积分同步冲突（`class-points.js:121`）现在的文字靠"确定 = …，取消 = …"解释按钮含义。改成：标题 `cp.sync.conflictTitle`（云端和这台电脑的数据不一样 / The cloud copy and this computer differ），正文 `cp.sync.conflictText`（这台电脑和另一台电脑都修改了班级数据。请选择保留哪一份。选择云端前，会先下载这台电脑数据的备份文件。/ Both this computer and another one changed the class data. Choose which copy to keep. Before using the cloud copy, a backup of this computer's data is downloaded.），按钮 `cp.sync.useCloud`（使用云端数据 / Use the cloud copy）对应原来的"确定"分支，`cp.sync.keepLocal`（保留这台电脑的数据 / Keep this computer's data）对应原来的"取消"分支；`requireChoice: true`，不能用 `Esc` 关闭——两条路径都和现在完全一样，只是按钮说清楚了。

验收：每一处都手动触发一次（确认 / 取消各一次）；对话框打开时工具快捷键不触发；`Esc` 行为符合上面的规则。

### 7.8 P7 打磨、P8 舞台字号与看板【可选】

P7：

1. "跳到主要内容"链接（`nav.skip`），各页面主体加 `id="main"`。
2. 工具里的 AI 入口（只在账号状态不是 `none` 时显示，免费工具本身不受影响）：班务大屏设置栏的作业 / 通知区加文字链接"用课堂助手写 →"（`/assistant?app=board-post`）；班级积分加分项区加"用课堂助手设计加分项 →"（`/assistant?app=point-buttons`）。助手支持 `?app=<id>`：登录且信息加载完成后直接打开该应用的表单（id 以 `assistant-apps.js` 为准）。
3. 工作台：点内嵌门槛的"登录"前，把提示词、模型、方式、比例存进 `sessionStorage` 的 `ck.wb.draft`，登录回来后恢复并删除（参考图不保存）。
4. `semester.js`、`class-points.js` 改用 `CK.account.ready`，每页只请求一次 `/api/account/me`。
5. 首页页脚在线时加"我的账号"链接。

P8：

1. 现有工具的舞台文字接入 4.2 的舞台字号令牌（`.ring-sub`、`.hud`、`.dice-total`、`.qc-status`、`.sc-sub`、`.cb-text` 等），逐个工具截图对比 1920×1080 和 1366×768。
2. `.cp-empty`、`.groups-empty`、`.tools-empty` 加上 `.empty-state` 系列类名（旧类名保留）。
3. 运营看板按 5.7。

### 7.9 通用验收、测试和工具

**测试账号**（只写入临时库 `dev/data/ui-test.db`）：在 8792 预览的 `/account` 注册，验证码在预览服务器终端里。加点数 / 开 Pro（需要先启动过一次 `dev/ui-test-server.mjs`，它会生成配置文件；如果命令被权限系统拦截，请用户批准）：

```bash
# Git Bash
CK_CONFIG="$PWD/dev/data/ui-test-config.json" node --no-warnings server/credits-admin.mjs add <邮箱> 5
CK_CONFIG="$PWD/dev/data/ui-test-config.json" node --no-warnings server/grant-pro.mjs grant <邮箱> 30
```

```powershell
# PowerShell
$env:CK_CONFIG = "$PWD\dev\data\ui-test-config.json"; node --no-warnings server/credits-admin.mjs add <邮箱> 5
```

**尺寸检查脚本**（在页面控制台运行，列出可见的、小于 44px 的控件；对照 4.4 的例外清单）：

```js
[].slice.call(document.querySelectorAll('button, a.btn, .btn, .icon-btn, input, select, textarea, summary'))
  .filter(function (el) { return el.offsetParent !== null && el.type !== 'hidden' && el.type !== 'file' && el.type !== 'checkbox'; })
  .map(function (el) { var r = el.getBoundingClientRect(); return { el: el, w: Math.round(r.width), h: Math.round(r.height) }; })
  .filter(function (x) { return x.h < 44 || (x.el.classList.contains('icon-btn') && x.w < 44); })
  .map(function (x) { return (x.el.className || x.el.tagName) + ' ' + x.w + '×' + x.h; });
```

**截图矩阵**（每个必做阶段结束时）：页面 {首页、计时器、随机点名、班级积分、班务大屏、助手、账号、工作台、学期花园} × 尺寸 {1440×900、1920×1080、375×812} × {浅色、深色}，再加中文 / English 各抽查一遍。截图存在自己的临时目录，不进仓库。

**不能被改动的东西**（提交前 `git diff --name-only` 检查）：

- `server/*.mjs`、`dev/*`、`privacy.html`、`terms.html` 不出现在改动列表里。
- localStorage 键名一个都不改：`ck.lang`、`ck.theme`、`ck.recent`、`ck.favorites`、`ck.home.cat`、`ck.panelHidden`、`ck.noTrack`、`ck.aid`、`ck.bg.<工具>`、各工具设置键（`ck.timer.*`、`ck.qc.*`、`ck.qg.*`、`ck.vl.*`、`ck.picker.*`、`ck.groups.last` 等，由 `UI.seg / UI.range / UI.check` 传入）、`ck.rosters`、`ck.points`、`ck.points.sync`、`ck.board`、`ck.schedule`、`classkit.semesterGarden.v1`、`ck.assistant.v1`、`ck.assistant.profile`、`ck.assistant.tier`、`ck.assistant.appvals`、`ck.assistant.recentApps`、`wb-guide`。（`ck.assistant.theme`、`wb-theme` 以后不再写入，但不要主动删除老师浏览器里的旧值。）
- 接口 URL、请求方法、请求体字段、返回值处理逻辑不变。

**测试命令**（P2、P3、P4 结束时都跑；先在开始前跑一次作为基线）：

```bash
node --no-warnings dev/stats-test.mjs
node --no-warnings dev/workbench-account-test.mjs
node --no-warnings dev/assistant-test.mjs
node --no-warnings dev/assistant-cost-test.mjs
node --no-warnings dev/image-response-test.mjs
node --no-warnings dev/class-points-test.mjs
node --no-warnings dev/referrals-test.mjs
node --no-warnings dev/account-purge-test.mjs
node --no-warnings dev/credits-test.mjs
node --no-warnings dev/rate-limit-test.mjs
node --no-warnings dev/mailer-test.mjs
node dev/mic-test.js
```

这些测试检查的是接口，不检查页面结构，所以页面改动正常情况下不会让它们失败；如果失败，说明误改了服务器行为，先停下来查。`dev/load-test.mjs` 是压力测试，不需要跑。

### 7.10 文档和发布

- `CHANGELOG.md`：写进现有的 **v0.5** 小节（v0.5 还没部署，用户决定改版和课堂助手优化一起作为 v0.5 发布），新增一组"界面与交互改版"条目，按完成的阶段写；**不要**新建版本号，**不要**改 `assets/js/config.js` 的 `version`。
- `README.md` 的"开发说明"文件列表补上 `assets/css/{account,workbench,assistant}.css`、`assets/js/pages/*.js`，并说明服务器页面现在也使用 `main.css`、`core.js`。
- 部署不受影响：新文件都在 `assets/` 下，现有静态白名单已经覆盖；`CODEX-HANDOFF.md` 不需要改。
- 本地的 `v0.5` git 标签由负责最终审查和交付的人移动（按用户的分工，最终审查由 Claude 或 Opus 负责），工程师不要自己移动标签、不要推送。

## 8. 不要做的事 (non-goals)

1. **不引入**框架、构建步骤、CDN、网络字体、图标库；不用 ES 模块（`file://` 下要能用）。
2. **不改服务器**：`server/*.mjs` 一行都不动；不新增接口；不改计费、点数扣留、Pro 判断、邀请奖励。前端对点数 / Pro 的检查只是提前提示，服务器仍是唯一依据。
3. **不改数据**：localStorage 键名、数据格式保持原样；不清理老师浏览器里的旧数据（包括废弃的 `ck.assistant.theme`、`wb-theme`）。
4. **不改元素 ID**（页面 JS 依赖它们）；不改接口请求的字段。
5. **不碰 `privacy.html`、`terms.html`**：用户有未提交的修改；它们会通过 `core.js` 自动得到新顶栏。
6. **不打扰免费工具**：不加登录要求、不弹窗、不放升级提示和广告位；舞台上不出现账号相关内容。
7. **不新增统计事件**（README 里预留的 `paywall_view` 等保持预留）：要启用必须先更新隐私说明并由用户确认。
8. **不改发给 AI 的内容**：`CKApps.compose()` 的结果、跟进按钮的提示词、产出物的数据结构都不变。
9. **不做支付相关界面**：没有"购买""充值""试用""退款"按钮或文字，因为这些功能不存在。
10. **不重画工具的舞台视觉**（小球、花园、火箭、转盘、水箱等），只换令牌和控件尺寸。
11. **不改运营看板的管理员登录页**（内联在 `server/node-server.mjs` 里）；看板不加统一顶栏。
12. **不删、不改键盘快捷键**的按键和含义。
13. **新组件不用 `backdrop-filter`**（低配一体机上会卡）；不做只有鼠标悬停才能发现的功能。
14. **不改版本号、不移动 git 标签、不推送、不部署**。
15. **不把多个阶段混进一个提交**，不用 `git add -A`。

---

## 附：需要用户决定的问题

1. **Pro 怎么开通**：账号页"Pro 会员"一节的"怎么开通"写什么？现在没有在线支付，只能管理员手动开通。要不要留联系方式？用哪个邮箱？（在决定前，先沿用现有文案"开通方式以后会在这里说明"。）
2. **新账号 0 点数**：新注册的老师第一次用课堂助手就会遇到"点数不足"。要不要给新账号送少量体验点数？这是业务决定，本次改版不改，只把提示和下一步做清楚。
3. **分组改名**："创作"改为"AI 助手 / AI tools"，同意吗？
4. **免费工具页的账号入口**：方案是在顶栏放一个不显眼的 👤 图标（点开说明"这个工具不需要登录"）。可以接受吗？还是免费工具页完全不显示账号入口？
5. **助手英文简介**：英文界面下，64 个教学应用的英文简介（`descEn`）要不要补？约 64 句短英文，属于内容工作（可选阶段 P5）。
6. **离线说明里的网址**：离线版点在线功能时，说明里要不要写正式网址？（域名还没定。）
7. **运营看板**：只有你自己看，要不要纳入统一样式（可选阶段 P8）？
8. **投屏隐私**：顶栏账号菜单里的邮箱做部分遮挡（如 `w***@school.org`），同意吗？
