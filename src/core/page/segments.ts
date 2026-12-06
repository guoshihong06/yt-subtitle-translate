import { PAGE_BLOCK_SELECTOR, PAGE_SEG_ATTR } from './constants';
import { looksLikeTargetLanguage } from './langGuess';
import {
  extractOwnText,
  isTranslatableText,
  shouldSkipElement,
  type SkipCheckOptions,
} from './skipRules';

export interface PageSegmentCandidate {
  /** Stable-ish id for batch translate (assigned by caller / scanner). */
  id: number;
  text: string;
}

export interface SegmentScanOptions extends SkipCheckOptions {
  targetLang: string;
  /** Max segments to return in one scan (performance). */
  limit?: number;
}

/**
 * Decide if a block element's own text is a bilingual segment candidate.
 * Separated from DOM walking so tests cover rules without jsdom.
 */
export function evaluateBlockText(
  text: string,
  targetLang: string,
): { ok: true; text: string } | { ok: false; reason: string } {
  if (!isTranslatableText(text)) {
    return { ok: false, reason: 'too_short_or_empty' };
  }
  if (looksLikeTargetLanguage(text, targetLang)) {
    return { ok: false, reason: 'already_target_lang' };
  }
  return { ok: true, text };
}

export function isAlreadySegmentHost(el: {
  hasAttribute?: (name: string) => boolean;
  getAttribute?: (name: string) => string | null;
}): boolean {
  return Boolean(el.hasAttribute?.(PAGE_SEG_ATTR));
}

/**
 * Build child-text descriptors from a flat list (test helper / DOM adapter input).
 */
export function textFromChildDescriptors(
  children: Array<{ isTranslation: boolean; text: string }>,
): string {
  return extractOwnText(children);
}

/** Selector string for querySelectorAll in the content script. */
export function pageBlockSelector(): string {
  return PAGE_BLOCK_SELECTOR;
}

export function shouldConsiderElement(
  el: Parameters<typeof shouldSkipElement>[0],
  opts: SkipCheckOptions = {},
): boolean {
  if (isAlreadySegmentHost(el as { hasAttribute?: (n: string) => boolean })) {
    return false;
  }
  return !shouldSkipElement(el, opts);
}
