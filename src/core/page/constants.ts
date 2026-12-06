/** DOM / CSS markers for page bilingual rendering (own design, not third-party). */
export const PAGE_SEG_ATTR = 'data-ytst-page-seg';
export const PAGE_SEG_ID_ATTR = 'data-ytst-page-seg-id';
export const PAGE_TRANSLATION_ATTR = 'data-ytst-page-translation';
export const PAGE_TRANSLATION_CLASS = 'ytst-page-translation';
export const PAGE_HOST_CLASS = 'ytst-page-bilingual-host';
export const PAGE_STYLE_ID = 'ytst-page-bilingual-style';

/** Block-level candidates we consider for paragraph bilingual reading. */
export const PAGE_BLOCK_SELECTOR = [
  'p',
  'li',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'blockquote',
  'dd',
  'dt',
  'figcaption',
  'td',
  'th',
  'summary',
  'article',
  'section',
].join(',');

/** Tags that must never be translated as page text. */
export const PAGE_SKIP_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'NOSCRIPT',
  'TEMPLATE',
  'SVG',
  'CANVAS',
  'VIDEO',
  'AUDIO',
  'IFRAME',
  'OBJECT',
  'EMBED',
  'CODE',
  'PRE',
  'SAMP',
  'KBD',
  'TEXTAREA',
  'INPUT',
  'SELECT',
  'OPTION',
  'BUTTON',
  'LABEL',
  'META',
  'LINK',
  'HEAD',
  'BR',
  'HR',
  'IMG',
  'PICTURE',
  'SOURCE',
  'TRACK',
]);

/** Closest-selector: skip interactive / chrome / code regions. */
export const PAGE_SKIP_CLOSEST =
  'script, style, noscript, template, svg, canvas, video, audio, iframe, code, pre, samp, kbd, textarea, input, select, button, [contenteditable=""], [contenteditable="true"], [role="textbox"], nav, [role="navigation"], [role="menu"], [role="menubar"], [aria-hidden="true"]';

/**
 * YouTube player / caption / our own overlay regions — never touch these.
 * Keeps page bilingual from fighting the YouTube caption mode.
 */
export const YOUTUBE_EXCLUDE_CLOSEST = [
  '#movie_player',
  'ytd-player',
  'ytd-watch-flexy',
  '.html5-video-player',
  '.ytp-caption-window-container',
  '.caption-window',
  '#ytst-overlay-root',
  '#ytst-panel-root',
  '.ytst-overlay',
  '.ytst-panel',
  `[${PAGE_TRANSLATION_ATTR}]`,
  `.${PAGE_TRANSLATION_CLASS}`,
].join(', ');

export const PAGE_MIN_TEXT_CHARS = 8;
export const PAGE_MAX_TEXT_CHARS = 4000;
export const PAGE_TRANSLATE_BATCH_SIZE = 8;
export const PAGE_MUTATION_DEBOUNCE_MS = 350;
