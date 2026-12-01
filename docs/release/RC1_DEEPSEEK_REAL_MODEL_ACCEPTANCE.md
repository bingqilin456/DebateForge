# RC1 DeepSeek 真实模型验收报告

- 验收日期：2026-11-29（Asia/Shanghai）
- 分支：`codex/rc1-integration`
- 验收前业务基线：`0570d64`
- 验收环境：本机 Docker 独立项目 `rc1-real-20261129`
- 页面入口：`http://127.0.0.1:18081`
- 数据库：独立卷 `rc1-real-20261129_demo-data`
- 费用账本：独立卷 `rc1-real-20261129_demo-ledger`
- 生产 ECS：未连接，未修改，未部署

## 1. 结论

DeepSeek 真实模型在隔离 RC1 环境中通过以下链路：

- 低 Token 真实 SSE 冒烟。
- V1 自定义辩题的完整四轮标准辩论。
- 四轮正式发言及 AI 回复的 MySQL 持久化。
- 四轮真实原文批注生成及 MySQL 持久化。
- 结构化总结 JSON 生成、解析及 MySQL 持久化。
- 深度复盘页面读取同一会话的真实总结和批注。
- 12 个原文锚点的 Unicode 码点范围与引用字符串逐字一致。

本次真实运行共完成 9 次模型调用，按应用账本冻结费率估算费用为 **0.077682 元**。验收结束后已写入账本 `stop`，不会继续发起真实模型调用。

真实模型本轮实际返回了 `strength`、`fallacy`、`ai_weakness`、`ai_threat` 四类批注。接口、前端筛选器和服务端契约均支持第五类 `evidence`，但本轮模型没有选择该类，因此本次只能确认五类能力已接入，不能声明“真实模型本轮实际产出了全部五类”。

## 2. 配置与费用保护

真实调用仅使用项目现有密钥文件，密钥内容未写入代码、Git、日志、截图或本报告。

| 项目 | 验收值 |
| --- | --- |
| 运行模式 | `AI_MODE=local-demo` |
| Provider 路径 | DeepSeek OpenAI 兼容接口 |
| API 地址 | `https://api.deepseek.com` |
| 模型 | `deepseek-flash` |
| 单次输出上限 | 1024 Token |
| Key 加载 | 只读 Secret 挂载，经 `DEEPSEEK_API_KEY_FILE` 读取 |
| 账本用户数 | 1 |
| 最大调用数 | 10 |
| 最大输入预算 | 500000 Token |
| 最大输出预算 | 10240 Token |
| 费用硬上限 | 3000000 微元人民币，即 3 元 |
| 输入计费价 | 2 元/百万 Token |
| 输出计费价 | 8 元/百万 Token |
| 授权窗口 | 2026-11-29T13:00:00.4474933Z 至 2026-11-29T13:30:00.4474933Z |

应用只通过内部 `trial-relay` 访问供应方接口。Docker 默认地址池耗尽时，本次仅为隔离项目指定未占用的显式子网，没有停止、删除或复用其他项目网络。

原始工作区的 `backend/.env` 包含 `DEEPSEEK_API_KEY`，该文件由 `.gitignore` 的 `.env` 规则排除，未进入 Git。RC1 worktree 中没有 `backend/.env`。运行容器只读挂载独立 Secret 到 `/run/secrets/model_key`，再通过 `DEEPSEEK_API_KEY_FILE` 加载。`backend/.env` 本身没有挂载进应用容器。

## 3. 真实调用与 Token

### 3.1 调用清单

| 序号 | 阶段 | 模型 | 输入 Token | 输出 Token | 结果 |
| --- | --- | --- | ---: | ---: | --- |
| 1 | 第 1 轮 AI 回复 | `deepseek-flash` | 493 | 625 | 成功 |
| 2 | 第 1 轮批注 | `deepseek-flash` | 1976 | 425 | 成功 |
| 3 | 第 2 轮 AI 回复 | `deepseek-flash` | 1186 | 557 | 成功 |
| 4 | 第 2 轮批注 | `deepseek-flash` | 2733 | 421 | 成功 |
| 5 | 第 3 轮 AI 回复 | `deepseek-flash` | 1801 | 348 | 成功 |
| 6 | 第 3 轮批注 | `deepseek-flash` | 3262 | 575 | 成功 |
| 7 | 第 4 轮 AI 回复 | `deepseek-flash` | 2223 | 542 | 成功 |
| 8 | 第 4 轮批注 | `deepseek-flash` | 4024 | 470 | 成功 |
| 9 | 结构化总结 | `deepseek-flash` | 2955 | 584 | 成功 |

