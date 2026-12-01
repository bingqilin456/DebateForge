# 思弈阁文档导航（Neon 落地版）

本目录已清空历史阶段（Phase 0–3、旧 V1/V2 草案与调研）过时文档，仅保留 **Neon 完整落地** 所需的权威文档。

## 权威来源与冲突处理

若文档之间有表述偏差，按以下优先级裁决：
1. **实际源码与接口契约**：后端路由/迁移、`frontend/src/api/`、[API.md](api/API.md)、[openapi.yaml](api/openapi.yaml)
2. **产品验收口径与原型**：[NEON_ACCEPTANCE_CHECKLIST.md](product/NEON_ACCEPTANCE_CHECKLIST.md)、[PRD.md](product/PRD.md)、原型 [siyige_debate_studio.html](../references/siyige_v2_complete_bundle/siyige_v2_complete_bundle/frontend/siyige_debate_studio.html)
3. **Neon 视觉与接线规范**：[DESIGN_SYSTEM.md](ui/DESIGN_SYSTEM.md)、[PAGE_SPEC.md](ui/PAGE_SPEC.md)、[COMPONENT_SPEC.md](ui/COMPONENT_SPEC.md)、[IMPLEMENTATION_MAP.md](ui/IMPLEMENTATION_MAP.md)
4. **排期与任务状态**：[TASKS.md](planning/TASKS.md)、[PLAN.md](planning/PLAN.md)

## 文档索引

### 协作与总览
- [根 README](../README.md) · 本地启动与常用测试命令
- [根 AGENTS](../AGENTS.md) · 协作规则、基线、红线与测试分级
- [backend/AGENTS.md](../backend/AGENTS.md) · 后端分层、模块与测试命令
- [frontend/AGENTS.md](../frontend/AGENTS.md) · 前端编码、视觉与测试命令
- [GLOSSARY.md](../GLOSSARY.md) · Neon 领域术语表

### 产品与视觉规范
- [docs/product/PRD.md](product/PRD.md) · Neon 落地版产品规格与功能边界
- [docs/product/NEON_ACCEPTANCE_CHECKLIST.md](product/NEON_ACCEPTANCE_CHECKLIST.md) · 46 项定稿验收清单（NEON-01～46）与 D1–D7 口径
- [docs/ui/DESIGN_SYSTEM.md](ui/DESIGN_SYSTEM.md) · Neon 色彩、字号、间距与滚动边界 Token
- [docs/ui/PAGE_SPEC.md](ui/PAGE_SPEC.md) · 五大视图的布局与断点规格
- [docs/ui/COMPONENT_SPEC.md](ui/COMPONENT_SPEC.md) · 核心组件交互与独立滚动规格
- [docs/ui/IMPLEMENTATION_MAP.md](ui/IMPLEMENTATION_MAP.md) · 原型 5 页与当前分支真实 API/组件的逐项接线映射
- [docs/ui/REPLICATION_PLAYBOOK.md](ui/REPLICATION_PLAYBOOK.md) · Neon 视觉复刻与视口核对手册

### 规划与任务
- [docs/planning/PLAN.md](planning/PLAN.md) · 两天内 Neon 全功能落地路线图
- [docs/planning/TASKS.md](planning/TASKS.md) · 任务拆解看板（N0–N4）、依赖关系与验收口径

### 架构、接口与决策
- [docs/architecture/ARCHITECTURE.md](architecture/ARCHITECTURE.md) · 系统架构、30 份迁移表结构与安全边界
- [docs/api/API.md](api/API.md) · 完整 HTTP / SSE 接口契约
- [docs/api/openapi.yaml](api/openapi.yaml) · OpenAPI 3.1 规范
- [docs/decisions/DECISIONS.md](decisions/DECISIONS.md) · 当前生效的关键产品与工程决策（D1–D7 与核心 ADR）

### 既有验收记录（基线参考）
- [NEON_FIRST_BATCH_ACCEPTANCE.md](acceptance/NEON_FIRST_BATCH_ACCEPTANCE.md) · 第一批（NEON-01～11）技术验证
- [NEON_SECOND_BATCH_ACCEPTANCE.md](acceptance/NEON_SECOND_BATCH_ACCEPTANCE.md) · 第二批（NEON-12～23）技术验证
- [NEON_THIRD_BATCH_ACCEPTANCE.md](acceptance/NEON_THIRD_BATCH_ACCEPTANCE.md) · 第三批（NEON-24～31、46）技术验证
- [NEON_FOURTH_BATCH_ACCEPTANCE.md](acceptance/NEON_FOURTH_BATCH_ACCEPTANCE.md) · 第四批（NEON-32～45）技术验证
- [RC1_DEEPSEEK_REAL_MODEL_ACCEPTANCE.md](release/RC1_DEEPSEEK_REAL_MODEL_ACCEPTANCE.md) · `codex/rc1-integration` DeepSeek 真实模型验收

### 基础设施与部署说明
- [backend/migrations/README.md](../backend/migrations/README.md) · 30 份前向迁移与隔离库保护
- [infra/mysql/README.md](../infra/mysql/README.md) · 本地开发库（13306）与隔离测试库（13307）
- [infra/demo/README.md](../infra/demo/README.md) · 本地 Demo 启动说明
- [deploy/README.md](../deploy/README.md) · 容器镜像与部署回退说明
