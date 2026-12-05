/**
 * Map YouTube / UI language tags to Chrome Translator API BCP-47 codes.
 * Chrome's supported list uses `zh` (not zh-CN) and `zh-Hant`.
 * Source: https://developer.chrome.com/docs/ai/translator-api
 */
export function toTranslatorLang(code: string | undefined | null): string {
  if (!code) return 'en';
  const raw = code.trim().replace(/_/g, '-');
  const lower = raw.toLowerCase();

  if (lower === 'zh-hant' || lower.startsWith('zh-tw') || lower.startsWith('zh-hk')) {
    return 'zh-Hant';
  }
  if (
    lower === 'zh' ||
    lower === 'zh-cn' ||
    lower === 'zh-hans' ||
    lower.startsWith('zh-han')
  ) {
    return 'zh';
  }

  // en-US → en, pt-BR → pt, etc.
  const primary = raw.split('-')[0];
  return primary || 'en';
}