### 3.2 汇总

| 指标 | 实际值 |
| --- | ---: |
| 成功调用数 | 9 |
| 输入 Token | 20653 |
| 输出 Token | 4547 |
| 总 Token | 25200 |
| 估算费用 | 0.077682 元 |
| 距 3 元硬上限剩余 | 2.922318 元 |
| 是否触发 2.5 元暂停线 | 否 |
| 验收后账本状态 | 已写入 `stop` |

费用按应用审批中的冻结费率估算，不等同于供应商最终账单。供应商控制台的实际结算金额仍需后续核对。

## 4. SSE 验收

四次 V1 流式发言均返回 HTTP 200，事件结构均包含 `start`、多次 `delta` 和唯一的 `done`，没有流内 `error`。

| 轮次 | `start` | `delta` | `done` | `error` |
| --- | ---: | ---: | ---: | ---: |
| 第 1 轮 | 1 | 625 | 1 | 0 |
| 第 2 轮 | 1 | 557 | 1 | 0 |
| 第 3 轮 | 1 | 348 | 1 | 0 |
| 第 4 轮 | 1 | 542 | 1 | 0 |

`done` 之后通过会话详情确认正式消息已提交。SSE 增量仅用于临时展示，最终内容以数据库和详情接口为准。

## 5. 业务契约与持久化

### 5.1 会话与轮次

| 检查项 | 结果 |
| --- | --- |
| 会话状态 | `completed` |
| 完成轮数 | 4 |
| 轮次状态 | 四轮均为 `completed` |
| 轮次尝试版本 | 四轮均为 `attempt_version=1` |
| 持久化消息 | 共 8 条，每轮一条 user 与一条 assistant |
| 轮次 Prompt | `debate-custom-v1` |
| 轮次模型元数据 | `deepseek-flash` |

### 5.2 结构化总结

| 检查项 | 结果 |
| --- | --- |
| 状态 | `completed` |
| Schema | `1` |
| Prompt | `summary-custom-v1` |
| 模型元数据 | `deepseek-flash` |
| 论证优点 | 3 项 |
| 主要问题 | 3 项 |
| 改进建议 | 3 项 |
| JSON 解析 | 成功 |
| MySQL 持久化 | 成功 |

### 5.3 原文批注

| 检查项 | 结果 |
| --- | --- |
| 批注批次 | 4 |
| 关联轮次 | 第 1 至第 4 轮，逐轮对应 |
| 批次状态 | 四批均为 `completed` |
| 批注条目 | 每轮 3 条，共 12 条 |
| Prompt | `annotation-v4` |
| 模型元数据 | `deepseek-flash` |
| Unicode 锚点 | 12/12 按码点范围与 `quote` 逐字一致 |
| 无法定位锚点 | 0 |

本轮真实模型返回的类别分布如下。

| 类别 | 数量 |
| --- | ---: |
| `strength` | 1 |
| `fallacy` | 2 |
| `evidence` | 0 |
| `ai_weakness` | 6 |
| `ai_threat` | 3 |

第五类 `evidence` 的接口、校验、前端筛选器和展示路径仍由已有 Fake 集成验收覆盖。真实模型没有在本轮测试会话中选择该类，不能据此认定接口缺失，也不能据此宣称本轮真实输出覆盖全部五类。

## 6. 深度复盘页面

浏览器验证使用 `#review=1` 打开同一场真实会话。

- 页面展示四轮 user 与 assistant 原文。
- 页面展示真实结构化总结的三个栏目。
- 页面展示 12 个真实批注标记。
- 五个筛选按钮均存在，分别对应五类批注。
- 点击真实批注后，右侧检查器展示对应原文、诊断与进阶示范。
- 页面读取的是 MySQL 中保存的同一批总结与批注，没有使用静态演示结果。

本地证据截图：`.cache/rc1-real-20261129/report-real-1440x1000.png`

截图未包含密钥、Cookie、数据库口令或完整环境变量。

## 7. 数据库与权限验收

| 检查项 | 结果 |
| --- | --- |
| 空库完整迁移 | 已通过 |
| 现有隔离库重复执行 `migrate up` | `applied=0` |
| 应用账号业务表授权 | 26 张业务表已覆盖 |
| 应用账号 DDL 权限 | 无 `CREATE`、`ALTER`、`DROP` 或 `INDEX` 全局授权 |
| 迁移账号更新题库表 | 已补充最小范围 `UPDATE` 权限 |
| 数据库重启恢复 | 本报告未重新执行，留待 RC1 最终回归 |

