import { describe, expect, it } from 'vitest';
import {
  evaluateBlockText,
  isSkippedTag,
  isTranslatableText,
  shouldConsiderElement,
  shouldSkipElement,
  textFromChildDescriptors,
} from '@/core/page';

describe('skipRules / segments', () => {
  it('skips hard tags', () => {
    expect(isSkippedTag('CODE')).toBe(true);
    expect(isSkippedTag('PRE')).toBe(true);
    expect(isSkippedTag('TEXTAREA')).toBe(true);
    expect(isSkippedTag('P')).toBe(false);
  });

  it('skips contenteditable and closest chrome', () => {
    expect(
      shouldSkipElement({
        tagName: 'DIV',
        isContentEditable: true,
      }),
    ).toBe(true);

    expect(
      shouldSkipElement({
        tagName: 'P',
        closest: (sel: string) => (sel.includes('nav') ? {} : null),
      }),
    ).toBe(true);

    expect(
      shouldSkipElement({
        tagName: 'P',
        closest: () => null,
      }),
    ).toBe(false);
  });

  it('excludes YouTube player regions when enabled', () => {
    expect(
      shouldSkipElement(
        {
          tagName: 'P',
          closest: (sel: string) =>
            sel.includes('#movie_player') ? { id: 'movie_player' } : null,
        },
        { excludeYoutubePlayer: true },
      ),
    ).toBe(true);
  });

  it('validates translatable text length', () => {
    expect(isTranslatableText('hi')).toBe(false);
    expect(isTranslatableText('Hello world from England')).toBe(true);
    expect(isTranslatableText('!!!!!!!')).toBe(false);
  });

  it('evaluateBlockText skips Chinese-heavy text for zh-CN', () => {
    const cn = evaluateBlockText(
      '这是一段已经是中文的说明文字内容',
      'zh-CN',
    );
    expect(cn.ok).toBe(false);

    const en = evaluateBlockText(
      'This paragraph explains how the bilingual reader works.',
      'zh-CN',
    );
    expect(en.ok).toBe(true);
    if (en.ok) {
      expect(en.text).toContain('bilingual');
    }
  });

  it('extracts text excluding translation children', () => {
    const text = textFromChildDescriptors([
      { isTranslation: false, text: 'Hello' },
      { isTranslation: true, text: '你好' },
      { isTranslation: false, text: 'world' },
    ]);
    expect(text).toBe('Hello world');
  });

  it('shouldConsiderElement rejects skipped hosts', () => {
    expect(
      shouldConsiderElement({
        tagName: 'CODE',
        closest: () => null,
      }),
    ).toBe(false);
    expect(
      shouldConsiderElement({
        tagName: 'P',
        hasAttribute: () => false,
        closest: () => null,
      }),
    ).toBe(true);
  });
});
