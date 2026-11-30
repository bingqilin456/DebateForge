# 思弈阁 Neon 落地任务看板

唯一基线分支：`codex/neon-full-landing`（基于 `codex/rc1-integration` `1a251bb`）。
产品边界见 [PRD](../product/PRD.md)，验收标准见 [NEON_ACCEPTANCE_CHECKLIST](../product/NEON_ACCEPTANCE_CHECKLIST.md)，页面接线详情见 [IMPLEMENTATION_MAP](../ui/IMPLEMENTATION_MAP.md)。

## 总任务表

| 编号 | 任务名称 | 核心目标与交付范围 | 可写文件边界（防冲突） | 对应验收项 | 依赖 | 状态 |
| --- | --- | --- | --- | --- | --- | --- |
| **N0** | 基线文档净化与底盘核验 | 切出 `codex/neon-full-landing`，清理全部旧文档并重写 Neon 版文档；验证隔离 MySQL 30 份迁移、Go 单测与前端构建全绿。 | 文档、`frontend/index.html`、`deploy/grant-app.sql` / CI 核对 | 基线前置 | 无 | 完成（基线提交 `a0ce858`，迁移及幂等见既有第四批技术验证） |
| **N1** | 深度复盘页全量接线 | 保持现有 Neon 视觉，在 `ReportPage.vue` / `ReportView.vue` 接通：示例/本场切换（`NeonShowcase`）、综合裁决卡与 3 KPI、五维雷达（`NeonRadarChart`）、AI 裁判团（`JuryPanel`：官方+自定义裁判弹窗/公开撤回、1–3 席模型别名、单席重试）、本人每轮发言「修订并重评」（`RepracticePanel`）、公开复盘（12 秒弹窗+手动公开/撤回）与 Markdown 导出（`ReviewSharing`）；修复批注读取失败与空数据区分。 | `frontend/src/views/ReportPage.vue`、`ReportView.vue`、`ReportView.test.ts`、`components/debate/NeonShowcase.vue`、`NeonRadarChart.vue`、`JuryPanel.vue`、`RepracticePanel.vue`、`ReviewSharing.vue` | NEON-02, 09, 10, 11, 24–29, 35–38, 46 | N0 | 完成（`827fcb3`） |
| **N2** | 思辨道场 + 个人中心全量接线 | **思辨道场**：`DojoView.vue` 接通 `/api/v1/dojo`、`/dojo/answer`（持久化+首次答对 `+5 ELO` 联动顶栏）、`/dojo/history-quiz`、`/dojo/techniques`。<br>**个人中心**：`ProfileView.vue` 接通 `/api/v1/profile`（昵称/印章/图片头像编辑弹窗、段位/胜率/最高杯赛/薄弱点画像、ELO 成长曲线）、`/leaderboard`（可折叠 10 条分页 + 我的排名 + 打开他人 `PublicProfileView`）、本人历史记录对齐 10 条分页并直达复盘/继续对局；移除冗余未使用的旧 `NeonProfileView.vue`（整合进新版样式）。 | `frontend/src/views/DojoView.vue`、`DojoView.test.ts`、`ProfileView.vue`、`ProfileView.test.ts`、`PublicProfileView.vue`、`NeonProfileView.vue`、`components/ProfileAvatar.vue`、`ProfileStats.vue`、`shared/limits.ts` | NEON-39–45 | N0（可与 N1 并行） | 完成（`99328d5`） |
| **N3** | 竞技场 + 辩题大厅 + 顶栏细节对齐原型 | **竞技场**：清理 `FirstTurnPanel.vue` 底部重复的旧复盘/裁判折叠区（统一走深度复盘页）；补齐/核对「换辩题」「重开本局」、攻防锦囊重生成、开发者遥测面板展示。<br>**辩题大厅**：`TopicsView.vue` 将「自定义新辩题」「自定义 AI 辩手」收口为原型风格 Modal 弹窗；主界面收口为原型四轮+思弈杯（不暴露原型外多余赛制选项，保留后端兼容）。<br>**顶栏与模型设置**：`App.vue` + `ModelSettings.vue` 对齐顶栏模型状态圆点/别名文案、示例直达入口与移动菜单交互。 | `frontend/src/App.vue`、`App.test.ts`、`components/debate/FirstTurnPanel.vue`、`ArenaProgress.vue`、`views/TopicsView.vue`、`TopicsView.test.ts`、`views/ModelSettings.vue`、`components/debate/NeonCatalogEditor.vue` | NEON-01, 03–08, 12–23, 30–34 | N1, N2 | 完成（`9d0071f`） |
| **N4** | 全站集成回归与 Neon 46 项验收 | 清理竞技场空态文案，补齐回归测试，在隔离 MySQL 与 Fake 环境用同一 Chromium 规格验收五页。 | 前端、小范围后端修复、验收清单 | NEON-01–46 全部 | N1, N2, N3 | 完成精简本地回归（详见下方记录） |

## N4 回归记录（2026-11-30）

- 后端在 `backend/` 运行 `go vet ./...`、`go test ./internal/debate/...`、`go build ./...`，全部通过。道场修复另做单包构建、道场单测和隔离专项 `TestNeonDojoAwardsOnlyFirstCorrectAnswer`，验证 Neon 漏洞批注能直接出题。
- 前端一次性运行 `npm run typecheck`、`npm run test`、`npm run build`。类型检查与构建通过。全量 Vitest 初跑 531 条通过、20 条失败，涉及已移除的旧建题入口、10 条历史分页以及沙箱回环 HTTP。修订对应测试并用可访问回环的环境复测，`TopicsCustomTopic.test.ts`、`StyleCreation.test.ts`、`api/client.test.ts` 均通过。印章限制另通过 `ProfileView.test.ts` 和浏览器复验。
- 使用 `frontend/e2e/neon-live.spec.ts` 中「N4 五页 Fake 联调」规格，最终 1 条通过、7 步全部通过。使用隔离 MySQL、Fake 和 Chromium，排行榜预置合成账号，历史由对局接口生成 11 条。业务细项和未覆盖项见 [NEON_ACCEPTANCE_CHECKLIST](../product/NEON_ACCEPTANCE_CHECKLIST.md)。
- 正式 ELO 和杯赛晋级、真实供应商连接及生成质量需另行验收。麦克风本轮未验证。N0 的空库迁移与幂等沿用 [既有第四批技术记录](../acceptance/NEON_FOURTH_BATCH_ACCEPTANCE.md#同步-main-后的回归)。

## 约束提醒

- **并行防冲突**：N1 与 N2 涉及的前端视图完全不重叠，可同时分派；共享路由 `App.vue` 与导航收口统一归 N3 处理。
- **后端优先复用**：所有 Neon API 均已在 `backend/internal/debate/` 实现；仅当联调发现真实接口 Bug 或缺字段时才按最小改动修正后端并补测试。
- **严禁做原型外功能**：不得新增原型 HTML 中不存在的页面、模块或配置项。
