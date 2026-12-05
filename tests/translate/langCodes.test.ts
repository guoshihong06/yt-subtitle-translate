import { describe, expect, it } from 'vitest';
import { toTranslatorLang } from '@/core/translate';

describe('toTranslatorLang', () => {
  it('maps Chinese variants to Chrome codes', () => {
    expect(toTranslatorLang('zh-CN')).toBe('zh');
    expect(toTranslatorLang('zh')).toBe('zh');
    expect(toTranslatorLang('zh-Hans')).toBe('zh');
    expect(toTranslatorLang('zh-TW')).toBe('zh-Hant');
    expect(toTranslatorLang('zh-Hant')).toBe('zh-Hant');
  });

  it('strips region subtags', () => {
    expect(toTranslatorLang('en-US')).toBe('en');
    expect(toTranslatorLang('ja-JP')).toBe('ja');
    expect(toTranslatorLang('ko')).toBe('ko');
  });
});
