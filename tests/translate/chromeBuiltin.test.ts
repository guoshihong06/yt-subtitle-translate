import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  checkTranslatorAvailability,
  ChromeBuiltinTranslator,
  countCachedChromeTranslators,
  ensureChromeTranslator,
  isTranslatorQuotaError,
  resetChromeTranslatorHandlesForTests,
  TranslateError,
} from '@/core/translate';

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

describe('ChromeBuiltinTranslator', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    resetChromeTranslatorHandlesForTests();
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

  it('translates sequentially when available and reuses one create()', async () => {
    const translate = vi
      .fn()
      .mockResolvedValueOnce('你好')
      .mockResolvedValueOnce('世界')
      .mockResolvedValueOnce('再次');
    const create = vi.fn().mockResolvedValue({ translate, destroy: vi.fn() });
    vi.stubGlobal('Translator', {
      availability: vi.fn().mockResolvedValue('available'),
      create,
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
    await t.translate({
      items: [{ id: 3, text: 'again' }],
      sourceLang: 'en',
      targetLang: 'zh-CN',
    });
    expect(create).toHaveBeenCalledTimes(1);
    expect(countCachedChromeTranslators()).toBe(1);
  });

  it('shares one create() across concurrent translate and ensureReady', async () => {
    const translate = vi.fn().mockResolvedValue('你好');
    const create = vi.fn(async () => {
      await delay(30);
      return { translate, destroy: vi.fn() };
    });
    vi.stubGlobal('Translator', {
      availability: vi.fn().mockResolvedValue('available'),
      create,
    });
    const t = new ChromeBuiltinTranslator(() => ({
      sourceLang: 'en',
      targetLang: 'zh',
    }));
    await Promise.all([
      t.translate({
        items: [{ id: 1, text: 'hello' }],
        sourceLang: 'en',
        targetLang: 'zh',
      }),
      t.translate({
        items: [{ id: 2, text: 'hello' }],
        sourceLang: 'en',
        targetLang: 'zh',
      }),
      t.ensureReady({ sourceLang: 'en', targetLang: 'zh' }),
      ensureChromeTranslator({ sourceLang: 'en', targetLang: 'zh' }),
    ]);
    expect(create).toHaveBeenCalledTimes(1);
    expect(countCachedChromeTranslators()).toBe(1);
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

  it('maps service-count limit to a Chinese quota error', async () => {
    expect(
      isTranslatorQuotaError(
        'The translation service count exceeded the limitation.',
      ),
    ).toBe(true);
    vi.stubGlobal('Translator', {
      availability: vi.fn().mockResolvedValue('available'),
      create: vi
        .fn()
        .mockRejectedValue(
          new Error('The translation service count exceeded the limitation.'),
        ),
    });
    const t = new ChromeBuiltinTranslator(() => ({
      sourceLang: 'en',
      targetLang: 'zh',
    }));
    await expect(
      t.translate({
        items: [{ id: 0, text: 'a' }],
        sourceLang: 'en',
        targetLang: 'zh',
      }),
    ).rejects.toMatchObject({
      code: 'quota',
      message: expect.stringMatching(/上限/),
    });
  });
});
