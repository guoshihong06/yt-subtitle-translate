import {
  PAGE_MIN_TEXT_CHARS,
  PAGE_MAX_TEXT_CHARS,
  PAGE_SKIP_CLOSEST,
  PAGE_SKIP_TAGS,
  PAGE_TRANSLATION_ATTR,
  PAGE_TRANSLATION_CLASS,
  YOUTUBE_EXCLUDE_CLOSEST,
} from './constants';

export interface SkipCheckOptions {
  /** When true, also exclude YouTube player / caption / our overlay roots. */
  excludeYoutubePlayer?: boolean;
}

function normalizeText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** Whether an element tag is in the hard skip set. */
export function isSkippedTag(tagName: string): boolean {
  return PAGE_SKIP_TAGS.has(tagName.toUpperCase());
}

/**
 * Pure-ish skip decision for a candidate host element.
 * `el` is typed loosely so unit tests can pass stubs with the same surface.
 */
export function shouldSkipElement(
  el: {
    tagName?: string;
    isContentEditable?: boolean;
    closest?: (selector: string) => unknown;
    getAttribute?: (name: string) => string | null;
    hasAttribute?: (name: string) => boolean;
    classList?: { contains: (c: string) => boolean };
  },
  opts: SkipCheckOptions = {},
): boolean {
  const tag = (el.tagName ?? '').toUpperCase();
  if (!tag || isSkippedTag(tag)) return true;
  if (el.isContentEditable) return true;

  if (typeof el.closest === 'function') {
    if (el.closest(PAGE_SKIP_CLOSEST)) return true;
    if (el.closest(`[${PAGE_TRANSLATION_ATTR}], .${PAGE_TRANSLATION_CLASS}`)) {
      return true;
    }
    if (opts.excludeYoutubePlayer !== false) {
      if (el.closest(YOUTUBE_EXCLUDE_CLOSEST)) return true;
    }
  }

  return false;
}

export function isTranslatableText(text: string): boolean {
  const t = normalizeText(text);
  if (t.length < PAGE_MIN_TEXT_CHARS) return false;
  if (t.length > PAGE_MAX_TEXT_CHARS) return false;
  // Must contain at least one letter-like character (Latin or CJK).
  if (!/[\p{L}\p{N}]/u.test(t)) return false;
  return true;
}

export function normalizeSegmentText(text: string): string {
  return normalizeText(text);
}

/**
 * Direct text content for a block, excluding already-injected translation nodes.
 * For unit tests we accept a getText callback; DOM path uses this helper shape.
 */
export function extractOwnText(
  childTexts: Array<{ isTranslation: boolean; text: string }>,
): string {
  return normalizeSegmentText(
    childTexts
      .filter((c) => !c.isTranslation)
      .map((c) => c.text)
      .join(' '),
  );
}
