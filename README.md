# YouTube 字幕翻译（yt-subtitle-translate）

Chrome Manifest V3 扩展：在观看**有字幕**的 YouTube 外语视频时，提前批量把字幕翻译成**简体中文**并与播放进度同步显示。

当前版本：**0.6.0（个人使用 MVP）**  
已实现计划中的阶段 1–6 与阶段 8；**未实现阶段 7**（后端代理、账号、计费、共享缓存）。

## 功能概览

- 拦截播放器自身的 `/api/timedtext` 请求获取整轨字幕（优先）；必要时尝试播放器 URL；再不行才降级为 DOM 当前字幕（无法预翻）。
- 自动字幕去重、分句；译文回填时间轴；Shadow DOM 叠加层（描边 / 轻底色 / 经典底）。
- OpenAI 兼容翻译接口（DeepSeek / OpenAI / SiliconFlow 等），Service Worker 发请求，Key 不进页面。
- IndexedDB 本地缓存；术语表；字幕面板（搜索、跳转、复制、导出 SRT/TXT、单句重译）。
- 直播与 Shorts：明确提示不支持。无字幕：提示「该视频没有字幕」。

## 环境要求

- Node.js ≥ 20、npm
- Google Chrome（开发者模式加载）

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

## API 配置

阶段 0–2 可不配 Key；要翻译需在**扩展选项页**填写：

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
| `https://www.youtube.com/*` 等 | 注入内容脚本 / 读取字幕相关页面能力 |
| `optional_host_permissions`（https://*/* 等） | **仅在你保存 API 地址后**按域名申请，用于翻译请求 |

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

- 真实 Chrome / YouTube 行为需用户本地验证（agent 环境未实测）。
- 部分视频需用户先开一次字幕，拦截才能拿到轨道。
- 广告期间会隐藏叠加层；极少数播放器布局下位置需手动拖动/上移。
- Service Worker 侧缓存统计可能为 0（缓存主要在页面 IndexedDB）。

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
