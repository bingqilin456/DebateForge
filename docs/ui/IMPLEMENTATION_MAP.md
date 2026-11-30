# DebateForge Neon 原型与源码接线映射

本文件基于统一基线 `codex/neon-full-landing`（源自 `codex/rc1-integration` `1a251bb`）核对，把原型 [siyige_debate_studio.html](../../references/siyige_v2_complete_bundle/siyige_v2_complete_bundle/frontend/siyige_debate_studio.html) 的每一块区域精确映射到当前仓库已存在的**后端接口、前端 API 客户端、业务组件与当前接线状态**。

视觉数值（颜色、字号、圆角、独立滚动高度）以 [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md)、[PAGE_SPEC.md](PAGE_SPEC.md) 和 [COMPONENT_SPEC.md](COMPONENT_SPEC.md) 为准。

状态图例：`✅ 已接通` ｜ `🔌 后端与组件现成、新版页面待接回` ｜ `🔧 局部交互/样式对齐原型`

---

## 1. 全局顶栏与弹窗（`App.vue`）

| 原型位置 | 后端 API | 前端已有模块 | 当前状态与改动点 |
| --- | --- | --- | --- |
| 顶栏导航、移动抽屉、认证 | `/api/v1/auth/*` | `App.vue`、`auth/state.ts`、`LoginForm.vue`、`RegisterForm.vue`、`ProfileAvatar.vue` | ✅ 已接通 |
| ELO 积分徽章 | `GET /api/v1/cup` | `api/cup.ts`（`App.vue` `refreshCup`） | ✅ 已接通（需确保道场答对与复盘裁决结算后都触发刷新） |
| 音效开关 | 无（纯浏览器） | `debate/arenaSound.ts` | ✅ 已接通 |
| 「接入真实模型」弹窗 | `GET/POST /api/v1/settings/model*`、`GET/POST /api/v1/judges/models*` | `views/ModelSettings.vue`、`api/personalModel.ts`、`api/jury.ts` | 🔧 弹窗已通；顶栏按钮补齐状态圆点（绿/黄）与当前模型状态文案 |
| 「看完整复盘示例」 | 无（内置样本） | `components/debate/NeonShowcase.vue` | 🔌 顶栏已跳 `#review`，需在 `ReportPage.vue` 接回 `NeonShowcase.vue` |

---

## 2. 辩论竞技场（`view-arena` → `FirstTurnPanel.vue`）

| 原型位置 | 后端 API | 前端已有模块 | 当前状态与改动点 |
| --- | --- | --- | --- |
| 赛况头卡、四轮步进器、计时器 | `GET /api/v1/debates/:id` | `FirstTurnPanel.vue`、`debate/firstTurn.ts` | ✅ 已接通；🔧 核对「换辩题」「重开本局」按钮一键重开同配置新局 |
| 实时正反方气势条 | `GET /api/v1/debates/:id/arena` | `debate/arena.ts`（`useArena`） | ✅ 已接通 |
| 四轮 SSE 对辩、回到底部、停止/重试/恢复 | `POST /debates/:id/turns(/stream)`、`/retry` | `api/debate.ts`、`api/sse.ts`、`debate/firstTurn.ts` | ✅ 已接通 |
| 辅助工具栏（AI 代打、三段论框架弹窗、预设高分/漏洞、语音） | `POST /api/v1/debates/:id/arena` | `debate/arena.ts`、`debate/arenaVoice.ts` | ✅ 已接通 |
| 右栏 · AI 教练（五类批注、索引、可折叠攻防锦囊） | `GET /debates/:id/annotations`、`/arena` | `AnnotatedText.vue`、`AnnotationPanel.vue`、`api/annotations.ts` | ✅ 已接通；🔧 核对锦囊「AI 重新生成」按钮与填入草稿 |
| 右栏 · 交锋图谱 | `GET /api/v1/debates/:id/arena` | `FirstTurnPanel.vue` + `locateArenaMessage` | ✅ 已接通 |
| 右栏 · AI 进度 + 开发者遥测 | SSE 流式实时测量 + 状态 | `ArenaProgress.vue`、`FirstTurnPanel.vue` | ✅ 已接通；🔧 核对展开后展示 tok/s、TTFT、链路与日志 |
| 完赛横幅与收口 | `GET /api/v1/debates/:id` | `FirstTurnPanel.vue` | 🔧 清理竞技场底部重复挂载的 `JuryPanel`/`ReviewPanel`/`RepracticePanel`/`ReviewSharing`，统一收拢到深度复盘页 |

---

## 3. 辩题与杯赛大厅（`view-lobby` → `TopicsView.vue`）

| 原型位置 | 后端 API | 前端已有模块 | 当前状态与改动点 |
| --- | --- | --- | --- |
| 思弈杯四阶卡片 + 按 ELO 智能匹配 | `GET /api/v1/cup` | `api/cup.ts`、`TopicsView.vue` | ✅ 已接通 |
| 官方与社区 AI 辩手选择 + 持方切换 | `GET /api/v1/neon-catalog/opponents` | `api/neonCatalog.ts`、`TopicsView.vue` | ✅ 已接通 |
| 热门榜 / 四大领域筛选 + 开赛 | `GET /api/v1/neon-catalog/topics`、`POST /api/v1/debates` | `api/neonCatalog.ts`、`api/debate.ts` | ✅ 已接通 |
| 公开辩题「往期公开复盘」弹窗 | `GET /api/v1/public/reports`、`/:share_id` | `TopicPublicReports.vue`、`PublicReportView.vue`、`api/publicReports.ts` | ✅ 已接通 |
| 自定义新辩题 & 自定义 AI 辩手 | `POST /api/v1/neon-catalog/{topics,opponents}*` | `NeonCatalogEditor.vue`、`TopicsView.vue` | 🔧 收口为原型风格 Modal 弹窗；主界面聚焦原型四轮+杯赛，隐藏原型外的多余赛制选项 |

