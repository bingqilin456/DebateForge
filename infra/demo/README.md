# Phase 3 本地 Demo（无收费准备）

本目录是 A 的独立 local-demo 环境说明，默认只启用 Fake，用于在隔离的 Compose 项目里验证多个生成能力的费用保护、启停与 HTTP 链路。B1 流派/策略卡与 B2 SSE/恢复已整合到固定受测基线 `134b845e5f9352d83c711d763471d1452ba336c0`，见 [B2 整合记录](https://github.com/bingqilin456/DebateForge/blob/1a251bb5cc8c41074595fdad7a6ef721ce8fb9b7/docs/acceptance/PHASE3_B2_INTEGRATION_ACCEPTANCE.md)；B3 已在该基线完成固定 test/Fake + Nginx 浏览器补验，见 [B3 记录](https://github.com/bingqilin456/DebateForge/blob/1a251bb5cc8c41074595fdad7a6ef721ce8fb9b7/docs/acceptance/PHASE3_B3_BROWSER_ACCEPTANCE.md) 与 [B2/B3 签收记录](https://github.com/bingqilin456/DebateForge/blob/1a251bb5cc8c41074595fdad7a6ef721ce8fb9b7/docs/acceptance/PHASE3_B2_B3_SIGNOFF.md)。**B3 使用的是固定 test 库，不等于本目录的 `siyige_demo` 库已验收。**

- **当前稳定操作条件**：只按本文命令启动、体验、停止，不修改共享数据库或计数。
- **不要用本页状态推断验收结论**：AC12/AC13/AC16/AC17 的当前状态与 B3、真实体验的待办，一律以 [TASKS](https://github.com/bingqilin456/DebateForge/blob/1a251bb5cc8c41074595fdad7a6ef721ce8fb9b7/docs/planning/TASKS.md#phase-3赛制流式破局亮点与质量攻坚) 为唯一入口；真实调用的实际结果见 [执行记录](https://github.com/bingqilin456/DebateForge/blob/1a251bb5cc8c41074595fdad7a6ef721ce8fb9b7/docs/acceptance/P3_REAL_MODEL_EXECUTION_2026-11-17.md)。

已验证能力与未验收项的区分见 TASKS；本页只描述操作条件，不在此复写任务状态。

## 固定目标与独占使用

| 项目 | 固定值 |
| --- | --- |
| Compose 项目 | `siyige-p3-demo`；Docker context `desktop-linux` |
| 页面和 API | `http://127.0.0.1:18081`；后端不单独发布端口 |
| 模式 | `APP_ENV=demo`、默认 `AI_MODE=fake`、slow 分块 |
| 数据库 | 项目内 `mysql:3306/siyige_demo`，不发布宿主机端口 |
| 账户 | `siyige_demo_app` 逐业务表最小权限；`siyige_demo_migrator` 只供显式前向迁移 |
| 数据卷 | `siyige-p3-demo_demo-data`；与 `siyige_test`/`siyige_deploy` 完全分开 |
| 账本卷 | `siyige-p3-demo_demo-ledger`，容器内 `/var/lib/siyige/demo`（0700、UID 10001） |
| 数据库秘密 | 本 worktree `.cache/p3-demo/secrets`；初始化脚本不覆盖已有完整集合 |
| 密钥 | 默认没有模型密钥；另获授权后只给后端挂载 `/run/secrets/model_key` |

体验开始前 A/B 约定占用时段、固定 Git SHA 和谁负责停止。另一成员体验中禁止执行构建替换、`up --force-recreate`、restart、迁移、重置或清库；不删除卷、账本或计数文件。已有 8080/5173/18080 和测试库不由本环境管理。数据库集成只接受固定 `127.0.0.1:13307/siyige_test/siyige_test_app`，拒绝 demo 库；本项目测试不应重启任何共享数据库，只清理各夹具自己创建的匿名记录。

## 首次启动（PowerShell 7.2+，仓库根目录）

先检查 `git status --short --branch` 与 `docker --context desktop-linux compose -f infra/demo/compose.yaml ps`，确认没有另一成员正在体验。若已运行直接访问，不为刷新计数重启。

### 快捷入口（推荐）

Windows 下可直接双击仓库根的 `启动思弈阁 Demo.cmd`，它调用 `infra/demo/quick-start.ps1` 完成下文全部步骤：校验 Docker 与 Linux 容器模式、确认无他人体验、按需初始化秘密、构建前端 `dist` 与 app/migrate 镜像、`migrate up`、授权业务表、启动并等待 healthy、`nginx -t`、最后打开页面。

脚本带有防护：检测到已有 Demo 容器部分运行时**直接中止**，不重启也不替换；发现数据卷存在但秘密文件缺失时**拒绝启动**，避免与库内口令不匹配；任何一步非零退出即停止并打印原因。它不执行真实模型调用，`AI_MODE` 仍为 `fake`。

### 逐步手动启动（需要看清每一步时）

```powershell
pwsh -NoProfile -File infra/demo/init-secrets.ps1
$env:P3_DEMO_SECRETS_DIR = (Resolve-Path .cache/p3-demo/secrets).Path
docker --context desktop-linux compose -f infra/demo/compose.yaml config --quiet
```

前端依赖未安装时执行 `npm ci`；已安装直接按改动影响范围检查并构建。使用待体验提交构建的 `dist`；切换提交或修改前端后重新构建，不能挂载另一分支的旧产物。B1/B2 已整合，但启动本目录环境时仍须从**实际受测提交**构建；不要用固定 test 库的 B3 证据替代本目录构建与验收。

```powershell
Push-Location frontend
npm ci
npm run typecheck
npm run test
npm run build
Pop-Location
docker --context desktop-linux compose -f infra/demo/compose.yaml build app migrate
docker --context desktop-linux compose -f infra/demo/compose.yaml up -d --wait --wait-timeout 180 mysql
docker --context desktop-linux compose -f infra/demo/compose.yaml run --rm migrate up
docker --context desktop-linux compose -f infra/demo/compose.yaml exec -T mysql bash /opt/siyige/mysql-client.sh root --execute='source /opt/siyige/grant-app.sql'
docker --context desktop-linux compose -f infra/demo/compose.yaml up -d --wait --wait-timeout 90 app edge
docker --context desktop-linux compose -f infra/demo/compose.yaml exec -T edge nginx -t
```

逐条检查退出码；`migrate up` 只执行未执行的前向 SQL，服务启动不自动迁移/播种。数据库初始化只发生在新空卷，口令文件改变不会改已有账户。`grant-app.sql` 由 root 在这个专用隔离库显式执行；应用无 DDL 和 Goose 历史权限。依赖与镜像沿用仓库版本，无新增 Go/npm 产品依赖。

打开页面，注册后单独登录合成账号，按“选题→立场→四流派之一→创建→可选显式生成策略卡→四轮 SSE→自动总结→刷新→退出重登→历史重读”操作。流派/策略卡与 SSE 入口当前是否已验收，按 [TASKS](https://github.com/bingqilin456/DebateForge/blob/1a251bb5cc8c41074595fdad7a6ef721ce8fb9b7/docs/planning/TASKS.md#phase-3赛制流式破局亮点与质量攻坚) 核对，不在本页推断。总结/策略失败时先查询、再由用户显式按最新版本重试；分钟额度满时等待，不自动重复调用。具体按钮和失败处理见 [浏览器操作指南](https://github.com/bingqilin456/DebateForge/blob/1a251bb5cc8c41074595fdad7a6ef721ce8fb9b7/docs/guides/PHASE3_BROWSER_AND_EVAL_GUIDE.md)；注意该指南的创建入口描述以 `134b845` 为历史基线，`73bf1d0` 起只在辩题列表创建，主视图改为“开始新的练习”。Fake 不代表真实体验或真实质量评测通过；真实调用的实际结果见 [执行记录](https://github.com/bingqilin456/DebateForge/blob/1a251bb5cc8c41074595fdad7a6ef721ce8fb9b7/docs/acceptance/P3_REAL_MODEL_EXECUTION_2026-11-17.md)。

无人体验时可执行 `python infra/demo/probe.py`，先核对固定容器 `APP_ENV=demo` + `AI_MODE=fake`，再走 18081 的完整后端 HTTP 链路：四流派、分页/空列表/非法值、一策略+四轮增量 SSE+总结、重登/历史。它只新增合成记录并保留，不重启、不迁移、不重置，绝不替代 B 的生产解析器和浏览器专项。

## 停止

先通知同伴结束体验，再停止本项目，保留数据库和账本：

```powershell
docker --context desktop-linux compose -f infra/demo/compose.yaml stop edge app mysql
```

不提供 reset、删除 stop、删计数、清卷或自动补额命令。恢复使用同一数据卷、账本卷与批准配置。

## 真实模式的准备边界（本轮不可执行）

`compose.real.yaml` 仅为将来单独获准后的叠加配置：`AI_MODE=local-demo`；Go 只经 `trial-relay:8443` 出网，TLS 验证 `api.deepseek.com`；无裸适配器回退、重定向、SDK 二次请求或失败自动重试。默认 Compose 没有中继、外网网络和模型密钥。旧 T07 `deepseek` 单次试运行入口保持原规则。

负责人须批准以下所有值并冻结到私密 `approval.json`；仓库样例故意全零无效，不能拿来启用。下列代码允许范围是验证上界，不是批准额度。

| 参数 | 责任/要求 | 当前 |
| --- | --- | --- |
| id / 固定 SHA / 模型 | 本次授权编号、A/B 同一受测提交；固定适配器模型 `deepseek-flash`，调用前重新核实能力及价格 | 未批准 |
| users | A、B 或负责人指定的两个真实账户 ID，匿名登记，不把合成测试账号当授权 | 未批准 |
| start/end | UTC `Z` 时间，明确负责人在场窗口，最长 72 小时；每次出网前必须余留完整 45 秒预算 | 未批准 |
| max_calls | 全窗口收费尝试数，含失败/超时/未知；代码最多 1000，不代表可以使用 1000 次 | 未批准 |
| max_input_tokens / max_output_tokens | 全窗口输入/输出最坏预留上限 | 未批准 |
| per_call_input_tokens | 完整请求 JSON 的 UTF-8 字节数 + 1024 协议预留，不裁剪历史；最多 200000 | 未批准 |
| per_call_output_tokens | 每次实际 max_tokens，1024–8192 | 未批准 |
| 两个 *_micro_cny_per_million | 冻结的无缓存保守价格（每百万 Token 的微元人民币），必须独立核实并留据 | 未批准 |
| max_cost_micro_cny | 全窗口人民币最坏估算上限，1 元 = 1000000 微元；向上取整，不用实耗退回预留 | 未批准 |
| 独立余额/负责人/紧急停用人 | 专用服务端密钥、独立可消耗余额范围及余额观察；本地估算不等于供应商绝对封顶 | 未批准 |

六次成功是“一策略+四轮+总结”的单场下界；5 场至少 30 次，失败不能补调。现有 Gate 的 6 次/分钟、20 次/用户/UTC 日、每用户并发 1/全局 2 保持不变；账本额外持久限制真实出网，重启不恢复这些已预留额度。两个批准账号各打 3 场与 2 场（18 次与 12 次），均低于单日 20 次上限，5 场可在一个 UTC 日内完成。

将来批准后，由 A 在 Fake 停止且同伴离开环境时，用 UID 10001 写入账本卷 `approval.json`（0600），配置 `P3_DEMO_MODEL_KEY_FILE` 为服务端专用密钥的绝对路径，再显式叠加 real 配置。启动冻结 `manifest.json` 并生成 `boot.json`，此时仍拒绝调用。负责人核对预算/模式/窗口/余额后，将本次 boot_id 写入 `enable.json` 才能生成；重启产生新 boot_id，旧 enable 自动失效。不得换账本目录规避限制。真实环境的密钥、中继/TLS与网络专项仍需在获准后验证，本轮无真实出网结论。

紧急停用：由停止负责人在账本卷写入 `stop`；进程每 100ms 观察，在途请求会取消，出网前与结果结算均再次校验。可在容器内以应用用户执行 `umask 077; printf operator_stop > /var/lib/siyige/demo/stop`。然后停止 app 与 trial-relay；不得删除 stop 自动恢复。已经发往供应商的请求可能继续计费，最多两个在途且均已全额预留；若停止发生在费用包装已返回成功之后，业务提交可能已经完成，保留正式结果并按查询核对，不能假称回滚或退款。

账本先 O_EXCL 创建预留、同步文件/目录，再原子更新含累计次数和预留摘要的 head，全部成功后才出网；结果另写不可覆盖记录。单实例 flock，重启复核批准/manifest/head/全部预留和结果；尾部缺失、更新中断、配置变化、缺失/损坏、未完成记录、写失败、usage 未知/超界、异常退出均拒绝新真实调用并保留预留。失败/超时/取消/未知不记 0，不释放最坏成本。head 用于发现误删和中断，不对持有宿主机权限的主动篡改提供保证，禁止修改或替换账本卷。预留与业务提交是不同边界：数据库提交未知继续按既有轮次查询恢复，不能因此释放已可能收费的预留。

结果记录分三种 `outcome`，决定账本是否继续放行：`success` 为正常完成；`failed` 为**单次业务失败但用量已知且不超预留**（如模型输出不符合结构、供应商返回错误），费用已被预留完全覆盖，账本只标记该次、继续接受后续新调用，不自动重试；`halted` 为用量或控制面无法确认（usage 未知/超界、`stop`、批准或 manifest 变化、窗口失效、记录损坏），此时整个窗口停用，重启也不会自行恢复。已发放的 `failed` 与 `success` 都照常计入 `max_calls`、每日额度与费用上限。
