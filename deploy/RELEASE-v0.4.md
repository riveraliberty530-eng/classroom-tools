# ClassKit v0.4 发布说明 · 2026-10-11

> 公开仓库不包含私有服务器地址、账号和部署日记。从 `main` 部署。
> 用你自己的 SSH 凭据上传，不要把私钥、密码或服务器地址写进仓库。

## 一、这次更新了什么

### 给老师看的

1. **新工具：班级积分**（`/tools/class-points.html`，首页"学生与分组"里）
   - 三种模式：学生、小组、全班。
   - 学生每人一只宠物，随积分成长（蛋 → 破壳 → 宠物，最高 Lv10）。
   - 小卖部：老师自己上架奖品，学生 / 小组 / 全班用积分兑换。
   - 排行榜：本周 / 本月 / 本学期。
   - 撤销、导出 Excel（CSV）、下载备份 / 恢复。
   - 免费，不需要登录，数据默认只存在老师自己的浏览器里。
2. **新工具：课程表**（`/tools/schedule.html`，首页"时间"分组里）
   - 课间倒计时大屏：距离上课还有多久、下节课、要准备什么；上课中显示距离下课还有多久和进度条；放学后预告下一个上课日。
   - 周课表：可编辑、可打印。作息时间和科目老师自己设置，第一次打开是示例课表。
3. **新工具：班务大屏**（`/tools/class-board.html`）
   - 一屏显示：时钟、课间倒计时、今日课表、今日值日（缺席的同学划掉）、今日作业、班级通知、本周积分之星和全班积分罐、倒数日。
   - 值日表可以自动排班。倒计时读取"课程表"，积分之星读取"班级积分"。
4. **Pro 会员可以开启"云同步"**：班级名单和积分在账号里保存一份，换电脑自动载入。默认关闭，老师主动开启；可以随时"关闭并删除云端副本"。
5. **首页改版**：搜索框、分类标签、★ 我常用的（收藏）、最近使用，卡片标明"免费 / 需登录 · 消耗点数 / PRO / 新"。
6. **付费的"积分"改名为"点数"**（生图、课堂助手、账号页、邀请奖励、条款、隐私说明），避免和班级积分混淆。英文仍是 credits。
7. **隐私说明和服务条款**：写明云同步会保存学生名字（只有主动开启才会保存）。条款版本改为 `2026-10-11`。

### 对部署有影响的

| 项目 | 说明 |
|---|---|
| 数据库 | 新表 `class_points`。服务启动时由 `schema.sql` 自动创建，**不需要手动迁移**。旧数据不变。 |
| 新页面 | `/tools/class-points.html`、`/tools/schedule.html`、`/tools/class-board.html`。课程表和班务大屏是纯前端，数据只在浏览器里，不经过服务器。 |
| 新接口 | `GET/POST /api/points`、`POST /api/points/delete`（需要登录；写入需要 Pro）。单次请求最大 2 MB。 |
| 配置 | `server/config.json` **不需要改**。 |
| 依赖 | 没有新的 npm 包，Node 版本要求不变（22.13+，服务器上是 22.23.3）。 |
| 备份 | 开启云同步后，数据库里会有学生名字，所以备份文件里也会有。现有备份权限（文件 600、目录 700）已经满足要求，不用改。 |
| 条款版本 | `TERMS_VERSION` 改为 `2026-10-11`，新注册的会员记录新版本，老会员不受影响。 |
| 统计和反馈 | 地址仍为空，这次不开启。 |

### 还没定的（不影响这次部署到测试服务器）

- 隐私说明和服务条款里关于云同步的新文字**还要用户确认，建议请律师审阅**。在那之前只能部署到测试环境，不能正式公开上线。
- 测试服务器上还没有邮件服务，没法注册会员，所以云同步只能在本地测过（`dev/class-points-test.mjs` 11 项，加上浏览器里的完整流程）。服务器上只检查接口有没有正常应答。

## 二、更新步骤（Git bundle 方式）

服务器没有 git 远程仓库，所以**不能用 `deploy/update-vps.sh`**（它需要 `origin/main`）。按下面的步骤用 bundle 更新。

### 1. 本机：打包并上传

在仓库根目录运行。bundle 文件放在仓库外面，不要提交进 git。用你自己的 SSH 凭据上传，不要把私钥、密码或服务器地址写进仓库。

