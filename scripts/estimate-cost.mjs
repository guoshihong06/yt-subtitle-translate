#!/usr/bin/env node
/**
 * Offline estimate of tokens for translating ~1 hour of captions.
 * Does NOT invent vendor prices — only rough token counts from fixtures / assumptions.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

function charsOfFixture(path) {
  const raw = JSON.parse(readFileSync(path, 'utf8'));
  const texts = (raw.events ?? []).map((ev) =>
    (ev.segs ?? []).map((s) => s.utf8 ?? '').join(''),
  );
  return texts.join('').length;
}

const en = charsOfFixture(resolve('tests/fixtures/en-manual.json'));
const auto = charsOfFixture(resolve('tests/fixtures/en-auto.json'));
// Rough: English ~4 chars/token; Chinese output ~1.5 chars/token
// Scale tiny fixtures to 1 hour: assume ~700 sentences/hour, ~60 chars/sentence English source
const assumedSourceCharsPerHour = 700 * 60; // 42_000
const promptOverheadPerBatch = 400; // system+meta
const batchesPerHour = Math.ceil(700 / 40);

const inputTokensApprox = Math.ceil(assumedSourceCharsPerHour / 4) + batchesPerHour * promptOverheadPerBatch;
const outputTokensApprox = Math.ceil((assumedSourceCharsPerHour * 0.9) / 1.8); // Chinese denser

console.log(`# 一小时视频翻译 token 粗估（ESTIMATE ONLY）
假设：约 700 句/小时，英文源约 60 字/句，批大小 40，含术语表与上下文开销。
fixtures 样本字符数仅作格式参考：en-manual=${en}, en-auto=${auto}（合成样本，非真实一小时字幕）。

估算输入 tokens：约 ${inputTokensApprox}
估算输出 tokens：约 ${outputTokensApprox}
合计约：${inputTokensApprox + outputTokensApprox} tokens / 小时

请到你选用的翻译服务官网核对其最新单价与额度；本仓库不提供、不编造价格。
缓存命中时重复观看可为 0 次请求。`);
