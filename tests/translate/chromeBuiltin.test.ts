import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  checkTranslatorAvailability,
  ChromeBuiltinTranslator,
  TranslateError,
} from '@/core/translate';

describe('ChromeBuiltinTranslator', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it('reports unavailable when Translator is missing', async () => {
    vi.stubGlobal('Translator', undefined);
    await expect(checkTranslatorAvailability('en', 'zh-CN')).resolves.toBe(
      'unavailable',
    );
  });

  it('throws need_download when pair is downloadable', async () => {
    vi.stubGlobal('Translator', {
      availability: vi.fn().mockResolvedValue('downloadable'),
      create: vi.fn(),
    });
    const t = new ChromeBuiltinTranslator(() => ({
      sourceLang: 'en',
      targetLang: 'zh-CN',
    }));
    await expect(
      t.translate({ items: [{ id: 0, text: 'hi' }], targetLang: 'zh-CN' }),
    ).rejects.toMatchObject({ code: 'need_download' });
  });

  it('translates sequentially when available', async () => {
    const translate = vi
      .fn()
      .mockResolvedValueOnce('你好')
      .mockResolvedValueOnce('世界');
    vi.stubGlobal('Translator', {
      availability: vi.fn().mockResolvedValue('available'),
      create: vi.fn().mockResolvedValue({ translate }),
    });
    const t = new ChromeBuiltinTranslator(() => ({
      sourceLang: 'en',
      targetLang: 'zh-CN',
    }));
    const out = await t.translate({
      items: [
        { id: 1, text: 'hello' },
        { id: 2, text: 'world' },
      ],
      sourceLang: 'en',
      targetLang: 'zh-CN',
    });
    expect(out).toEqual([
      { id: 1, text: '你好' },
      { id: 2, text: '世界' },
    ]);
    expect(translate).toHaveBeenCalledTimes(2);
  });

  it('maps create gesture errors', async () => {
    vi.stubGlobal('Translator', {
      availability: vi.fn().mockResolvedValue('available'),
      create: vi
        .fn()
        .mockRejectedValue(new DOMException('User activation', 'NotAllowedError')),
    });
    const t = new ChromeBuiltinTranslator(() => ({
      sourceLang: 'en',
      targetLang: 'zh',
    }));
    await expect(
      t.translate({ items: [{ id: 0, text: 'a' }], targetLang: 'zh' }),
    ).rejects.toBeInstanceOf(TranslateError);
  });
});
