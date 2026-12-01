# backend/ 局部规则（Neon 落地版）

本文件补充 `backend/` 目录的实现与测试约定；总体目标、授权红线与全局不变量以根 [AGENTS.md](../AGENTS.md) 为准。

## 模块结构与分层

- Go + Gin + Eino + GORM + MySQL 模块化单体，按 `platform`、`auth`、`topic`、`debate`、`ai` 组织。
- `internal/debate/` 已承载 Neon 全量后端能力：
  - 对辩核心与流式：`handler.go`、`service.go`、`repository.go`、`stream.go`、`limits.go`、`reply_prefix.go`
  - 竞技场辅助（气势/交锋图谱/攻防锦囊/AI 代打/三段论）：`arena.go`
  - 五类行内批注与锚点：`annotation.go`、`annotation_repository.go`、`anchor.go`
  - 赛后修订重评：`repractice.go`、`training_repractice_*.go`
  - 多模型 AI 裁判团与五维裁决：`neon_judges.go`、`neon_verdict.go`
  - 思弈杯与 ELO 结算：`neon_cup.go`
  - 辩题/AI 辩手目录与公开热度：`neon_catalog.go`
  - 公开复盘与 Markdown 导出：`neon_share.go`
  - 思辨道场（答题/+5 ELO/历史出题/薄弱技法）：`neon_dojo.go`
  - 个人资料、ELO 曲线、排行榜与公开主页：`neon_profile.go`
  - 用户自带模型（BYOK 加密与测试连接）：`personal_model*.go`
- **分层铁律**：Handler 只做参数与鉴权校验；Service 编排规则、状态机与短事务边界；Repository 负责持久化与事务内一致性校验。模型调用必须在数据库事务外完成；`internal/ai/` 不持有数据库访问权。

## 必须保持的不变量

- `debates.mode` 是轮数上限唯一事实来源（对外创建默认 `standard_4`，保留历史 `quick_3`/`training_v2` 兼容）。
- 普通提交与 SSE 流式共用同一认领内核（`client_request_id`、`attempt_version`、90 秒租约、并发槽位）；`done` 仅在最终事务提交成功后发出。
- ELO 结算、道场首次答对 `+5 ELO` 与杯赛解锁均须在事务内幂等执行，防止并发重复加分。
- 私有资源（对局、重评、草稿、私密自定义辩题/辩手/裁判、已撤回分享）对非所有者一律返回 `404`。
- 已执行的 30 份迁移（`00001`–`00031`，`00028` 未使用）严禁修改；只允许新增前向迁移。服务启动绝不自动迁移或播种。

## 检查命令（在 `backend/` 下执行）

- 定向单测：`go test ./internal/debate -run 'TestNeon'`、`go vet ./...`
- 竞态检查（涉及并发、限额、积分结算或租约时必跑）：`go test -race ./internal/debate`
- 全量无收费回归（清除 `SIYIGE_INTEGRATION`、`SIYIGE_MIGRATION_TEST`，设 `AI_MODE=disabled`）：
  `go mod verify && go vet ./... && go test ./... && go build ./...`
- 迁移工具检查（独立 module `backend/tools/migrate/`）：
  `go mod verify && go vet ./... && go test ./... && go build ./...`
- 隔离 MySQL 集成测试（固定目标 `127.0.0.1:13307/siyige_test`，账户 `siyige_test_app`）：
  显式设置 `SIYIGE_INTEGRATION=1` 与 `APP_ENV=test` 后运行 `go test -count=1 -p 1 ./tests/integration/...`。
- 无收费联调服务使用 `AI_MODE=fake`（按需开 `V2_ANNOTATION_FAKE=1`、`V2_REVIEW_FAKE=1`）；真实付费模型调用须另获授权。
