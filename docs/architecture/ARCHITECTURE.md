# 思弈阁系统架构（Neon 落地版）

## 1. 整体架构

系统采用前后端分离的**模块化单体**架构，克制依赖，不引入 Redis、消息队列、微服务或向量数据库：

```mermaid
flowchart LR
  Browser["Vue 3 + TypeScript + Neon UI"] -->|"同源 /api/ (HTTPS/Vite)"| Nginx["Nginx / Vite 代理"]
  Nginx -->|"HTTP + SSE (禁缓冲)"| Go["Go / Gin 模块化单体"]
  Go -->|"GORM + 参数化 SQL"| MySQL[("MySQL 8.4 (30 份前向迁移)")]
  Go -->|"Eino / OpenAI 兼容 HTTPS"| LLM["DeepSeek / GPT / 豆包 / 自定义模型 (BYOK 或 Fake)"]
```

- **前端（`frontend/`）**：Vue 3 + TypeScript + Arco Design + Vite。单页五视图（竞技场、辩题大厅、深度复盘、思辨道场、个人中心）+ 公开主页/公开复盘直链，所有接口调用统一经 `src/api/`。
- **后端（`backend/`）**：Go + Gin + GORM + Eino，按 `platform`、`auth`、`topic`、`debate`、`ai` 分层。Handler 管协议与鉴权，Service 管状态机与短事务，Repository 管持久化与并发一致性校验；模型调用全部在数据库事务之外完成。
- **独立迁移工具（`backend/tools/migrate/`）**：独立 Go module，使用 Goose 风格版本化前向迁移与会话锁；应用启动绝不自动迁移。

## 2. 数据库模型（30 份前向迁移，`00001`–`00031`，`00028` 未使用）

| 迁移范围 | 核心表与用途 |
| --- | --- |
| `00001`–`00010` | `users`、`auth_sessions`、`topics`、`debates`、`debate_turns`、`messages`、精确枚举约束与预设中文辩题种子 |
| `00011`–`00015` | `debate_summaries`（总结）、赛制模式字段、`debate_strategies`（赛前锦囊）、允许自定义辩题可空、`turn_annotations`（五类行内批注与 Unicode 码点锚点） |
| `00016`–`00019` | `debate_reviews`（复盘）、`debate_steps`/`debate_step_claims`（历史训练赛兼容）、训练分析与 `debate_repractices`（赛后修订重评多版本） |
| `00020`–`00022` | `user_model_settings`（BYOK 服务端加密密钥、别名、连通状态）与对局难度/练习局标记 |
| `00023`–`00026` | `neon_judges`（自定义裁判与公开可见性）、`neon_judge_models`（裁判席附加模型）、`neon_cup_ratings`（ELO、积分流水与思弈杯四阶进度）、`neon_verdicts`（多席裁决与五维评分） |
| `00027`, `00029`–`00031` | `neon_catalog`（自定义辩题/AI 辩手与开辩热度）、`neon_public_reports`（公开复盘快照与分享 UUID）、`neon_dojo_attempts`（道场答题与防重领奖）、`neon_profiles`（昵称、印章与重编码 JPEG 头像） |

## 3. 核心业务机制

- **共享认领与 SSE 流式**：普通提交（`POST /turns`）与流式提交（`POST /turns/stream`）复用同一认领内核——`client_request_id` 幂等、乐观锁 `attempt_version`、90 秒租约、并发配额与 60 秒请求预算；仅在最终数据库事务提交成功后发送 SSE `done` 事件，前端断流或刷新走只读查询恢复。
- **五类批注与原文锚点**：服务端校验 `strength`/`fallacy`/`evidence`/`ai_weakness`/`ai_threat` 及 `message_id + [start_cp, end_cp) + quote`，保证与已提交原文逐字对齐；无法定位时安全降级。
- **ELO 与杯赛事务幂等**：正式裁决结算 ELO 与杯赛下一阶解锁在同一事务内提交且每场仅记一次；思辨道场每题仅首次答对写入 `+5 ELO` 流水，并发提交不重复加分。
- **BYOK 密钥保护**：用户配置的大模型 API Key 仅在保存时经 HTTPS 传入服务端并加密落库，前端与日志永不回显明文；自定义服务地址受公开 HTTPS 域名校验，防止 SSRF。

## 4. 安全与部署边界

- 密码使用 Argon2id 哈希；登录态使用服务端 Session（数据库仅存 token 摘要）+ HttpOnly / SameSite=Lax Cookie；写接口强制校验 Origin 与 CSRF。
- 所有私有对局、重评、模型配置、私密辩题/辩手/裁判及撤回后的公开复盘对非所有者一律返回 `404`。
- 隔离环境约定：本地开发库 `127.0.0.1:13306/siyige_dev`、隔离集成测试库 `127.0.0.1:13307/siyige_test`（`SIYIGE_INTEGRATION=1` 强制校验固定目标防误连）。生产容器采用 Nginx + Go + MySQL 内部网络隔离，详情见 [deploy/README.md](../../deploy/README.md)。
