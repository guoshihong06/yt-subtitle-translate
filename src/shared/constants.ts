/** Extension display name */
export const EXTENSION_NAME = 'YouTube 字幕翻译';

/** Semver shown in popup / options (keep in sync with package.json / manifest) */
export const EXTENSION_VERSION = '0.1.0';

/** Phase marker — do not claim later phases are done */
export const PHASE_LABEL = '阶段 0 骨架';

/** postMessage channel marker between MAIN-world inject and content script */
export const MESSAGE_SOURCE = 'yt-subtitle-translate' as const;

/** Default UI / pipeline constants (tunable later) */
export const DEFAULTS = {
  targetLang: 'zh-CN',
  bilingual: false,
  fontSize: 20,
  stylePreset: 'outline' as const,
  opacity: 1,
  firstBatchSize: 10,
  laterBatchSize: 40,
  maxConcurrentTranslate: 2,
  minCueDisplayMs: 800,
  pauseMergeGapSec: 1,
  cacheMaxBytes: 200 * 1024 * 1024,
} as const;
