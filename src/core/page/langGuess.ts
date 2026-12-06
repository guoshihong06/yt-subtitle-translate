/**
 * Lightweight heuristics: skip text that already looks like the target language.
 * Not a full language detector — good enough to avoid re-translating Chinese pages.
 */

export function countScriptChars(text: string): {
  cjk: number;
  latin: number;
  other: number;
  total: number;
} {
  let cjk = 0;
  let latin = 0;
  let other = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3400 && code <= 0x4dbf) ||
      (code >= 0x3040 && code <= 0x30ff) ||
      (code >= 0xac00 && code <= 0xd7af)
    ) {
      cjk += 1;
    } else if (
      (code >= 0x41 && code <= 0x5a) ||
      (code >= 0x61 && code <= 0x7a) ||
      (code >= 0xc0 && code <= 0x024f)
    ) {
      latin += 1;
    } else if (/\s|\d|\p{P}/u.test(ch)) {
      // ignore whitespace / digits / punctuation in ratios
    } else {
      other += 1;
    }
  }
  return { cjk, latin, other, total: cjk + latin + other };
}

/** True when text already appears to be Simplified/Chinese-heavy for zh targets. */
export function looksLikeTargetLanguage(
  text: string,
  targetLang: string,
): boolean {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return true;

  const target = targetLang.toLowerCase();
  const counts = countScriptChars(normalized);
  if (counts.total === 0) return true;

  if (
    target === 'zh-cn' ||
    target === 'zh' ||
    target === 'zh-hans' ||
    target.startsWith('zh')
  ) {
    const cjkRatio = counts.cjk / counts.total;
    const latinRatio = counts.latin / counts.total;
    // Mostly CJK with little Latin → already Chinese (or Japanese/Korean).
    if (cjkRatio >= 0.45 && latinRatio < 0.35) return true;
    // Short Chinese-only phrases
    if (counts.cjk >= 4 && counts.latin === 0) return true;
    return false;
  }

  return false;
}
