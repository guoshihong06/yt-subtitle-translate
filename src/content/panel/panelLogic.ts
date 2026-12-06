import type { ExtensionStatus, Sentence } from '@/shared/types';

/** Format mm:ss (or h:mm:ss) for panel timestamps. */
export function formatPanelTime(sec: number): string {
  const total = Math.max(0, Math.floor(sec));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * Filter panel rows by query against original, translation, and timestamp.
 * Empty / whitespace query returns all sentences (same order).
 */
export function filterPanelSentences(
  sentences: Sentence[],
  translations: Map<number, string> | ReadonlyMap<number, string>,
  query: string,
): Sentence[] {
  const q = query.trim().toLowerCase();
  if (!q) return sentences;
  return sentences.filter((s) => {
    const tr = translations.get(s.id) ?? '';
    const stamp = formatPanelTime(s.start);
    return (
      s.text.toLowerCase().includes(q) ||
      tr.toLowerCase().includes(q) ||
      stamp.includes(q)
    );
  });
}

/**
 * Index of the sentence active at `time` (half-open [start, end)).
 * Falls back to the latest sentence that has already started when in a gap.
 */
export function findActiveSentenceIndex(
  sentences: Sentence[],
  time: number,
): number {
  if (sentences.length === 0) return -1;
  let latestStarted = -1;
  for (let i = 0; i < sentences.length; i++) {
    const s = sentences[i];
    if (time >= s.start && time < s.end) return i;
    if (s.start <= time) latestStarted = i;
  }
  return latestStarted;
}

/** Seek target for a panel row click — sentence start. */
export function seekTimeForSentence(sentence: Sentence): number {
  return Math.max(0, sentence.start);
}

/** True only when there is at least one caption row worth exporting. */
export function canExportCaptions(sentenceCount: number): boolean {
  return sentenceCount > 0;
}

export type PanelEmptyKind =
  | 'loading'
  | 'no_captions'
  | 'unsupported'
  | 'error'
  | 'empty'
  | 'no_match';

export function resolvePanelEmptyState(input: {
  sentenceCount: number;
  filteredCount: number;
  status?: ExtensionStatus;
  hasQuery: boolean;
}): { kind: PanelEmptyKind; title: string; detail: string } | null {
  const { sentenceCount, filteredCount, status, hasQuery } = input;

  if (sentenceCount > 0 && filteredCount === 0 && hasQuery) {
    return {
      kind: 'no_match',
      title: '没有匹配的字幕',
      detail: '试试换个关键词，或清空搜索。',
    };
  }

  if (sentenceCount > 0) return null;

  switch (status) {
    case 'detecting':
    case 'reading_captions':
      return {
        kind: 'loading',
        title: '正在读取字幕…',
        detail: '请稍候，或在播放器里短暂打开一次官方字幕。',
      };
    case 'translating':
    case 'downloading_model':
      return {
        kind: 'loading',
        title: '正在准备字幕…',
        detail: '翻译完成后会显示在这里。',
      };
    case 'no_captions':
      return {
        kind: 'no_captions',
        title: '该视频没有字幕',
        detail: '本扩展只翻译已有字幕的视频，不会做语音识别。',
      };
    case 'unsupported_live':
      return {
        kind: 'unsupported',
        title: '不支持直播',
        detail: '请打开普通观看页的视频再试。',
      };
    case 'unsupported_shorts':
      return {
        kind: 'unsupported',
        title: '不支持 Shorts',
        detail: '请打开普通观看页的视频再试。',
      };
    case 'translate_failed':
    case 'quota_exceeded':
    case 'missing_api_key':
    case 'need_model_download':
    case 'translator_unavailable':
      return {
        kind: 'error',
        title: '暂时无法列出字幕',
        detail: '请查看扩展弹窗里的状态提示，修好后再打开本面板。',
      };
    case 'degraded_dom':
      return {
        kind: 'empty',
        title: '当前为降级模式',
        detail: '无法预加载整轨字幕，面板列表可能为空；叠加层仍会尽量翻译当前句。',
      };
    default:
      return {
        kind: 'empty',
        title: '暂无字幕条目',
        detail: '打开有字幕的 YouTube 观看页后，这里会列出原文与译文。',
      };
  }
}
