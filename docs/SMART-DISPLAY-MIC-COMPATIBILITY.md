# 教学大屏麦克风兼容性调查

日期：2026-10-11。老师反馈：网页能打开，但麦克风或音量工具不能使用。
尚未取得该设备的品牌、型号、系统、浏览器、访问网址及具体提示；没有在该大屏上实测。

## 结论

国内教学大屏确实可能出现此类情况，不能仅根据品牌或屏幕尺寸判断兼容性。
关键是网页所在的系统和浏览器是否能获得真实的音频输入，以及 Web Audio 是否运行。
本次资料和代码审阅能够确认失败机制，不能确认这位老师的具体根因或各品牌故障比例。

## 已核实的机制

| 机制 | 可能表现 | 核查方式 |
|---|---|---|
| 普通 HTTP 的非安全上下文 | 点开启麦克风立即失败 | 看完整网址；正式联网使用有效 HTTPS，localhost 本机访问属于特殊情形 |
| 教学软件内嵌 Android WebView 未授权音频捕获 | 网页正常，但不弹授权或直接拒绝 | 在同一系统的独立、受支持浏览器打开同一 HTTPS 地址作比较 |
| 系统没有可用音频输入、输入未授权或被占用 | 无麦克风、权限拒绝或设备不可读 | 先用当前系统的录音功能检查；音响/扩音设备能出声并不能证明浏览器可拾音 |
| AudioContext 处于 suspended | 看似已开启，音量仍没有变化 | 记录音频上下文状态；在用户点击时恢复音频上下文 |

Android 官方文档明确说明：WebChromeClient.onPermissionRequest 默认未被宿主应用处理时会拒绝权限。
这是内嵌浏览器的能力边界，不是所有 Android 大屏都不支持麦克风。
部分新款大屏明确带有阵列麦克风，也不能由此推断该麦克风一定已映射到当前 Windows/Android 系统并允许网页使用。

## 当前项目的代码发现（供 Claude 修复/验证）

- `assets/js/mic.js` 会检查 `window.isSecureContext` 和 `navigator.mediaDevices.getUserMedia`，分别返回 insecure / unsupported。
- 调用 getUserMedia 后创建 AudioContext，但没有检查或恢复 `ctx.state`，随后立即标记 `running = true`；建议处理 suspended 状态，并验证真实输入后再显示成功。
- 捕获到设备错误时已区分 denied / nomic / busy，但通用异常只显示 error；需要提供不含录音内容的诊断信息。
- `assets/js/i18n.js` 的 insecure 提示只有“用 start.bat 或换浏览器”，遗漏“联网地址必须使用 HTTPS”。换浏览器不能消除普通 HTTP 的安全限制。
- 本轮没有修改功能代码或在线部署。根因确认后，功能修复仍按 Claude 开发、Codex 部署的分工处理。

## 老师现场的最短排查流程

1. 提供网址、设备型号、当前系统和浏览器名称，以及开启麦克风后的提示。
2. 先用当前系统的录音程序确认能录到声音；录不到时先解决设备输入或系统权限。
3. 使用有效 HTTPS，在独立浏览器里打开，排除教学软件内嵌网页。
4. 如果设备有 Windows 电脑模块，可切换到 Windows 的受支持 Edge/Chrome 测试；没有电脑模块时不要要求切换。
5. 对比同网址在老师笔记本上的结果；必要时用笔记本运行并投屏，声音采集来自笔记本或其接入麦克风。

## 部署地址边界

`http://localhost:18880/` 是 Codex 本机 SSH 隧道预览，不是可直接发给学校的公网网址。
旧 CloudBase 默认域名在原部署记录中有访问提示/下载响应的限制；不能默认认为老师访问的是该地址。
老师已经能打开页面，当前调查优先处理麦克风路径；仍需核对实际网址，不能由此假定 HTTPS 正确。

## 官方资料

- [Android WebChromeClient 权限回调](https://developer.android.com/reference/android/webkit/WebChromeClient#onPermissionRequest(android.webkit.PermissionRequest))
- [getUserMedia 安全上下文、设备及权限错误](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia)
- [Chrome Web Audio 启动和 suspended 状态](https://developer.chrome.com/blog/autoplay/#web-audio)
- [鸿合旗舰智慧黑板参数](https://www.hitevision.com/portal/article/index/id/468/cid/3.html)
- [希沃七代机部署手册：电脑模块和不同系统](https://help.seewo.com/preview_142/zT4DImOVIq)
