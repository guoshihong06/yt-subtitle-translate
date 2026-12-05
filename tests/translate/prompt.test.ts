import { describe, expect, it } from 'vitest';
import {
  parseTranslationPayload,
  buildUserPrompt,
} from '@/core/translate';

describe('parseTranslationPayload', () => {
  it('accepts aligned json array', () => {
    const out = parseTranslationPayload(
      JSON.stringify([
        { id: 1, text: '甲' },
        { id: 2, text: '乙' },
      ]),
      [1, 2],
    );
    expect(out).toEqual([
      { id: 1, text: '甲' },
      { id: 2, text: '乙' },
    ]);
  });

  it('rejects missing ids', () => {
    expect(() =>
      parseTranslationPayload(JSON.stringify([{ id: 1, text: '甲' }]), [1, 2]),
    ).toThrow(/missing ids/);
  });

  it('strips markdown fence', () => {
    const out = parseTranslationPayload(
      '```json\n[{"id":0,"text":"你好"}]\n```',
      [0],
    );
    expect(out[0].text).toBe('你好');
  });
});

describe('buildUserPrompt', () => {
  it('includes glossary and items json', () => {
    const prompt = buildUserPrompt({
      items: [{ id: 0, text: 'hello' }],
      glossary: { hello: '你好' },
      targetLang: 'zh-CN',
      meta: { videoTitle: 'Demo' },
    });
    expect(prompt).toContain('Demo');
    expect(prompt).toContain('hello=你好');
    expect(prompt).toContain('"id":0');
  });
});
