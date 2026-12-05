#!/usr/bin/env node
/**
 * Compare OpenAI-compatible model outputs on a fixture.
 * Requires env: TRANSLATE_API_BASE_URL, TRANSLATE_API_MODEL, TRANSLATE_API_KEY
 * Usage: npm run compare-translate -- tests/fixtures/en-manual.json
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve, basename } from 'node:path';

const baseUrl = process.env.TRANSLATE_API_BASE_URL?.trim();
const model = process.env.TRANSLATE_API_MODEL?.trim();
const apiKey = process.env.TRANSLATE_API_KEY?.trim();

if (!baseUrl || !model || !apiKey) {
  console.error(`缺少环境变量。请设置：
  TRANSLATE_API_BASE_URL   例如 https://api.deepseek.com/v1
  TRANSLATE_API_MODEL      例如 deepseek-chat
  TRANSLATE_API_KEY        你的密钥（勿提交到 Git）

然后执行：
  npm run compare-translate -- tests/fixtures/en-manual.json

本脚本不会伪造译文。`);
  process.exit(1);
}

const fixturePath = resolve(process.argv[2] ?? 'tests/fixtures/en-manual.json');
const raw = JSON.parse(readFileSync(fixturePath, 'utf8'));
const events = raw.events ?? [];
const items = events
  .map((ev, id) => {
    const text = (ev.segs ?? []).map((s) => s.utf8 ?? '').join('').trim();
    return text ? { id, text } : null;
  })
  .filter(Boolean)
  .slice(0, 12);

const endpoint = baseUrl.replace(/\/+$/, '').endsWith('/chat/completions')
  ? baseUrl.replace(/\/+$/, '')
  : `${baseUrl.replace(/\/+$/, '')}/chat/completions`;

const body = {
  model,
  temperature: 0.2,
  messages: [
    {
      role: 'system',
      content:
        '你是字幕翻译助手。把条目译为简体中文。只输出 JSON 数组 [{id,text}]，保持 id 对齐。',
    },
    {
      role: 'user',
      content: `请翻译：\n${JSON.stringify(items)}`,
    },
  ],
};

const res = await fetch(endpoint, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey}`,
  },
  body: JSON.stringify(body),
});

if (!res.ok) {
  console.error('API 请求失败:', res.status, await res.text().then((t) => t.slice(0, 200)));
  process.exit(2);
}

const json = await res.json();
const content = json.choices?.[0]?.message?.content ?? '';
const outDir = resolve('tmp/compare');
mkdirSync(outDir, { recursive: true });
const outFile = resolve(
  outDir,
  `${basename(fixturePath, '.json')}-${model.replace(/[^\w.-]+/g, '_')}.json`,
);
writeFileSync(
  outFile,
  JSON.stringify(
    {
      fixture: fixturePath,
      model,
      baseUrl,
      itemCount: items.length,
      rawContent: content,
      at: new Date().toISOString(),
    },
    null,
    2,
  ),
);
console.log('已写入', outFile);
console.log('（未在控制台打印完整字幕或 Key）');
