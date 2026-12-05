# 思弈阁 · DebateForge

**思弈阁（DebateForge）** 是基于 Go（Gin + Eino + GORM + MySQL）与 Vue 3（TypeScript + Vite）的 AI 中文辩论训练与逻辑复盘平台。

> **项目官网**：[思弈阁 DebateForge — 让思想在交锋中不断进化](https://bingqilin456.github.io/DebateForge/)

## 核心功能

1. **辩论竞技场（Arena）**：四轮标准赛制（立论→攻辩→自由交锋→结辩）、SSE 流式交锋、倒计时、实时气势拔河条、AI 队友代打 / 三段论框架 / 分轮预设辩词 / 语音输入，以及右栏三页签（AI 教练五类行内批注与攻防锦囊、交锋图谱、AI 进度与开发者遥测）。
2. **辩题与杯赛大厅（Lobby）**：思弈杯四阶晋级（初赛→决赛）、按 ELO 智能匹配难度、官方与自定义 AI 辩手流派、热门榜与四大领域辩题筛选、自定义公开/私密辩题，以及辩题往期公开复盘广场。
3. **深度复盘（Report）**：当前对局与真实国辩完整示例切换、AI 裁判团综合裁决与动态五维雷达图、多模型/自定义 AI 裁判分票与单席重试、四轮全文五类批注双向定位与逐句诊断改写、本人发言「修订并重评」、公开复盘与 Markdown 导出。
4. **思辨道场（Dojo）**：30 秒逻辑排雷实战（首次答对 `+5 ELO`）、AI 按本人历史漏洞出题、核心技法库与 AI 薄弱技法累积总结。
5. **个人中心（Profile）**：昵称与多色印章/图片头像编辑、段位/胜率/薄弱点画像、动态 ELO 成长曲线、全站 ELO 排行榜（10 条分页 + 公开主页观摩）与本人历史辩论记录（10 条分页）。

支持用户自带大模型（**BYOK**，DeepSeek / OpenAI GPT / 豆包火山方舟 / 自定义 OpenAI 兼容 HTTPS 服务），API Key 仅在服务端加密存储。

---

## 本地快速启动（Windows PowerShell）

### 1. 启动本地 MySQL

> 先确认桌面 **Docker Desktop** 已运行。

**日常启动（电脑重启后，已有容器直接拉起）：**

```powershell
# 启动已初始化好 33 份迁移的本地测试库容器（端口 13307）
docker start siyige-n0-mysql-test-1
```

**首次初始化（全新环境执行一次即可）：**

```powershell
# 在仓库根目录初始化本地密钥并启动隔离测试库
& ./infra/mysql/init-secrets.ps1
docker --context desktop-linux compose --project-name siyige-n0 -f infra/mysql/compose.yaml up --detach --wait mysql-test

# 执行全部 33 份前向迁移（00001–00034）
Push-Location backend/tools/migrate
$migrationSecret = (Resolve-Path '../../../.cache/t02-mysql/secrets/test-migrator.txt').Path
go run . -env test -password-file $migrationSecret -dir ../../migrations up
Pop-Location
```

---

### 2. 启动后端

#### 方式 A：真实大模型模式（BYOK，推荐）

在仓库根目录运行（首次会自动在 `.cache/byok-master.key` 生成一把本地加密主密钥，用于给数据库里的 API Key 加密；**你的真实大模型 API Key 直接在网页里填写**）：

```powershell
# 1. 自动生成本地加密主密钥（仅首次生成，Git 已忽略）
$byokKeyPath = Join-Path (Get-Location) '.cache\byok-master.key'
if (!(Test-Path $byokKeyPath)) {
  $bytes = New-Object byte[] 32
  [System.Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
  ([System.BitConverter]::ToString($bytes) -replace '-', '').ToLower() | Set-Content -NoNewline $byokKeyPath
}

# 2. 启动 BYOK 真实模型后端
Remove-Item Env:DB_PASSWORD, Env:T15_FAKE_SCENARIO, Env:V2_ANNOTATION_FAKE, Env:V2_REVIEW_FAKE -ErrorAction SilentlyContinue
$env:APP_ENV = 'test'
$env:AI_MODE = 'byok'
$env:BYOK_MASTER_KEY_FILE = (Resolve-Path $byokKeyPath).Path
$env:HTTP_ADDR = '127.0.0.1:8080'
$env:AUTH_ORIGIN = 'http://127.0.0.1:5173'
$env:DB_ADDR = '127.0.0.1:13307'
$env:DB_NAME = 'siyige_test'
$env:DB_USER = 'siyige_test_app'
$env:DB_PASSWORD_FILE = (Resolve-Path '.cache\t02-mysql\secrets\test-app.txt').Path

cd backend
go run ./cmd/server
```

#### 方式 B：无收费本地演示模式（Fake）

用于不消耗模型额度的功能联调与回归：

```powershell
Remove-Item Env:DB_PASSWORD, Env:T15_FAKE_SCENARIO, Env:BYOK_MASTER_KEY_FILE -ErrorAction SilentlyContinue
$env:APP_ENV = 'test'
$env:AI_MODE = 'fake'
$env:V2_ANNOTATION_FAKE = '1'
$env:V2_REVIEW_FAKE = '1'
$env:HTTP_ADDR = '127.0.0.1:8080'
$env:AUTH_ORIGIN = 'http://127.0.0.1:5173'
$env:DB_ADDR = '127.0.0.1:13307'
$env:DB_NAME = 'siyige_test'
$env:DB_USER = 'siyige_test_app'
$env:DB_PASSWORD_FILE = (Resolve-Path '.cache\t02-mysql\secrets\test-app.txt').Path

cd backend
go run ./cmd/server
```

后端默认监听 `http://127.0.0.1:8080`，健康检查：`GET /api/health/live`、`GET /api/health/ready`。

---

### 3. 启动前端并配置真实模型

新开一个 PowerShell 窗口：

```powershell
cd frontend
npm ci   # 首次安装依赖时运行
npm.cmd run dev -- --host 127.0.0.1
```

打开浏览器访问 `http://127.0.0.1:5173/#topics`：
1. 注册或登录账号；
2. 点击右上角 **「接入真实模型」**，选择服务商（如 DeepSeek，默认模型 `deepseek-chat`），粘贴你的 API Key 并起一个别名；
3. 点击 **「保存为主模型」**，再点 **「测试」** 验证连通，即可开始完整真实对辩、批注、裁判团裁决与道场训练。

---

## 常用验证命令

```powershell
# 后端单测与构建（在 backend/）
Remove-Item Env:SIYIGE_INTEGRATION, Env:SIYIGE_MIGRATION_TEST -ErrorAction SilentlyContinue
$env:AI_MODE = 'disabled'
go vet ./...
go test ./...
go build ./...

# 前端类型检查、单测与生产构建（在 frontend/）
npm run typecheck
npm run test
npm run build
```

## 文档导航

完整文档索引见 [docs/README.md](docs/README.md)，开发协作与安全规则见 [AGENTS.md](AGENTS.md)。
