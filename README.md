# YouTube 字幕翻译（yt-subtitle-translate）

Chrome Manifest V3 扩展：在观看**有字幕**的 YouTube 外语视频时，提前批量把字幕翻译成**简体中文**并与播放进度同步显示。

当前版本：**0.7.0**  
已实现计划中的阶段 1–6 与阶段 8；**未实现阶段 7**（后端代理、账号、计费、共享缓存）。

## 功能概览

- **两种翻译渠道（可在 popup 切换）**
  - **基础版（默认）**：Chrome 内置 [Translator API](https://developer.chrome.com/docs/ai/translator-api)，**无需 API Key**。在 **offscreen document** 中运行（该 API 不可用于 Service Worker / Web Worker）。
  - **高级设置**：OpenAI 兼容大模型（DeepSeek / OpenAI / SiliconFlow 等），Service Worker 发请求；支持术语表与标题/简介上下文。
- 拦截播放器 `/api/timedtext`；去重分句；Shadow DOM 叠加层与字幕面板。
- 两种渠道使用**不同缓存键**，结果不会混用。
- 直播与 Shorts：不支持。无字幕：明确提示。

## 环境要求

- Node.js ≥ 20、npm
- Google Chrome（开发者模式加载）
- **基础版**：桌面版 **Chrome 138+**（文档标注；[Translator API](https://developer.chrome.com/docs/ai/translator-api)，2025-05 更新页）。不支持移动 Chrome。首次使用某语言对可能下载端侧模型，需在弹窗点击「下载浏览器翻译模型」（用户手势）。
- **高级设置**：需自行申请并配置 API Base URL / 模型 / Key。

## 安装与构建

```bash
cd yt-subtitle-translate
npm install
npm run typecheck
npm run lint
npm test
npm run build
```

产物在 `dist/`。

### 在 Chrome 加载

1. 打开 `chrome://extensions`
2. 开启「开发者模式」
3. 「加载已解压的扩展程序」→ 选择本项目的 **`dist`** 目录

## 翻译渠道说明

| 渠道 | 是否需要 Key | 说明 |
| --- | --- | --- |
| 基础版（默认） | 否 | Chrome `Translator` / 可选 `LanguageDetector`；质量与术语控制弱于 LLM |
| 高级设置 | 是 | OpenAI 兼容 HTTP API；术语表与标题/简介会进入提示词 |

### 高级设置 · API 配置

使用高级设置时，在**扩展选项页**填写：

| 字段 | 说明 |
| --- | --- |
| API Base URL | OpenAI 兼容根路径，如 `https://api.deepseek.com/v1` |
| 模型 | 如 `deepseek-chat` / `gpt-4o-mini` |
| API Key | 仅存 `chrome.storage.local`（**不是保险箱**） |

保存后扩展会按需申请该 API 域名的 **optional host permission**。

### 候选服务（请自行申请与核价）

1. **DeepSeek 开放平台** — 申请 API Key；Base URL 常见为 `https://api.deepseek.com/v1`
2. **OpenAI** — `https://api.openai.com/v1`（需可访问）
3. **SiliconFlow** 等兼容网关 — 按其文档填写 Base URL 与模型名

本扩展不绑定任一商家，也不内置 Key。

### 对比脚本 / 成本粗估

```bash
# 需要真实环境变量；无 Key 时会明确失败，不会伪造译文
export TRANSLATE_API_BASE_URL=...
export TRANSLATE_API_MODEL=...
export TRANSLATE_API_KEY=...
npm run compare-translate -- tests/fixtures/en-manual.json

npm run estimate-cost   # 仅输出 token 粗估，不含价格
```

## 使用说明

1. 打开带字幕的 YouTube 观看页（非直播 / 非 Shorts）。
2. 若字幕未自动出现，在播放器中短暂开启字幕，便于拦截 timedtext。
3. 在 popup 查看状态、选源轨道、调样式；缺 Key 时仍显示原文。
4. 右下角「字幕面板」可搜索、跳转、导出、单句重译。
5. popup「开发者导出」可下载原始字幕 JSON，放入 `tests/fixtures/` 供单测。

## 权限说明

| 权限 | 用途 |
| --- | --- |
| `storage` | 设置与状态 |
| `offscreen` | 为基础版提供文档上下文以运行 Translator API |
| `https://www.youtube.com/*` 等 | 注入内容脚本 |
| `optional_host_permissions` | **仅高级设置**保存 API 地址后按域名申请 |

## 隐私

- 只把**字幕文本**（及你配置的术语表、标题/简介摘要）发送到**你自己配置的**翻译服务。
- 不发送音视频、Cookie、YouTube 账号信息。
- 日志不打印完整字幕或 API Key。

## 字幕获取说明（实现细节）

优先方案：**MAIN world** 拦截播放器 XHR/fetch 的 `/api/timedtext` 响应（含 `pot`）。  
直接请求 `captionTracks[].baseUrl` 在现行 YouTube 上常返回 **HTTP 200 空 body**（缺 pot），故仅作次选。  
残风险：YouTube 页面与播放器随时可能改版，拦截点或参数可能失效。

## 测试 fixtures 出处

`tests/fixtures/*.json` 为 **synthesized（合成）** json3 形状样本；在本构建环境对公开视频 `baseUrl` 的抓取得到空 body，故**不能**声称来自真实 timedtext。请用扩展「开发者导出」替换为真实样本。

## 已知问题

- 真实 Chrome Translator 模型下载、YouTube 播放同步：**未在 agent 环境实测**，需用户本地验证。
- 基础版语言对以 Chrome 文档列表为准（如 `zh` 表示中文）；不可用时请升级 Chrome 或改用高级设置。
- 基础版**不会**像高级设置那样可靠地应用术语表 / 标题简介上下文。
- 部分视频需用户先开一次字幕；广告期隐藏叠加层。
- Service Worker 侧缓存统计可能为 0（缓存在页面 IndexedDB）。

## 脚本

| 命令 | 说明 |
| --- | --- |
| `npm run dev` | CRXJS 开发模式 |
| `npm run build` | 类型检查 + 生产构建 |
| `npm test` | Vitest |
| `npm run compare-translate` | 真实 API 译文对比（需 Key） |
| `npm run estimate-cost` | 一小时 token 粗估 |

## 许可证

私人项目；未单独声明开源许可。
