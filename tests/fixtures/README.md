# fixtures

## Provenance (重要)

当前目录下的 `en-manual.json` / `en-auto.json` / `ja.json` / `ko.json` 均为 **synthesized（合成）** 样本：

- 形状遵循公开文档中的 YouTube `fmt=json3`（`events[].tStartMs` / `dDurationMs` / `segs[].utf8`）。
- **不是**从真实 `/api/timedtext` 响应捕获的。在本机 box 上对 `captionTracks[].baseUrl` 的直接请求返回 HTTP 200、body 长度为 0（缺少播放器签发的 `pot`）。
- 文件内的 `illustrative_video_id` 仅作说明，不代表已抓取该视频字幕。

阶段 1 扩展内的「开发者导出」可在真实 Chrome + YouTube 上保存真实原始字幕；请把导出文件替换或补充到本目录后再跑相关单元测试。

`en-auto.json` 刻意模拟自动字幕的滚动累积碎片，供去重/分句测试使用。