### 7.1 迁移记录与 `00027`

- `goose_db_version` 中有 31 条 `is_applied=1` 记录，其中版本 0 是 Goose 基线记录。
- 迁移目录有 30 个 SQL 迁移文件，已全部显示为 `applied`。
- 版本号从 `00027` 直接进入 `00029`。`00028` 在现有发布历史中不存在，没有补造文件或记录。
- `00027_create_neon_catalog.sql` 的 SHA-256 为 `82fb42692771b62060c1f7db41ba7abb87903daa1794c1ad5c22955050a76827`。
- `00027` 工作区 Git blob、`HEAD` blob 和 `origin/main` blob 均为 `86015d81309dc1bdfeae0bf52c4c31b951cc25d4`，内容未被修改。
- 再次执行 `migrate up` 返回 `applied=0`。

### 7.2 数据库账号实际授权

迁移账号 `siyige_demo_migrator` 实际拥有：

- 全局 `USAGE`。
- `siyige_demo.*` 上的 `SELECT`、`INSERT`、`CREATE`、`REFERENCES`、`INDEX`、`ALTER`。
- 仅 `siyige_demo.topics` 上的 `UPDATE`，用于现有题库迁移。
- 未获得全局业务读写或 `DROP` 授权。

应用账号 `siyige_demo_app` 实际拥有：

- 全局 `USAGE`。
- 26 张业务表上的逐表 DML 授权。
- `auth_sessions`、`user_model_settings` 和 `neon_judge_models` 的有限 `DELETE` 权限。
- 无 `CREATE`、`ALTER`、`INDEX`、`REFERENCES` 或 `DROP` 权限。
- `topics` 只有读取权限。

### 7.3 Docker 网络隔离

| 网络 | Internal | 连接容器 |
| --- | --- | --- |
| `rc1-real-20261129-ingress` | 否 | Edge |
| `rc1-real-20261129_demo` | 是 | Edge、Go App、MySQL |
| `rc1-real-20261129_trial-relay` | 是 | Go App、Trial Relay |
| `rc1-real-20261129_trial-egress` | 否 | Trial Relay |

- 仅 Edge 发布宿主机端口，绑定到 `127.0.0.1:18081`。
- Go App、MySQL 和 Trial Relay 均未发布宿主机端口。
- MySQL 只位于内部 `demo` 网络。
- Go App 没有直接公网出口，真实 API 流量必须经过 Trial Relay。
- `GET /api/health/live` 和 `/api/health/ready` 经 Nginx 返回 200。
- 未登录访问 `/api/v1/topics` 返回 401，证明 Edge 已将 API 路由到 Go。
- 使用验收账号经 Edge 读取真实会话、总结和四批批注均返回 200。
- 此前四次 SSE 均经同一 Edge 入口返回 HTTP 200，真实模型账本产生 9 条成功结果。

相关权限修复已提交为 `0570d64 修复隔离演示数据库迁移与应用账号权限`。

## 8. 通过项与未通过项

### 8.1 Fake 已通过

Fake 链路此前已完成注册登录、四轮发言、SSE、五类批注、共享数据读取、双向定位和检查器联动。Fake 结果只作为隔离功能证据。

### 8.2 DeepSeek 真实模型已通过

- 真实 API 请求成功。
- SSE 增量和最终提交成功。
- 四轮正式对话持久化成功。
- 四批真实批注持久化成功。
- Unicode 锚点逐字校验成功。
- 结构化总结 JSON 解析与持久化成功。
- 深度复盘页面读取真实结果成功。

### 8.3 真实模型仍存在的问题

- 本轮真实输出未生成 `evidence` 类别。该现象符合模型输出可变的可能原因，但尚不能确定为供应商波动、Prompt 偏好或验证逻辑问题。
- 真实模型验收使用自定义辩题，预设题 Prompt 路线尚未在本轮单独调用。
- 真实模型会话只覆盖 V1，未覆盖 `training_v2`。

### 8.4 尚未验证

- 供应商控制台最终账单。
- ECS 生产环境或生产数据库。
- 数据库重启后的持久化恢复。
- 生产 Nginx、HTTPS、SSE 断线与备份恢复。
- 真实模型下的 `training_v2` 完整业务链路。
- 真实模型在不同内容分布下稳定产出全部五类批注。

## 9. 验收状态

**DeepSeek 真实模型本地隔离验收通过，存在五类实际输出覆盖范围的明确限制。**

该结论仅适用于本报告记录的 RC1 分支、独立 Docker 环境、独立 MySQL 数据卷和冻结的调用预算。它不代表生产环境已升级或已发布。