```bash
git switch main && git status --short
git bundle create ../classkit-v0.4.bundle main
git bundle verify ../classkit-v0.4.bundle
git rev-parse main                            # 记下这个提交号，第 2 步要核对
```

把 bundle 上传到服务器的 `/tmp/classkit-v0.4.bundle`。部署账号只需要能快进更新代码目录，不要把凭据文件放进仓库。

### 2. 服务器：检查（这一步不停服务）

用部署账号登录服务器：

```bash
cd /opt/classkit
test -z "$(git status --porcelain)" && echo "OK: no local changes"
git bundle verify /tmp/classkit-v0.4.bundle
git fetch /tmp/classkit-v0.4.bundle main:refs/bundle/main
git rev-parse refs/bundle/main                # 必须和本机记下的提交号一样
PREV=$(git rev-parse HEAD); echo "PREV=$PREV" # 记下来，回滚要用
git merge-base --is-ancestor HEAD refs/bundle/main && echo "OK: fast-forward"
```

三个检查都要通过：没有本地改动、提交号一致、是快进 (fast-forward)。任何一项不对就停下来，先问用户。

### 3. 服务器：备份 → 更新 → 重启

```bash
sudo /usr/local/sbin/classkit-backup          # 应该打印 "Backup verified: /opt/classkit-backup/..."
sudo systemctl stop classkit
git switch -C main refs/bundle/main           # 服务器改为跟踪 main
sudo systemctl start classkit
sleep 2 && systemctl is-active classkit       # 应该显示 active
```

如果服务启动失败：先看 `journalctl -u classkit -n 50 --no-pager`，再按第四节回滚。

### 4. 服务器：检查

```bash
for p in / /account /workbench /assistant /privacy.html /terms.html /tools/class-points.html /tools/schedule.html /tools/class-board.html /assets/js/tools/class-points.js /assets/js/schedule-core.js; do
  curl -sS -o /dev/null -w "%{http_code}  $p\n" "http://127.0.0.1:8080$p"
done                                          # 全部应为 200
curl -sS -o /dev/null -w "%{http_code}  /api/points (未登录)\n" http://127.0.0.1:8080/api/points   # 应为 401
curl -sS -o /dev/null -w "%{http_code}  /server/class-points.mjs\n" http://127.0.0.1:8080/server/class-points.mjs   # 应为 404
journalctl -u classkit -n 30 --no-pager       # 不应有报错
rm /tmp/classkit-v0.4.bundle
git update-ref -d refs/bundle/main
```

### 5. 浏览器检查（本机预览 `http://localhost:18880/`）

- 首页：搜索"计时"能找到计时器；点卡片上的 ☆ 后出现"我常用的"；打开一个工具再回首页，出现在"最近使用"里。
- 首页底部显示 **v0.4**；"学生与分组"里有"班级积分"，"时间"分组里有"课程表"和"班务大屏"。
- 打开班级积分：给学生加几分，宠物和分数会变化；小卖部、排行榜能打开；刷新页面后数据还在。
- 打开课程表：大屏显示倒计时和今日课表；切到"周课表"能看到示例课表。
- 打开班务大屏：倒计时、今日课表、今日值日等卡片都能显示；"编辑值日表"能打开。
- 生图工作台和课堂助手页面显示"点数"，不再出现付费的"积分"。
- 隐私说明、服务条款页面能打开，条款顶部版本是 2026-10-11。

### 6. 记录

在你自己的部署笔记里记下日期、提交号和备份位置。不要把服务器地址、私钥路径或密钥写进 git。

## 三、回滚

**只回滚代码**（推荐，会保留更新后写入的所有数据）：

```bash
sudo systemctl stop classkit
cd /opt/classkit && git switch -C main "$PREV"    # PREV 是第 2 步记下的提交号
sudo systemctl start classkit
```

v0.3 的代码不会读取新表 `class_points`，表留在数据库里也没有影响。

**恢复数据**（最后手段，只在数据库损坏时用；会丢失备份之后写入的数据）：停止服务，用第 3 步备份目录里的 `stats.db` 替换 `server/data/stats.db`，删除残留的 `stats.db-wal` 和 `stats.db-shm`，把文件所有者改回 `classkit`（权限 600），再启动服务。操作前先告诉用户。
