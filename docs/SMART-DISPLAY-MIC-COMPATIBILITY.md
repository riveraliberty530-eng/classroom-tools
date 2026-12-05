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

## 当前代码里和麦克风有关的行为

- `assets/js/mic.js` 会检查 `window.isSecureContext` 和 `navigator.mediaDevices.getUserMedia`，分别返回 insecure / unsupported。
- 调用 getUserMedia 后创建 AudioContext。若浏览器把音频上下文停在 suspended，页面可能显示已开启但音量不变，需要在用户点击后恢复。
- 设备错误已区分 denied / nomic / busy。提示里不要包含录音内容。
- 联网地址必须使用 HTTPS。`start.bat` 在本机打开时属于 localhost，可以申请麦克风。换浏览器不能消除普通 HTTP 的安全限制。

## 老师现场的最短排查流程

1. 提供网址、设备型号、当前系统和浏览器名称，以及开启麦克风后的提示。
2. 先用当前系统的录音程序确认能录到声音；录不到时先解决设备输入或系统权限。
3. 使用有效 HTTPS，在独立浏览器里打开，排除教学软件内嵌网页。
4. 如果设备有 Windows 电脑模块，可切换到 Windows 的受支持 Edge/Chrome 测试；没有电脑模块时不要要求切换。
5. 对比同网址在老师笔记本上的结果；必要时用笔记本运行并投屏，声音采集来自笔记本或其接入麦克风。

## 地址边界

发给学校的地址必须是有效 HTTPS，或让老师在自己的电脑上用 `start.bat` 打开。只在维护者电脑上转发的预览地址不能当作学校网址。老师已经能打开页面时，先核对完整网址和浏览器，再查麦克风。

## 官方资料

- [Android WebChromeClient 权限回调](https://developer.android.com/reference/android/webkit/WebChromeClient#onPermissionRequest(android.webkit.PermissionRequest))
- [getUserMedia 安全上下文、设备及权限错误](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia)
- [Chrome Web Audio 启动和 suspended 状态](https://developer.chrome.com/blog/autoplay/#web-audio)
- [鸿合旗舰智慧黑板参数](https://www.hitevision.com/portal/article/index/id/468/cid/3.html)
- [希沃七代机部署手册：电脑模块和不同系统](https://help.seewo.com/preview_142/zT4DImOVIq)
