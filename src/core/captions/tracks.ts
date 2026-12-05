import type { CaptionTrackInfo } from '@/shared/types';

export function trackKey(t: CaptionTrackInfo): string {
  return `${t.languageCode}|${t.kind || 'human'}|${t.vssId ?? t.name}`;
}

export function isAutoTranslatedTrack(t: CaptionTrackInfo): boolean {
  return t.isTranslated;
}

export function isSimplifiedChinese(t: CaptionTrackInfo): boolean {
  const code = t.languageCode.toLowerCase();
  return (
    code === 'zh-cn' ||
    code === 'zh-hans' ||
    code === 'zh' ||
    /简体|chinese \(simplified\)/i.test(t.name)
  );
}

/**
 * Prefer human captions in original language; else same-lang ASR.
 * Never pick YouTube auto-translated tracks (tlang / isTranslated).
 */
export function selectPreferredTrack(
  tracks: CaptionTrackInfo[],
  preferredKey?: string,
): CaptionTrackInfo | undefined {
  const usable = tracks.filter((t) => !isAutoTranslatedTrack(t));
  if (usable.length === 0) return undefined;

  if (preferredKey) {
    const hit = usable.find((t) => trackKey(t) === preferredKey);
    if (hit) return hit;
  }

  const zh = usable.find(isSimplifiedChinese);
  if (zh) return zh;

  const human = usable.filter((t) => t.kind !== 'asr');
  if (human.length > 0) return human[0];

  return usable[0];
}

export function normalizeTrackFromPlayer(raw: Record<string, unknown>): CaptionTrackInfo {
  const nameObj = raw.name as { simpleText?: string; runs?: Array<{ text?: string }> } | string | undefined;
  let name = '';
  if (typeof nameObj === 'string') name = nameObj;
  else if (nameObj?.simpleText) name = nameObj.simpleText;
  else if (nameObj?.runs) name = nameObj.runs.map((r) => r.text ?? '').join('');

  const kind = typeof raw.kind === 'string' ? raw.kind : '';
  const languageCode =
    typeof raw.languageCode === 'string' ? raw.languageCode : '';
  const baseUrl = typeof raw.baseUrl === 'string' ? raw.baseUrl : '';
  const vssId = typeof raw.vssId === 'string' ? raw.vssId : undefined;
  const isTranslated =
    /[?&]tlang=/.test(baseUrl) || Boolean(raw.translationLanguage);

  return {
    baseUrl,
    languageCode,
    kind,
    name: name || languageCode || 'unknown',
    isTranslated,
    vssId,
  };
}
