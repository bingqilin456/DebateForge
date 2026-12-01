# 思弈阁两天 Neon 全功能落地计划

制定日期：2026-11-30。唯一目标：**在两天内基于 `codex/rc1-integration` 基线，保持现有 Neon 视觉风格，将原型 [siyige_debate_studio.html](../../references/siyige_v2_complete_bundle/siyige_v2_complete_bundle/frontend/siyige_debate_studio.html) 演示的全部功能完整接通并验收通过，不多做一个原型之外的功能。**

## 1. 当前起点评估

- **统一基线分支**：`codex/neon-full-landing`（从 `codex/rc1-integration` `1a251bb` 切出）。
- **已有资产（约 75% 已就绪）**：
  - 后端 30 份 MySQL 迁移（`00001`–`00031`）与全部 Neon API（竞技场辅助、五类批注、修订重评、裁判团与五维裁决、ELO 与思弈杯、BYOK、自定义辩题/辩手与热度、公开分享与 Markdown 导出、道场、个人资料与排行榜）均已实现并有自动化测试。
  - 前端 `src/api/*` 全部客户端与核心业务子组件（`NeonShowcase`、`NeonRadarChart`、`JuryPanel`、`RepracticePanel`、`ReviewSharing`、`ModelSettings`、`NeonProfileView`、`PublicProfileView`、`PublicReportView`、`TopicPublicReports`、`NeonCatalogEditor`）均已存在。
  - 顶栏、竞技场、辩题大厅主体逻辑已接通，新版 Neon 五页视觉样式已就位。
- **主要缺口（两天攻坚重点）**：
  1. **深度复盘（`ReportPage.vue` / `ReportView.vue`）**：新版视觉替换后，示例切换、五维雷达、AI 裁判团、修订重评、公开/12 秒提示/撤回、Markdown 导出处于断线占位状态，需要全面接通。
  2. **思辨道场（`DojoView.vue`）**：新版视觉替换后退化为纯本地假数据，需要重新接通 `/api/v1/dojo*`（答题持久化/+5 ELO、AI 历史出题、AI 薄弱技法）。
  3. **个人中心（`ProfileView.vue`）**：新版视觉替换后仅保留了历史列表，需要重新接通 `/api/v1/profile`、`/leaderboard`、`/public/profiles/:id`（头像昵称编辑弹窗、ELO 曲线、薄弱点画像、10 条分页排行榜与公开主页、10 条分页历史）。
  4. **竞技场、大厅与顶栏收口**：竞技场清理底部冗余复盘区并核对「重开本局/换辩题」与遥测；大厅将自定义辩题/辩手收口为弹窗 Modal 并隐藏原型外多余赛制入口；顶栏对齐模型状态灯与示例直达。

## 2. 两天排期与并行节奏

| 时间窗 | 任务包 | 核心产出 | 并行关系 |
| --- | --- | --- | --- |
| Day 1 上午 | **N0 · 基线确认与底盘核验** | 确认 `codex/neon-full-landing` 上 30 份迁移、Go 单测、前端构建全绿；清理或对齐 CI/授权细节。 | 前置闸口 |
| Day 1 下午–晚上 | **N1 · 深度复盘页全量接线** | 在现有 Neon 视觉下接通示例切换、裁决 KPI、五维雷达、AI 裁判团（含自定义裁判与单席重试）、修订重评、12 秒公开询问/撤回与 Markdown 导出。 | 可与 N2 并行（文件互不重叠） |
| Day 1 晚上–Day 2 上午 | **N2 · 思辨道场 + 个人中心全量接线** | 接通 `DojoView.vue` 真实答题/+5 ELO/AI 历史出题/薄弱技法；接通 `ProfileView.vue` 资料编辑弹窗、ELO 曲线、薄弱点画像、10 条分页排行榜+公开主页、10 条分页历史。 | 可与 N1 并行（文件互不重叠） |
| Day 2 上午–下午 | **N3 · 竞技场 + 大厅 + 顶栏细节收口** | 对齐原型弹窗与按钮行为：竞技场重开/换题与清理底部重复复盘、大厅自定义 Modal 与收口原型外赛制、顶栏模型状态灯与示例切换。 | 依赖 N1/N2 接口与路由口径稳定 |
| Day 2 下午–晚上 | **N4 · 全站集成回归与 NEON-01～46 验收** | 隔离 MySQL + Fake 跑通全部后端集成、前端单测、Playwright 端到端（双账号隔离/公开撤回/视口检查），获准后执行一次低费用真实模型冒烟。 | 最终合龙 |

## 3. 完成标准（Exit Criteria）

1. 原型 [siyige_debate_studio.html](../../references/siyige_v2_complete_bundle/siyige_v2_complete_bundle/frontend/siyige_debate_studio.html) 中五个视图与全部弹窗控件均已接通真实接口并可操作，页面无残留的“待接入”禁用占位。
2. 保持现有 Neon 视觉风格，桌面（1440px / 1024px）与手机（390px）视口均无横向溢出与布局错乱。
3. 后端 `go vet`/`go test`/`go build`、隔离 MySQL 集成测试、前端 `typecheck`/`test`/`build` 与 Playwright 全站 E2E 全部通过。
4. [NEON_ACCEPTANCE_CHECKLIST.md](../product/NEON_ACCEPTANCE_CHECKLIST.md) 的 46 项检查完成登记。
