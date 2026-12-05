/** Extension display name */
export const EXTENSION_NAME = 'YouTube 字幕翻译';

/** Semver (keep in sync with package.json / manifest) */
export const EXTENSION_VERSION = '0.6.0';

/** Product maturity label for UI */
export const PHASE_LABEL = 'v0.6 MVP';

/** postMessage channel marker between MAIN-world inject and content script */
export const MESSAGE_SOURCE = 'yt-subtitle-translate' as const;

/** Bump when prompt text changes so cache keys invalidate */
export const PROMPT_VERSION = 'v1';

/** Translator service id for cache keys */
export const TRANSLATOR_SERVICE_ID = 'openai-compatible';

/** Tunable pipeline / UI defaults */
export const DEFAULTS = {
  targetLang: 'zh-CN',
  bilingual: false,
  enabled: true,
  fontSize: 20,
  stylePreset: 'outline' as const,
  opacity: 1,
  /** Vertical offset from bottom of player (px), increases to nudge up */
  positionBottomPx: 64,
  firstBatchSize: 10,
  laterBatchSize: 40,
  maxConcurrentTranslate: 2,
  /** Minimum on-screen duration for a display cue (ms) */
  minCueDisplayMs: 800,
  /** Merge ASR fragments when gap between cues ≤ this (seconds) */
  pauseMergeGapSec: 1.0,
  /** Soft max characters per merged sentence before force-split */
  maxSentenceChars: 80,
  /** Soft max characters per display line when splitting long translations */
  maxLineChars: 28,
  maxDisplayLines: 2,
  cacheMaxBytes: 200 * 1024 * 1024,
  translateTimeoutMs: 45_000,
  translateMaxRetries: 2,
  prefetchLeadSec: 60,
  overlayMaxWidthRatio: 0.7,
} as const;

export const STATUS_LABELS: Record<string, string> = {
  idle: '空闲',
  detecting: '检测中',
  no_captions: '该视频没有字幕',
  reading_captions: '读取字幕中',
  translating: '翻译中',
  ready: '就绪',
  translate_failed: '翻译失败',
  quota_exceeded: '额度不足',
  missing_api_key: '未配置 API Key',
  unsupported_live: '不支持直播',
  unsupported_shorts: '不支持 Shorts',
  using_zh_track: '已有简体中文字幕',
  degraded_dom: '降级：仅 DOM 字幕（无法预翻）',
};
