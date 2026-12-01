# 思弈阁 / DebateForge 协作规则（Neon 落地版）

本项目是 AI 中文辩论训练与逻辑复盘系统 **思弈阁（DebateForge）**。当前唯一目标：**在保持现有 Neon 视觉风格的前提下，将原型 [siyige_debate_studio.html](references/siyige_v2_complete_bundle/siyige_v2_complete_bundle/frontend/siyige_debate_studio.html) 演示的全部功能完整落地到真实前后端，不多做一个原型之外的功能。**

## 唯一开发基线与范围

- **唯一代码基线**：基于 `codex/rc1-integration` 切出的 `codex/neon-full-landing` 分支（已包含 30 份 MySQL 迁移 `00001`–`00031`、Neon 四批后端接口与新版 Neon 五页视觉壳）。禁止回到旧的 `codex/v2-04-annotations-neon-adapter` 分支开发。
- **产品边界**：严格以 [PRD（Neon 落地版）](docs/product/PRD.md)、[Neon 定稿验收清单（NEON-01～46）](docs/product/NEON_ACCEPTANCE_CHECKLIST.md) 与 [Neon 视觉规范](docs/ui/DESIGN_SYSTEM.md) 为准。不做原型之外的新功能，也不把未接入的后端能力伪装成已上线。
- **任务追踪**：当前两天落地拆解与状态统一由 [TASKS](docs/planning/TASKS.md) 维护，节奏见 [PLAN](docs/planning/PLAN.md)，页面与现有 API 接线映射见 [IMPLEMENTATION_MAP](docs/ui/IMPLEMENTATION_MAP.md)。

## 任务执行原则

- **同一任务连续交付**：在授权范围内自主完成代码修改、排错、受影响范围自测与交付，不中途反复询问可逆技术细节。遇到会改变目标、验收口径或触及高风险红线的事项时，跳过受阻局部、完成其余独立工作，并在交付时集中说明。
- **优先接线而非重写**：后端 30 份迁移和 Neon 全套接口已基本就绪，前端也已存在 `api/*` 客户端与业务子组件。优先把现有接口和逻辑接入新版 Neon 视觉页面，不另起炉灶、不做过度抽象。
- **先读局部规则**：改后端先读 [backend/AGENTS.md](backend/AGENTS.md)，改前端先读 [frontend/AGENTS.md](frontend/AGENTS.md)。

## 授权边界：默认放行与红线清单

**默认放行（直接执行，无需请示）**：
- 在本轮任务范围内创建功能分支（前缀 `codex/`）、建立独立 Worktree、读写代码与文档、操作隔离测试库（`127.0.0.1:13307/siyige_test`）及运行本地测试与构建。保留用户已有未提交修改，不混入无关改动。
- 负责人在同一指令中明确授予的 Git Commit、Push、PR 创建/更新操作，条件满足后一气呵成执行。

**高风险红线（须取得当轮明确授权）**：
1. 合并 `main`/`develop`、强制推送、Reset、重写共享历史、删除远程分支及线上部署。
2. 生产数据库写入、迁移或恢复（隔离测试库除外）。
3. 真实付费模型调用（须明确模型、范围与费用上限，失败或超时不得自行重试）。
4. 破坏性批量删除、删库或购买资源；Windows 文件操作前须核实绝对路径。

## 全局契约不变量

- **赛制与轮次**：对外统一为 Neon 单场四轮制（`standard_4`：立论、攻辩、自由交锋、结辩）与思弈杯四阶晋级（初赛、复赛、半决赛、决赛）。后端仍以 `debates.mode` 为轮数上限唯一事实来源，保留 `quick_3` / `training_v2` 历史兼容，禁止在代码中硬编码轮数常量。
- **流式与认领**：`POST /turns/stream` 与 `POST /turns` 共用同一认领内核（`client_request_id` 幂等、`attempt_version`、90 秒租约、并发配额），仅在最终事务提交成功后发送 `done`。
- **五类批注契约**：统一使用 Neon 五类（`strength`、`fallacy`、`evidence`、`ai_weakness`、`ai_threat`）与 Unicode 码点原文锚点（`message_id`、`start_cp`、`end_cp`、`quote`）；旧类仅保留读取兼容。
- **计分与公开规则（D1–D7）**：仅完赛且非演示兜底的对局结算一次 ELO（平局 0 分）；道场每题仅首次答对奖励 `+5 ELO`；修订重评不影响原局胜负与 ELO；所有自定义内容和复盘默认私密，显式确认后公开，撤回后公开直链立即返回 404。
- **命名与环境**：表与 JSON 字段使用 `snake_case`，Go 用惯用命名，Vue 组件用 `PascalCase`；API 时间统一 UTC，ID 在 JSON 中为字符串。本地默认 `127.0.0.1:8080` / `5173`，Vite 代理 `/api/`，健康端点为 `GET /api/health/live` 与 `GET /api/health/ready`。
- **架构克制**：不引入 Redis、消息队列、微服务、Kubernetes、向量数据库或复杂 Agent 编排。

## 安全底线

- 严禁将密码、Cookie、API Key、数据库凭据、私钥或个人敏感信息写入仓库、日志、截图或前端持久存储。用户自带模型 Key（BYOK）仅在服务端加密存储，前端只展示用户自定义别名。
- `references/` 仅供本地对照参考，不入库、不修改原文件。
- 密码采用 Argon2id，登录使用服务端 Session 与安全 Cookie；所有读写接口严格校验当前用户所有权，跨用户私有资源一律 404。
- 写操作必须有 Origin 与 CSRF 防护；前端禁止使用 `v-html` 渲染用户输入或模型输出；SQL 严格参数化；对外仅返回受控错误码，不泄露堆栈或供应商原始响应。
- 已执行的 SQL 迁移不可修改，修正只允许新增前向迁移；服务启动不自动迁移或播种。

## 本地验证分级

| 等级 | 适用改动 | 必跑验证 |
| --- | --- | --- |
| L0 | 纯样式或文案 | 检查受影响页面、桌面/移动端视口无横向溢出。 |
| L1 | 普通前端组件或页面接线 | 定向 Vitest 单测 + `npm run typecheck` + `npm run build`。 |
| L2 | 业务逻辑、接口契约、迁移或状态流转 | 相关 Go/Vue 单测、隔离 MySQL 集成测试（涉及并发加 `-race`）、类型检查、构建及 Fake 浏览器联调。 |
| L3 | 两天落地总验收或发布 | 全量 Go/前端单测与构建、隔离 MySQL 30 份迁移与双账号隔离、Playwright 全站回归，以及获准后的低费用真实模型冒烟。 |

## 文档导航

所有有效文档索引见 [docs/README.md](docs/README.md)。只维护该索引列出的精简文档，不再堆砌临时计划或重复报告。

<!-- CODEGRAPH_START -->
## CodeGraph

仓库根目录存在 `.codegraph/` 时，理解或定位代码先用 MCP `codegraph_explore` 或 `codegraph explore "符号名或问题"`，再按需读取文件；索引不可用或过期时说明原因并直接读源码。
<!-- CODEGRAPH_END -->
