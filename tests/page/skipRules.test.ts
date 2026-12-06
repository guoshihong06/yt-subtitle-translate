import { describe, expect, it } from 'vitest';
import {
  evaluateBlockText,
  isSkippedTag,
  isTranslatableText,
  minCharsForTag,
  pageTranslationFontSizeCss,
  shouldConsiderElement,
  shouldSkipElement,
  textFromChildDescriptors,
} from '@/core/page';

describe('skipRules / segments', () => {
  it('skips hard tags including table cells', () => {
    expect(isSkippedTag('CODE')).toBe(true);
    expect(isSkippedTag('PRE')).toBe(true);
    expect(isSkippedTag('TEXTAREA')).toBe(true);
    expect(isSkippedTag('TD')).toBe(true);
    expect(isSkippedTag('TH')).toBe(true);
    expect(isSkippedTag('TABLE')).toBe(true);
    expect(isSkippedTag('P')).toBe(false);
    expect(isSkippedTag('LI')).toBe(false);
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

  it('skips breadcrumbs / toc / wikipedia chrome via closest', () => {
    expect(
      shouldSkipElement({
        tagName: 'LI',
        closest: (sel: string) =>
          sel.includes('[role="breadcrumb"]') || sel.includes('breadcrumb')
            ? {}
            : null,
      }),
    ).toBe(true);

    expect(
      shouldSkipElement({
        tagName: 'LI',
        closest: (sel: string) => (sel.includes('#toc') ? {} : null),
      }),
    ).toBe(true);

    expect(
      shouldSkipElement({
        tagName: 'P',
        closest: (sel: string) => (sel.includes('.infobox') ? {} : null),
      }),
    ).toBe(true);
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

  it('validates translatable text length with higher bar for li', () => {
    expect(isTranslatableText('hi')).toBe(false);
    expect(isTranslatableText('Hello world from England')).toBe(true);
    expect(isTranslatableText('!!!!!!!')).toBe(false);
    expect(minCharsForTag('LI')).toBeGreaterThan(minCharsForTag('P'));
    expect(isTranslatableText('Short nav item', 'LI')).toBe(false);
    expect(
      isTranslatableText(
        'A longer list item that looks like real article prose content',
        'LI',
      ),
    ).toBe(true);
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
        tagName: 'TD',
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

  it('uses rem for translation font size (not em under headings)', () => {
    expect(pageTranslationFontSizeCss()).toBe('0.9375rem');
    expect(pageTranslationFontSizeCss(1)).toBe('1rem');
    expect(pageTranslationFontSizeCss().endsWith('rem')).toBe(true);
    expect(pageTranslationFontSizeCss().endsWith('em') && !pageTranslationFontSizeCss().endsWith('rem')).toBe(false);
  });
});
