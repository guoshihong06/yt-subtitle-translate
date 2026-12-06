import { describe, expect, it } from 'vitest';
import { countScriptChars, looksLikeTargetLanguage } from '@/core/page';

describe('langGuess', () => {
  it('counts CJK vs Latin', () => {
    const c = countScriptChars('Hello 世界');
    expect(c.latin).toBe(5);
    expect(c.cjk).toBe(2);
  });

  it('detects Chinese-looking text for zh-CN', () => {
    expect(
      looksLikeTargetLanguage('今天天气不错，适合出门散步。', 'zh-CN'),
    ).toBe(true);
    expect(
      looksLikeTargetLanguage(
        'The weather is nice today for a walk outside.',
        'zh-CN',
      ),
    ).toBe(false);
  });
});
