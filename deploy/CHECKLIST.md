# 上线检查清单 · Release checklist

## 一、在自己电脑上（本地）
- [ ] 所有改动都在本地完成并测试过（本地测试服务器，测试数据库，不用正式数据）。
- [ ] 账号流程测试：注册、登录、找回密码、退出。
- [ ] 如果改了生图工作台：页面和接口的离线检查通过；如果接口有变化，要先确认上游接口可用。
- [ ] `CHANGELOG.md` 写了这次改动；`assets/js/config.js` 的 `version` 加一。
- [ ] `privacy.html` 和 `terms.html` 的【占位】已填好，顶部"草稿"提示已删除；`terms.html` 的版本号和 `server/accounts.mjs` 的 `TERMS_VERSION` 一致。
- [ ] 自动测试通过：`node dev/account-purge-test.mjs`、`node dev/stats-test.mjs`、`node dev/workbench-account-test.mjs`、`node dev/credits-test.mjs`、`node dev/rate-limit-test.mjs`、`node dev/referrals-test.mjs`。改动涉及性能时再跑 `node dev/load-test.mjs` 对比。
- [ ] 没有把密钥、密码、数据库、`server/config.json` 放进要提交的文件（`git status` 检查）。
- [ ] 运行 `node dev/scan-secrets.mjs`，确认没有密钥、密码、私钥和本机路径。
- [ ] `git commit` 并推送到远程仓库的 `main` 分支。

## 二、在 VPS 上（正式服务器）
- [ ] 确认域名已经指向 VPS，HTTPS 证书（Caddy）正常。
- [ ] 运行 `bash deploy/update-vps.sh`（脚本会先备份数据，再拉取代码、重启、检查页面）。
- [ ] 打开 `https://你的域名/`、`/account`、`/workbench`，确认能正常打开。
- [ ] 用一个测试账号登录、退出一次。
- [ ] 查看日志：`journalctl -u classkit -n 50`，没有持续报错。

## 三、上线后
- [ ] 观察看板（`/admin`）半小时，确认访问和统计正常。
- [ ] 如果出问题：按脚本最后打印的回滚命令操作（恢复代码和数据）。

## 不要做的事
- 不要在服务器上直接改代码。
- 不要删除 `/opt/classkit-backup/`。
- 不要把 `server/config.json` 和 `server/data/` 放进 git。
