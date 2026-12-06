/** DOM / CSS markers for page bilingual rendering (own design, not third-party). */
export const PAGE_SEG_ATTR = 'data-ytst-page-seg';
export const PAGE_SEG_ID_ATTR = 'data-ytst-page-seg-id';
export const PAGE_TRANSLATION_ATTR = 'data-ytst-page-translation';
export const PAGE_TRANSLATION_CLASS = 'ytst-page-translation';
export const PAGE_HOST_CLASS = 'ytst-page-bilingual-host';
export const PAGE_STYLE_ID = 'ytst-page-bilingual-style';

/**
 * Block-level candidates for paragraph bilingual reading.
 * Intentionally omits td/th (tables/infoboxes break layout).
 * Includes .hatnote for Wikipedia-style notes.
 */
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
  'summary',
  '.hatnote',
  '.dablink',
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
  'TD',
  'TH',
  'TABLE',
  'THEAD',
  'TBODY',
  'TFOOT',
  'TR',
]);

/**
 * Closest-selector: skip interactive / chrome / code / nav / breadcrumb / toc.
 * Keep article prose; drop UI chrome that flooded Wikipedia with li hosts.
 */
export const PAGE_SKIP_CLOSEST = [
  'script',
  'style',
  'noscript',
  'template',
  'svg',
  'canvas',
  'video',
  'audio',
  'iframe',
  'code',
  'pre',
  'samp',
  'kbd',
  'textarea',
  'input',
  'select',
  'button',
  'table',
  '[contenteditable=""]',
  '[contenteditable="true"]',
  '[role="textbox"]',
  'nav',
  '[role="navigation"]',
  '[role="menu"]',
  '[role="menubar"]',
  '[role="tablist"]',
  '[role="breadcrumb"]',
  '[aria-hidden="true"]',
  'footer',
  '[role="banner"]',
  '[role="contentinfo"]',
  // Generic breadcrumbs / menus / TOC
  '.breadcrumb',
  '.breadcrumbs',
  '.Breadcrumb',
  '[class*="breadcrumb" i]',
  '[class*="Breadcrumb"]',
  '#breadcrumb',
  '#breadcrumbs',
  '.toc',
  '#toc',
  '.table-of-contents',
  '[class*="table-of-contents" i]',
  '.sidebar',
  '.menu',
  '.navbox',
  '.navbar',
  // Wikipedia / MediaWiki chrome
  '#mw-navigation',
  '#mw-panel',
  '#mw-head',
  '#footer',
  '.mw-jump-link',
  '.vector-header',
  '.vector-main-menu',
  '.vector-page-toolbar',
  '.vector-toc',
  '.vector-menu',
  '.vector-breadcrumbs',
  '.mw-portlet',
  '.mw-editsection',
  '.noprint',
  '.navbox',
  '.vertical-navbox',
  '.infobox',
  // MDN chrome
  '.breadcrumbs-container',
  '.article-footer',
  '.page-menu',
  '.sidebar-container',
  '#languages-menu',
].join(', ');

/**
 * YouTube player / caption / our own overlay regions — never touch these.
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

/** Paragraph-like min length; list items use a higher bar to cut chrome. */
export const PAGE_MIN_TEXT_CHARS = 8;
export const PAGE_MIN_LIST_ITEM_CHARS = 28;
export const PAGE_MAX_TEXT_CHARS = 4000;
export const PAGE_TRANSLATE_BATCH_SIZE = 8;
export const PAGE_MUTATION_DEBOUNCE_MS = 350;

/** Fixed rem size so translations under h1/h2 stay comfortable. */
export const PAGE_TRANSLATION_FONT_SIZE_REM = 0.9375;

export const PAGE_BILINGUAL_PENDING_KEY = 'page_bilingual_pending_v1';
