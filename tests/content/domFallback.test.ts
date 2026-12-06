import { describe, expect, it } from 'vitest';
import { joinCaptionSegments } from '@/content/domFallback';
import { nativeCaptionHideCss } from '@/content/overlay/subtitleOverlay';
import { shouldApplyLateTranslation } from '@/core/translate';

describe('dom caption fallback helpers', () => {
  it('joins segment text and treats missing nodes as empty clear', () => {
    expect(joinCaptionSegments(['Hello ', 'world'])).toBe('Hello world');
    expect(joinCaptionSegments(['', null, undefined])).toBe('');
    expect(joinCaptionSegments([])).toBe('');
  });

  it('hides native CC without display:none on observed caption windows', () => {
    const css = nativeCaptionHideCss();
    expect(css).toMatch(/opacity:\s*0/i);
    expect(css).toMatch(/visibility:\s*hidden/i);
    expect(css).not.toMatch(/\.caption-window[^{]*\{[^}]*display:\s*none/i);
    expect(css).not.toMatch(
      /\.ytp-caption-window-container[^{]*\{[^}]*display:\s*none/i,
    );
  });

  it('rejects late DOM paints after the age budget', () => {
    expect(
      shouldApplyLateTranslation({
        startedAt: 10,
        currentTime: 11,
        maxAgeSec: 1.8,
      }),
    ).toBe(true);
    expect(
      shouldApplyLateTranslation({
        startedAt: 10,
        currentTime: 12.5,
        maxAgeSec: 1.8,
      }),
    ).toBe(false);
  });
});
