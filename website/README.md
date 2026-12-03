# 思弈阁（DebateForge）独立官网

面向作品展示、技术面试与赛事答辩的独立单页官网，采用「宣纸墨韵」东方现代杂志视觉体系（Vue 3 + TypeScript + Vite），与主业务前端 `frontend/` 完全解耦。

## 本地预览

```powershell
cd website
npm install
npm run dev
```

默认访问地址：`http://127.0.0.1:5174/`

## 生产构建

```powershell
npm run build
npm run preview
```

## 自定义信息

所有外部链接（线上体验网址、GitHub 仓库）与作者名片信息均集中在 `src/config/siteConfig.ts`，按需修改即可。

## 上线部署

- **GitHub Pages**：已配置 `.github/workflows/deploy-website.yml`。在 GitHub 仓库的 `Settings -> Pages` 中将 Source 设为 **GitHub Actions**，推送 `website/` 或手动触发工作流即可自动上线。
- **Vercel**：在 Vercel 导入仓库，将 Root Directory 设为 `website`，保持默认 Vite 设置即可一键部署。