---

## 4. 深度复盘（`view-report` → `ReportPage.vue` + `ReportView.vue`）—— 任务 N1

| 原型位置 | 后端 API | 前端已有模块 | 当前状态与改动点 |
| --- | --- | --- | --- |
| 顶部来源标签 + 切换「当前对局 / 完整示例」 | 无（示例）/ `GET /api/v1/debates/:id` | `NeonShowcase.vue`、`ReportPage.vue` | 🔌 接回示例模式与切换逻辑；无对局或未登录访问 `#review` 默认展示完整示例 |
| 公开复盘到热门榜 + 12 秒询问弹窗 + 撤回 + 导出 Markdown | `GET/POST /api/v1/debates/:id/sharing`、`GET .../markdown` | `ReviewSharing.vue`、`api/publicReports.ts` | 🔌 接通按钮、12 秒计时弹窗（仅本人完赛未处理场次触发一次）与 UTF-8 Markdown 下载 |
| AI 裁判团综合裁决卡（总分/胜负/`+ELO`/3 KPI） | `GET /api/v1/debates/:id/verdict`、`GET .../summary` | `api/jury.ts`、`SummaryPanel.vue` | 🔌 用真实裁决与批注统计替换占位符；裁决完成后通知顶栏刷新 ELO |
| 五维思辨能力雷达图 | `GET /api/v1/debates/:id/verdict` | `NeonRadarChart.vue` | 🔌 替换静态虚线占位框为真实五维双曲线雷达图 |
| AI 裁判团面板（裁判池多选 1–3 席、自定义裁判弹窗与公开撤回、每席模型别名、裁决与单席重试） | `GET/POST /api/v1/judges*`、`POST /debates/:id/verdict(/seats/:seat/retry)` | `JuryPanel.vue`、`api/jury.ts` | 🔌 按新版 Neon 卡片样式接入全部裁判池、自定义裁判弹窗、席位模型下拉与单席重试 |
| 四轮全文五类批注 + 右侧逐句诊断与大师改写 | `GET /api/v1/debates/:id/annotations` | `ReportAnnotationText.vue`、`ReportView.vue` | ✅ 已接通；🔧 区分“批注读取失败”与“正常空批注”，提供重试 |
| 本人发言「修订并重评」 | `GET/POST /api/v1/debates/:id/repractice*` | `RepracticePanel.vue`、`api/repractice.ts` | 🔌 启用每条本人发言的「修订并重评」按钮并接入版本对照、评分理由与刷新恢复 |

---

## 5. 思辨道场（`view-dojo` → `DojoView.vue`）—— 任务 N2

| 原型位置 | 后端 API | 前端已有模块 | 当前状态与改动点 |
| --- | --- | --- | --- |
| 30 秒排雷实战（6 题、环形计时、即判、连胜、首次答对 `+5 ELO`） | `GET /api/v1/dojo`、`POST /api/v1/dojo/answer` | `api/dojo.ts`、`DojoView.vue` | 🔌 保留新版 Neon 视觉与环形计时，把题源与答题提交切回 `createDojoApi`，奖励后触发 `@rating-changed` 刷新顶栏 ELO |
| 「AI 按历史对局出题」 | `POST /api/v1/dojo/history-quiz` | `api/dojo.ts` | 🔌 解除 disabled，接通加载态、真实历史漏洞题目与无历史回退提示 |
| 核心技法库 + 「AI 总结我的薄弱技法」 | `POST /api/v1/dojo/techniques` | `api/dojo.ts` | 🔌 解除 disabled，接通个性化薄弱技法横幅与本人历史原话引用 |

---

## 6. 个人中心（`view-profile` → `ProfileView.vue`）—— 任务 N2

| 原型位置 | 后端 API | 前端已有模块 | 当前状态与改动点 |
| --- | --- | --- | --- |
| 辩手身份卡（昵称/头像/段位/胜率/ELO/最高杯赛/薄弱点画像） | `GET /api/v1/profile` | `api/profile.ts`、`ProfileAvatar.vue`、`ProfileStats.vue`、`NeonProfileView.vue`（参考实现） | 🔌 在新版 `ProfileView.vue` 样式内接入真实档案与薄弱点标签 |
| 「改昵称/头像」弹窗（印章文字 + 上传图片） | `POST /api/v1/profile` | `api/profile.ts`、`ProfileAvatar.vue` | 🔌 解除 disabled，接入 Modal 弹窗并同步更新顶栏身份显示 |
| ELO 思辨成长曲线 | `GET /api/v1/profile`（`elo_history`） | `NeonProfileView.vue`（已有折线绘制逻辑） | 🔌 替换虚线占位为真实 ELO 趋势折线图 |
| 可折叠「全站 ELO 排行榜」（10 条分页 + 我的排名 + 公开主页） | `GET /api/v1/leaderboard`、`GET /api/v1/public/profiles/:user_id` | `api/profile.ts`、`PublicProfileView.vue` | 🔌 接通真实 10 条分页榜单、本人排名徽章，点击辩手打开公开主页观摩复盘 |
| 历史辩论记录（10 条分页 + 回看复盘/继续对局） | `GET /api/v1/debates?page=&page_size=10` | `api/debate.ts`、`ProfileView.vue` | 🔧 将每页条数对齐为 10，支持完赛场直接进入深度复盘、未完场进入竞技场 |
