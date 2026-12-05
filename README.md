# YouTube 字幕翻译（yt-subtitle-translate）

Chrome Manifest V3 扩展：在观看**有字幕**的 YouTube 外语视频时，提前批量翻译为简体中文并同步显示。

> 当前进度：**阶段 0 — 环境与脚手架**。尚未实现字幕获取、叠加层同步或翻译。

## 环境要求

- Node.js ≥ 20
- npm（本仓库使用 npm）
- Google Chrome（或其他 Chromium）用于加载未打包扩展

## 安装依赖

```bash
cd yt-subtitle-translate
npm install
```

## 常用命令

```bash
npm run typecheck   # TypeScript 检查
npm run lint        # ESLint
npm test            # Vitest 单元测试
npm run build       # 产出 dist/（可加载的未打包扩展）
npm run dev         # Vite + CRXJS 开发模式（可选）
```

## 在 Chrome 中加载（开发者模式）

1. 执行 `npm run build`，确认生成 `dist/` 目录。
2. 打开 Chrome，访问 `chrome://extensions`。
3. 打开右上角「开发者模式」。
4. 点击「加载已解压的扩展程序」，选择本项目的 **`dist`** 文件夹。
5. 点击工具栏扩展图标，应看到 popup（标题含「阶段 0 骨架」）。
6. 在扩展卡片中打开「扩展程序选项」，应看到设置页占位界面。

## API Key 说明

- **阶段 0–2 不需要任何 API Key。**
- 切勿把真实 Key 写进源码或提交到 Git。仓库提供 `.env.example`；真实 `.env` 已被 `.gitignore` 忽略。
- 后续阶段会通过 options 页把配置写入 `chrome.storage.local`（本地存储，不是保险箱）。

## 权限说明（阶段 0）

| 权限 | 用途 |
| --- | --- |
| `storage` | 后续保存设置与缓存元数据 |
| `https://www.youtube.com/*`、`https://youtube.com/*` | 在 YouTube 页面注入内容脚本 |

## 目录结构

```
src/
  background/   # Service Worker
  inject/       # MAIN world（后续拦截字幕请求）
  content/      # Content Script（后续清洗、叠加、同步）
  popup/        # React 控制面板
  options/      # React 设置页
  core/         # captions / translate / timeline / storage
  shared/       # 类型、消息协议、常量
tests/fixtures/ # 阶段 1 起放入真实字幕样本
```

## 阶段 0 已知限制

- 不获取、不显示真实字幕；不发起翻译请求。
- popup / options 控件多为禁用占位。
- 内容脚本仅做初始化日志与 inject 桥接 stub，**不会**在页面上绘制伪字幕。
- Agent 侧无法在真实 Chrome 中实测加载；请用户本地验证。

## 许可证

私人项目；未单独声明开源许可。
