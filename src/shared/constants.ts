/** Extension display name */
export const EXTENSION_NAME = '字幕与网页翻译';

/** Semver (keep in sync with package.json / manifest) */
export const EXTENSION_VERSION = '0.8.5';

/** postMessage channel marker between MAIN-world inject and content script */
/** Chrome match patterns for YouTube pages (tabs.query + content_scripts) */
export const YOUTUBE_URL_PATTERNS: string[] = [
  'https://www.youtube.com/*',
  'https://youtube.com/*',
  'https://m.youtube.com/*',
  'https://*.youtube.com/*',
];

export const MESSAGE_SOURCE = 'yt-subtitle-translate' as const;

/** Bump when prompt text changes so cache keys invalidate (advanced LLM) */
export const PROMPT_VERSION = 'v1';

/** Translator service ids for cache keys — never share across channels */
export const ADVANCED_TRANSLATOR_SERVICE_ID = 'openai-compatible';
export const BASIC_TRANSLATOR_SERVICE_ID = 'chrome-translator';
/** @deprecated use ADVANCED_TRANSLATOR_SERVICE_ID */
export const TRANSLATOR_SERVICE_ID = ADVANCED_TRANSLATOR_SERVICE_ID;

export const BASIC_TRANSLATOR_MODEL_ID = 'chrome-builtin';

/** Tunable pipeline / UI defaults */
export const DEFAULTS = {
  targetLang: 'zh-CN',
  bilingual: false,
  enabled: true,
  /** Webpage bilingual: off until the user opts in */
  pageBilingualEnabled: false,
  /** First-time default: browser built-in, no API key */
  translateChannel: 'basic' as const,
  fontSize: 20,
  stylePreset: 'outline' as const,
  opacity: 1,
  positionBottomPx: 64,
  firstBatchSize: 10,
  laterBatchSize: 40,
  maxConcurrentTranslate: 2,
  /** Built-in Translator processes sequentially — keep batches smaller */
  basicFirstBatchSize: 6,
  basicLaterBatchSize: 12,
  basicMaxConcurrentTranslate: 1,
  minCueDisplayMs: 800,
  pauseMergeGapSec: 1.0,
  maxSentenceChars: 80,
  maxLineChars: 28,
  maxDisplayLines: 2,
  cacheMaxBytes: 200 * 1024 * 1024,
  translateTimeoutMs: 45_000,
  translateMaxRetries: 2,
  prefetchLeadSec: 60,
  /**
   * Show translated cues this many seconds before cue.start so Chinese
   * appears with (or slightly ahead of) speech instead of after it.
   */
  displayLeadSec: 0.3,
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
  missing_api_key: '未配置 API Key（请改用基础版，或在高级设置中填写）',
  unsupported_live: '不支持直播',
  unsupported_shorts: '不支持 Shorts',
  using_zh_track: '已有简体中文字幕',
  degraded_dom: '降级：仅 DOM 字幕（无法预翻）',
  downloading_model: '正在下载浏览器翻译模型',
  need_model_download: '需要下载浏览器翻译模型（请在弹窗中点击下载）',
  translator_unavailable: '浏览器翻译不可用（需 Chrome 138+ 桌面版，或改用高级设置）',
};
