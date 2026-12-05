import { PROMPT_VERSION } from '@/shared/constants';
import type { TranslateRequest } from './types';

export { PROMPT_VERSION };

export function buildSystemPrompt(targetLang: string): string {
  const lang =
    targetLang === 'zh-CN' || targetLang === 'zh'
      ? '简体中文'
      : targetLang;
  return [
    `你是影视字幕翻译助手。把用户给出的字幕条目翻译成${lang}。`,
    '要求：口语自然；保留人名、品牌、专有名词；严格遵守术语表；',
    '可参考视频标题与简介作为背景，但不要翻译标题本身；',
    '只输出译文，不要解释；必须保持条目数量与 id 一一对应。',
    `prompt_version=${PROMPT_VERSION}`,
  ].join('');
}

export function buildUserPrompt(req: TranslateRequest): string {
  const lines: string[] = [];
  if (req.meta?.videoTitle) lines.push(`标题: ${req.meta.videoTitle}`);
  if (req.meta?.channel) lines.push(`频道: ${req.meta.channel}`);
  if (req.meta?.description) {
    lines.push(`简介: ${req.meta.description.slice(0, 500)}`);
  }
  if (req.glossary && Object.keys(req.glossary).length > 0) {
    lines.push(
      '术语表: ' +
        Object.entries(req.glossary)
          .map(([k, v]) => `${k}=${v}`)
          .join('; '),
    );
  }
  if (req.context?.prev?.length) {
    lines.push('上文: ' + req.context.prev.join(' / '));
  }
  if (req.sourceLang) lines.push(`源语言: ${req.sourceLang}`);
  lines.push('请翻译下列 JSON 数组中的 text，返回同结构 JSON 数组（仅 id 与 text）：');
  lines.push(JSON.stringify(req.items));
  return lines.join('\n');
}

/** Parse model output into id→text; throws on hard failure */
export function parseTranslationPayload(
  content: string,
  expectedIds: number[],
): { id: number; text: string }[] {
  const trimmed = content.trim();
  // Strip markdown fences if present
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
  const jsonText = fenced ? fenced[1].trim() : trimmed;
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    // Try to find array substring
    const start = jsonText.indexOf('[');
    const end = jsonText.lastIndexOf(']');
    if (start >= 0 && end > start) {
      parsed = JSON.parse(jsonText.slice(start, end + 1));
    } else {
      throw new Error('model output is not JSON');
    }
  }
  if (!Array.isArray(parsed)) throw new Error('model output is not an array');

  const byId = new Map<number, string>();
  for (const row of parsed) {
    if (!row || typeof row !== 'object') continue;
    const id = Number((row as { id?: unknown }).id);
    const text = String((row as { text?: unknown }).text ?? '').trim();
    if (!Number.isFinite(id) || !text) continue;
    byId.set(id, text);
  }

  const missing = expectedIds.filter((id) => !byId.has(id));
  if (missing.length > 0) {
    throw new Error(`missing ids: ${missing.join(',')}`);
  }
  if (byId.size !== expectedIds.length) {
    // Extra ids are ok if all expected present; still require exact count match per plan
    const extras = [...byId.keys()].filter((id) => !expectedIds.includes(id));
    if (extras.length > 0 || byId.size !== expectedIds.length) {
      throw new Error(
        `id count mismatch: expected ${expectedIds.length}, got ${byId.size}`,
      );
    }
  }

  return expectedIds.map((id) => ({ id, text: byId.get(id)! }));
}
