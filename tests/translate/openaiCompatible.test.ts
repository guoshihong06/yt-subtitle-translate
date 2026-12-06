import { describe, expect, it, vi } from 'vitest';
import {
  OpenAICompatibleTranslator,
  TranslateError,
  apiHostOriginPattern,
  describeApiEndpoint,
  looksLikeHtmlBody,
  normalizeChatCompletionsUrl,
} from '@/core/translate';

describe('normalizeChatCompletionsUrl', () => {
  it('appends /v1/chat/completions for bare origins', () => {
    expect(normalizeChatCompletionsUrl('https://api.example.com')).toBe(
      'https://api.example.com/v1/chat/completions',
    );
    expect(normalizeChatCompletionsUrl('https://api.example.com/')).toBe(
      'https://api.example.com/v1/chat/completions',
    );
  });

  it('appends /chat/completions when /v1 is already present', () => {
    expect(normalizeChatCompletionsUrl('https://api.example.com/v1')).toBe(
      'https://api.example.com/v1/chat/completions',
    );
    expect(normalizeChatCompletionsUrl('https://api.example.com/v1/')).toBe(
      'https://api.example.com/v1/chat/completions',
    );
    expect(normalizeChatCompletionsUrl('https://host/openai/v1')).toBe(
      'https://host/openai/v1/chat/completions',
    );
  });

  it('keeps an already-complete chat/completions URL', () => {
    expect(
      normalizeChatCompletionsUrl(
        'https://api.example.com/v1/chat/completions',
      ),
    ).toBe('https://api.example.com/v1/chat/completions');
    expect(
      normalizeChatCompletionsUrl('https://host/chat/completions'),
    ).toBe('https://host/chat/completions');
  });

  it('trims whitespace and trailing slashes', () => {
    expect(normalizeChatCompletionsUrl('  https://api.example.com/v1///  ')).toBe(
      'https://api.example.com/v1/chat/completions',
    );
  });
});

describe('HTML / endpoint helpers', () => {
  it('detects HTML bodies', () => {
    expect(looksLikeHtmlBody('<!DOCTYPE html><html>')).toBe(true);
    expect(looksLikeHtmlBody('  <html lang="en">')).toBe(true);
    expect(looksLikeHtmlBody('{"choices":[]}')).toBe(false);
  });

  it('describes host+path without query', () => {
    expect(
      describeApiEndpoint(
        'https://api.example.com/v1/chat/completions?x=1',
      ),
    ).toBe('api.example.com/v1/chat/completions');
  });

  it('builds a host permission origin pattern', () => {
    expect(apiHostOriginPattern('https://api.example.com/v1')).toBe(
      'https://api.example.com/*',
    );
  });
});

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

  it('posts to normalized /v1/chat/completions and maps success', async () => {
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
      baseUrl: 'https://example.com',
      model: 'demo',
      apiKey: 'test-key',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const out = await t.translate({
      items: [{ id: 0, text: 'hello' }],
      targetLang: 'zh-CN',
    });
    expect(out).toEqual([{ id: 0, text: '你好' }]);
    expect(fetchImpl.mock.calls[0][0]).toBe(
      'https://example.com/v1/chat/completions',
    );
    const init = fetchImpl.mock.calls[0][1] as RequestInit;
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer test-key');
  });

  it('maps HTML 200 bodies to a clear Chinese invalid error', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response('<!doctype html><html><body>login</body></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      }),
    );
    const t = new OpenAICompatibleTranslator({
      baseUrl: 'https://relay.example.com',
      model: 'demo',
      apiKey: 'test-key',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    await expect(
      t.translate({ items: [{ id: 0, text: 'a' }], targetLang: 'zh-CN' }),
    ).rejects.toMatchObject({
      code: 'invalid',
      message: expect.stringContaining('接口返回了网页而不是 JSON'),
    });
    await expect(
      t.translate({ items: [{ id: 0, text: 'a' }], targetLang: 'zh-CN' }),
    ).rejects.toMatchObject({
      message: expect.stringContaining(
        'relay.example.com/v1/chat/completions',
      ),
    });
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
