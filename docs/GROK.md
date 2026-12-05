# 接入 Grok

离线课堂工具不需要任何密钥。生图工作台和课堂助手只在你自己的服务器上调用 Grok，密钥不会发给浏览器，也不会进入 git。

## 1. 准备密钥文件

复制示例后再填写。`api_key` 仍是 `your-api-key` 时，服务器会跳过这个接口。

```powershell
mkdir secrets
copy secrets.example\grok-image.json secrets\grok-image.json
copy secrets.example\grok-chat.json secrets\grok-chat.json
```

`secrets/grok-image.json` 和 `secrets/grok-chat.json`：

```json
{
  "base_url": "https://api.x.ai/v1",
  "api_key": "填入你自己的密钥"
}
```

文件权限只给运行服务的账号。不要把填好的文件提交到 git，`.gitignore` 已经排除 `secrets/`。

## 2. 服务器配置

```powershell
copy server\config.example.json server\config.json
node server\set-password.mjs
```

公开示例里，基础和 Pro 生图都使用：

- `format`: `grok`（请求里带 `aspect_ratio`）
- `model`: `grok-imagine-image-2.0`

如果服务商给的模型 id 不同，只改 `model`。Pro 档也可以改成 `"format": "openai"`，对接另一个 OpenAI 兼容的生图接口。

课堂助手还要在 `assistant.basic` / `assistant.pro` 里写上 Grok 对话模型的 id，并在 `assistant.pricing` 里写每百万 token 的点数。没填价格的档会自动关闭。推理强度在代码里固定为 `medium`。

邮件保持 `"provider": "none"`，直到你把 `secrets/smtp.json` 换成自己的发信账号。不要把邮箱授权码写进仓库。

## 3. 启动

在仓库根目录运行，这样 `secrets/grok-image.json` 这类相对路径才能找到：

```powershell
node server/node-server.mjs
```

启动日志可以出现接口名称，不能出现密钥。浏览器里的 `/api/assistant/info` 和错误提示也不会带上服务商或模型的内部名称。

本地测试使用假接口，不读取 `secrets/`，也不会产生费用：

```powershell
node dev/assistant-test.mjs
node dev/workbench-account-test.mjs
node dev/scan-secrets.mjs
```
