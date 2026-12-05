# 维护这个公开仓库

离线工具在 `tools/` 和 `assets/`。服务器在 `server/`。Grok 的接法在 `docs/GROK.md`。给老师看的说明只放在根目录 `README.md`。

提交前运行 `node dev/scan-secrets.mjs`。不要提交 `secrets/`、`server/config.json`、`dev/dev-config.json`、数据库、安装包、私钥或本机绝对路径。

`secrets.example/` 里的 `your-api-key` 必须保持为占位符。

公开示例的生图格式是 `grok`。改请求字段时同时改 `server/image-workbench.mjs` 和 `dev/workbench-account-test.mjs`。课堂助手的推理强度保持 `medium`，不要把模型或服务商名称发到浏览器。

版本号写在 `assets/js/config.js`，并在 `CHANGELOG.md` 加一条。

这个仓库只放能运行的产品和现行说明。不要把视觉样稿、改版过程稿、过时隐私草稿、竞品笔记或某一次部署的日记加回来。
