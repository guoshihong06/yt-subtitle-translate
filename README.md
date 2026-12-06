# 字幕与网页翻译（yt-subtitle-translate）

A Chrome Manifest V3 extension for **YouTube caption translation** and **webpage bilingual reading**. The default **Basic** channel uses Chrome’s on-device [Translator API](https://developer.chrome.com/docs/ai/translator-api) (no API key). An optional **Advanced** channel can call an OpenAI-compatible API that you configure yourself.

Chrome Manifest V3 扩展：

1. **YouTube 字幕**：在观看**有字幕**的外语视频时，把字幕翻译成**简体中文**，叠在画面上并与播放进度同步（可预翻整轨、搜索、导出）。
2. **网页双语对照**：在普通网页保留原文，并在段落下方显示译文（观感克制、可开关；需你授权网站访问）。

当前版本：**0.8.0**  
许可：[MIT License](./LICENSE)（Copyright © 2026 Shihong Guo）

目前没有账号系统，也没有云端字幕缓存，这是有意的：翻译默认在本机完成；只有你主动改用高级设置时，才会把文本发到你自己配置的 API。

![弹窗预览](docs/screenshots/popup.png)

## 功能

### YouTube 字幕

- **基础版（默认）**：使用 Chrome 内置 [Translator API](https://developer.chrome.com/docs/ai/translator-api)，**无需 API Key**。需要桌面版 **Chrome 138+**（不支持移动 Chrome）。首次使用某个语言对时，要在弹窗里点击「下载浏览器翻译模型」。
- **高级设置（可选）**：调用 OpenAI 兼容大模型（如 DeepSeek、OpenAI、SiliconFlow 等），需自备 API Key。支持术语表，以及把视频标题/简介作为上下文。
- **字幕样式**：可调字号、垂直位置、透明度；可选只显示中文或中英双语。
- **源轨道**：在弹窗中选择要翻译的字幕轨道。
- **字幕面板**：页面右下角可打开面板；双语条目、时间戳、点击跳转、跟随播放高亮、搜索过滤；空列表时不会静默导出空文件。
- **广告期隐藏**：播放器处于广告时会暂时隐藏译文叠加层。

### 网页双语对照（0.8.0）

- 弹窗中单独开关，**默认关闭**，不会在安装后自动翻译所有网站。
- 开启时按需申请**当前网站**（或可选「授权全部网站」）的可选主机权限。
- 段落级对照：原文保留，译文显示在段落下方；排版克制，不做花哨高亮块。
- 跳过输入框、`contenteditable`、`code`/`pre`/`samp`、脚本样式，以及明显的导航/菜单区域。
- 对已是目标语言（如中文）的段落会尽量跳过。
- **YouTube 全站不启用网页双语**，避免与本扩展的字幕叠加/面板抢 DOM；看视频请用「字幕显示」。
- 动态加载的内容会在开启状态下防抖后补译。
- **本切片不包含**：PDF、漫画/OCR、Netflix 等其它视频站字幕、语音识别、直播/Shorts。

两种翻译渠道使用不同的本地缓存键，结果不会混用。网页双语与 YouTube 字幕共用基础/高级渠道与目标语言；高级版术语表会尽量用于网页批次。

## 不支持

- YouTube **直播**
- YouTube **Shorts**
- **没有字幕**的视频（扩展会明确提示）
- PDF / 扫描件 / 漫画 OCR / 其它流媒体字幕（非本版本范围）

## 从源码安装

需要 **Node.js 20+** 和 npm，以及桌面版 Google Chrome。

```bash
git clone <本仓库地址>
cd yt-subtitle-translate
npm install
npm test
npm run build
```

构建产物在 `dist/`（该目录不会进入版本库，需本地生成）。

然后在 Chrome 中加载：

1. 打开 `chrome://extensions`
2. 开启「开发者模式」
3. 点击「加载已解压的扩展程序」，选择本项目的 **`dist/`** 目录

### YouTube

加载后打开有字幕的 YouTube 观看页。若字幕没有自动出现，可在播放器里短暂开启一次官方字幕，便于扩展拦截到 timedtext。使用基础版时，若弹窗提示需要下载模型，点击「下载浏览器翻译模型」，等进度完成后再看译文。

### 网页双语

1. 打开一篇外文网页
2. 点击扩展图标，打开「网页双语对照」并开启
3. 在 Chrome 权限弹窗中允许访问该网站
4. 稍等片刻，段落下方会出现译文；若没有，刷新页面后再试

若希望对多数网站免逐次授权，可用弹窗中的「授权全部网站并开启」（仍为可选权限，需你确认）。

### 高级设置 · API 配置

若要用大模型而不是浏览器内置翻译，打开扩展选项页填写：

| 字段 | 说明 |
| --- | --- |
| API Base URL | OpenAI 兼容根路径，如 `https://api.deepseek.com/v1` |
| 模型 | 如 `deepseek-chat` / `gpt-4o-mini` |
| API Key | 仅存于 `chrome.storage.local`（**不是保险箱**） |

保存后，扩展会按需申请该 API 域名的可选主机权限。本扩展不绑定任一服务商，也不内置 Key。常见兼容接口包括 DeepSeek 开放平台、OpenAI，以及 SiliconFlow 等网关，请自行申请并核价。

![设置页预览](docs/screenshots/options.png)

## 隐私

- **基础版**：文本在本机通过 Chrome Translator API 翻译，不会发到第三方翻译服务。
- **高级设置**：才会把**字幕/网页文本**（以及你配置的术语表、标题/简介摘要）发送到**你自己配置的** API。
- 不上传视频、Cookie 或 YouTube 账号信息。
- API Key 只保存在 `chrome.storage.local`，不会写入本仓库。日志不会打印完整正文或 Key。
- 网页双语仅在你授权的网站上运行。

## 权限

| 权限 | 用途 |
| --- | --- |
| `storage` | 保存设置、渠道选择与本地状态 |
| `offscreen` | 为基础版提供文档上下文，以便运行 Translator API（该 API 不能在 Service Worker 中直接使用） |
| `scripting` | 在已打开的标签页中按需注入内容脚本（例如扩展刚加载、开启网页双语后） |
| 主机权限（`https://www.youtube.com/*` 等） | 在 YouTube 页面注入内容脚本、拦截字幕 |
| `optional_host_permissions`（`https://*/*` 等） | **高级设置** API 域名；**网页双语**按你的授权注入普通网页 |

## 已知限制

- 字幕优先通过页面主世界拦截播放器对 `/api/timedtext` 的请求获取。YouTube 改版可能让拦截点或参数失效；直接请求字幕 `baseUrl` 在现行页面上常得到空响应。
- 部分视频需要先在播放器里开启一次官方字幕，扩展才能读到轨道。
- 基础版的术语表和标题/简介上下文，效果弱于高级设置里的大模型，无法同等强制应用。
- 基础版可用的语言对以 Chrome 文档为准；若提示翻译不可用，请升级到桌面版 Chrome 138+，或改用高级设置。
- Service Worker 侧显示的缓存统计可能为 0，实际缓存在页面的 IndexedDB 中。
- 不支持直播与 Shorts；没有字幕的视频无法翻译。
- 网页双语依赖段落级 DOM，复杂应用页、Canvas 正文、强阴影 DOM 可能译不全；观感与排版**未在本机浏览器实站验收**前请自行留意。

## 开发脚本

| 命令 | 说明 |
| --- | --- |
| `npm run dev` | 开发模式（Vite / CRXJS） |
| `npm run build` | 类型检查 + 生产构建 |
| `npm test` | 运行 Vitest |
| `npm run lint` | ESLint |
| `npm run compare-translate` | 用真实 API 对比译文（需在 `.env` 中填写 Key，勿提交该文件） |
| `npm run estimate-cost` | 对示例字幕做 token 粗估，不含价格 |

`tests/fixtures/` 里的 json3 样本是合成数据，形状与 YouTube 字幕格式一致，但不是从真实 timedtext 捕获的。可用弹窗中的「开发者导出」替换为真实样本。

## 许可证

本项目以 [MIT License](./LICENSE) 开源。
