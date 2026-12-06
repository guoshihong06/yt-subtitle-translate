import { PAGE_BLOCK_SELECTOR, PAGE_SEG_ATTR } from './constants';
import { looksLikeTargetLanguage } from './langGuess';
import {
  extractOwnText,
  isTranslatableText,
  shouldSkipElement,
  type ElementStub,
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
  /** When true, already-marked hosts are still considered (for resume / retry). */
  includeExistingHosts?: boolean;
}

/**
 * Decide if a block element's own text is a bilingual segment candidate.
 */
export function evaluateBlockText(
  text: string,
  targetLang: string,
  tagName?: string,
): { ok: true; text: string } | { ok: false; reason: string } {
  if (!isTranslatableText(text, tagName)) {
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

export function textFromChildDescriptors(
  children: Array<{ isTranslation: boolean; text: string }>,
): string {
  return extractOwnText(children);
}

export function pageBlockSelector(): string {
  return PAGE_BLOCK_SELECTOR;
}

export function shouldConsiderElement(
  el: ElementStub,
  opts: SkipCheckOptions & { includeExistingHosts?: boolean } = {},
): boolean {
  if (!opts.includeExistingHosts && isAlreadySegmentHost(el)) {
    return false;
  }
  return !shouldSkipElement(el, opts);
}
