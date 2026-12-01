# frontend/ 局部规则（Neon 落地版）

本文件补充 `frontend/` 目录的实现、视觉与测试约定；总体目标与安全底线以根 [AGENTS.md](../AGENTS.md) 为准。

## 技术栈与视觉基准

- Vue 3 + TypeScript + Arco Design + Vite，使用 `<script setup lang="ts">` 与 Composition API；统一使用 `npm` 与 `package-lock.json`。
- **视觉基准**：严格保持现有 Neon 视觉风格（纸色底 `#F7F6F2`、表面白 `#FFFFFF`、印章红 `#C93B2B`、正蓝 `#1D4ED8`、金 `#B48A3E`、翠 `#0F766E`、五类批注颜色与独立滚动边界），参数以 [DESIGN_SYSTEM.md](../docs/ui/DESIGN_SYSTEM.md)、[PAGE_SPEC.md](../docs/ui/PAGE_SPEC.md)、[COMPONENT_SPEC.md](../docs/ui/COMPONENT_SPEC.md) 和原型 HTML 为准。
- **接线优先**：`src/api/` 下已提供全部 Neon 接口客户端（`arena`、`annotations`、`cup`、`dojo`、`jury`、`neonCatalog`、`personalModel`、`profile`、`publicReports`、`repractice`、`review` 等）。在现有 Neon 视觉页面上接通这些真实接口与组件，不要破坏已验收的视觉布局，也不要留着“待接入”假占位。

## 编码不变量

- 所有 HTTP 请求统一通过 `src/api/` 封装，不在组件里散落裸 `fetch`；契约类型集中在 `src/types/api.ts` 与各 API 模块。
- 严禁使用 `v-html` 渲染用户输入或模型输出；严禁在 `localStorage` / `sessionStorage` 保存模型密钥或凭据。
- 不硬编码轮数（使用会话 `total_rounds`）；ID 一律按 `string` 处理；UTC 时间展示时转为本地时间。
- 仅做原型 [siyige_debate_studio.html](../references/siyige_v2_complete_bundle/siyige_v2_complete_bundle/frontend/siyige_debate_studio.html) 中已设计的功能，不把原型之外的冗余入口暴露到主界面。

## 检查命令（在 `frontend/` 下执行）

- 定向单测：`npm run test -- src/views/ReportView.test.ts`
- 类型检查与构建：`npm run typecheck`、`npm run build`
- 全量单测：`npm run test`
- 浏览器测试（三套脚本不可互相替代）：
  - `npm run test:e2e`：前端开发服务 + 用例内 Mock（CI 默认回归）
  - `npm run test:e2e:live`：需先启动连接隔离库 `siyige_test` 且 `AI_MODE=fake` 的 Go 后端，并设 `SIYIGE_BROWSER_LIVE=1`
  - 单文件调试：`npx playwright test e2e/neon-live.spec.ts`
