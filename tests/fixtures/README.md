# fixtures

当前目录下的 `en-manual.json` / `en-auto.json` / `ja.json` / `ko.json` 均为 **synthesized（合成）** 样本：

- 形状遵循公开文档中的 YouTube `fmt=json3`（`events[].tStartMs` / `dDurationMs` / `segs[].utf8`）。
- **不是**从真实 `/api/timedtext` 响应捕获的。直接请求 `captionTracks[].baseUrl` 在现行 YouTube 上常返回 HTTP 200、空 body（缺少播放器签发的 `pot`）。
- 文件内的 `illustrative_video_id` 仅作说明，不代表已抓取该视频字幕。

可在扩展弹窗使用「开发者导出」，把真实原始字幕保存到本目录后再跑相关单元测试。

`en-auto.json` 刻意模拟自动字幕的滚动累积碎片，供去重/分句测试使用。
