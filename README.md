# 思弈阁 · DebateForge

**思弈阁（DebateForge）** 是基于 Go（Gin + Eino + GORM + MySQL）与 Vue 3（TypeScript + Vite）的 AI 中文辩论训练与逻辑复盘平台。

当前开发目标是在保留现有 **Neon 视觉风格** 的基础上，将原型 [siyige_debate_studio.html](references/siyige_v2_complete_bundle/siyige_v2_complete_bundle/frontend/siyige_debate_studio.html) 设计的五个完整视图与全部交互功能 100% 接通落地，不多做原型之外的功能。

## 原型的五大核心视图

1. **辩论竞技场（Arena）**：四轮标准赛制（立论→攻辩→自由交锋→结辩）、SSE 流式交锋、02:00 计时器、实时气势拔河条、AI 队友代打 / 三段论框架 / 预设辩词 / 语音输入，以及右栏三页签（AI 教练五类行内批注与攻防锦囊、交锋图谱、AI 进度与开发者遥测）。
2. **辩题与杯赛大厅（Lobby）**：思弈杯四阶模拟晋级（初赛→决赛）、按 ELO 智能匹配难度、官方与自定义 AI 辩手流派、热门榜与四大领域辩题筛选、自定义公开/私密辩题，以及辩题往期公开复盘广场。
3. **深度复盘（Report）**：当前对局与完整示例切换、AI 裁判团综合裁决与五维雷达图、多模型/自定义 AI 裁判分票与单席重试、四轮全文五类批注双向定位与逐句诊断改写、本人发言「修订并重评」、公开复盘（含 12 秒智能询问与撤回）及 Markdown 导出。
4. **思辨道场（Dojo）**：30 秒逻辑排雷实战（内置题库 + 首次答对 `+5 ELO`）、AI 按本人历史漏洞出题、核心技法库与 AI 总结本人薄弱技法。
5. **个人中心（Profile）**：昵称与印章/图片头像编辑、段位/ELO/胜率/最高杯赛阶段与薄弱点画像、ELO 成长曲线、可折叠全站 ELO 排行榜（10 条分页 + 查看他人公开主页与公开复盘）、本人历史辩论记录（10 条分页）。

原型的全局控件包含登录/注册/退出、ELO 徽章、Web Audio 音效开关、**用户自带模型（BYOK，服务端加密存储）** 配置与连通性测试，以及一键查看完整复盘示例。当前接线进度见 [TASKS](docs/planning/TASKS.md)。

## 本地快速启动

### 1. 启动隔离 MySQL 并执行迁移

详细说明见 [infra/mysql/README.md](infra/mysql/README.md) 与 [backend/migrations/README.md](backend/migrations/README.md)。

```powershell
# 在仓库根目录使用 PowerShell 7.2+，初始化本地凭据并仅启动测试库
& ./infra/mysql/init-secrets.ps1
docker --context desktop-linux compose --project-name siyige-t02 -f infra/mysql/compose.yaml up --detach --wait mysql-test

# 在测试库执行全部 30 份前向迁移
Push-Location backend/tools/migrate
$migrationSecret = (Resolve-Path '../../../.cache/t02-mysql/secrets/test-migrator.txt').Path
go run . -env test -password-file $migrationSecret -dir ../../migrations up
Pop-Location
```

### 2. 启动后端（本地无收费联调推荐 Fake 模式）

```powershell
# 在新的终端中从仓库根目录进入 backend
cd backend
$env:APP_ENV = 'test'
$env:DB_ADDR = '127.0.0.1:13307'
$env:DB_NAME = 'siyige_test'
$env:DB_USER = 'siyige_test_app'
$env:DB_PASSWORD_FILE = (Resolve-Path '../.cache/t02-mysql/secrets/test-app.txt').Path
$env:AI_MODE = 'fake'
$env:V2_ANNOTATION_FAKE = '1'
$env:V2_REVIEW_FAKE = '1'
go run ./cmd/server
```

默认监听 `http://127.0.0.1:8080`，健康检查：`GET /api/health/live`、`GET /api/health/ready`。

### 3. 启动前端

```powershell
# 在新的终端中从仓库根目录进入 frontend
cd frontend
npm ci
npm run dev
```

默认访问 `http://127.0.0.1:5173`（Vite 自动代理 `/api/` 到 `127.0.0.1:8080`）。

## 常用验证命令

```powershell
# 后端单测与构建（在 backend/）
Remove-Item Env:SIYIGE_INTEGRATION, Env:SIYIGE_MIGRATION_TEST -ErrorAction SilentlyContinue
$env:AI_MODE = 'disabled'
go vet ./...
go test ./...
go build ./...

# 后端隔离 MySQL 集成测试（在 backend/）
$env:SIYIGE_INTEGRATION = '1'
$env:APP_ENV = 'test'
$env:DB_ADDR = '127.0.0.1:13307'
$env:DB_NAME = 'siyige_test'
$env:DB_USER = 'siyige_test_app'
$env:DB_PASSWORD_FILE = (Resolve-Path '../.cache/t02-mysql/secrets/test-app.txt').Path
go test -count=1 -p 1 ./tests/integration/...

# 前端类型检查、单测与构建（在 frontend/）
npm run typecheck
npm run test
npm run build
```

## 文档导航

完整文档清单见 [docs/README.md](docs/README.md)，协作与安全规范见 [AGENTS.md](AGENTS.md)。
