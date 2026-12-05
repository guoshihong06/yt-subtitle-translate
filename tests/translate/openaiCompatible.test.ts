import { describe, expect, it, vi } from 'vitest';
import {
  OpenAICompatibleTranslator,
  TranslateError,
} from '@/core/translate';

describe('OpenAICompatibleTranslator', () => {
  it('throws auth when config missing', async () => {
    const t = new OpenAICompatibleTranslator({
      baseUrl: '',
      model: '',
      apiKey: '',
    });
    await expect(
      t.translate({ items: [{ id: 0, text: 'a' }], targetLang: 'zh-CN' }),
    ).rejects.toBeInstanceOf(TranslateError);
  });

  it('maps successful chat completion', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify([{ id: 0, text: '你好' }]),
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const t = new OpenAICompatibleTranslator({
      baseUrl: 'https://example.com/v1',
      model: 'demo',
      apiKey: 'test-key',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const out = await t.translate({
      items: [{ id: 0, text: 'hello' }],
      targetLang: 'zh-CN',
    });
    expect(out).toEqual([{ id: 0, text: '你好' }]);
    expect(fetchImpl).toHaveBeenCalled();
    const init = fetchImpl.mock.calls[0][1] as RequestInit;
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer test-key');
  });

  it('maps 429 to rate_limit', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(new Response('nope', { status: 429 }));
    const t = new OpenAICompatibleTranslator({
      baseUrl: 'https://example.com/v1',
      model: 'demo',
      apiKey: 'test-key',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    await expect(
      t.translate({ items: [{ id: 0, text: 'a' }], targetLang: 'zh-CN' }),
    ).rejects.toMatchObject({ code: 'rate_limit' });
  });
});
