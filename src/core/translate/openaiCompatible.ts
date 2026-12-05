import { DEFAULTS } from '@/shared/constants';
import {
  buildSystemPrompt,
  buildUserPrompt,
  parseTranslationPayload,
} from './prompt';
import {
  TranslateError,
  type TranslateRequest,
  type TranslateResultItem,
  type Translator,
} from './types';

export interface OpenAICompatibleConfig {
  baseUrl: string;
  model: string;
  apiKey: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export class OpenAICompatibleTranslator implements Translator {
  constructor(private readonly config: OpenAICompatibleConfig) {}

  async translate(req: TranslateRequest): Promise<TranslateResultItem[]> {
    const { baseUrl, model, apiKey } = this.config;
    if (!baseUrl?.trim() || !apiKey?.trim() || !model?.trim()) {
      throw new TranslateError('missing API configuration', 'auth');
    }
    if (req.items.length === 0) return [];

    const endpoint = joinUrl(baseUrl, '/chat/completions');
    const body = {
      model,
      temperature: 0.2,
      messages: [
        { role: 'system', content: buildSystemPrompt(req.targetLang) },
        { role: 'user', content: buildUserPrompt(req) },
      ],
    };

    const timeoutMs = this.config.timeoutMs ?? DEFAULTS.translateTimeoutMs;
    const fetchImpl = this.config.fetchImpl ?? fetch;

    let response: Response;
    try {
      response = await fetchWithTimeout(
        fetchImpl,
        endpoint,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify(body),
        },
        timeoutMs,
      );
    } catch (err) {
      if (err instanceof TranslateError) throw err;
      throw new TranslateError(
        err instanceof Error ? err.message : 'network error',
        'network',
      );
    }

    if (response.status === 401 || response.status === 403) {
      throw new TranslateError('authentication failed', 'auth');
    }
    if (response.status === 429) {
      throw new TranslateError('rate limited', 'rate_limit');
    }
    if (response.status === 402) {
      throw new TranslateError('quota exceeded', 'quota');
    }
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      // Do not log body (may echo prompts); keep short
      throw new TranslateError(
        `HTTP ${response.status}${text ? ` (${text.slice(0, 80)})` : ''}`,
        response.status === 408 ? 'timeout' : 'other',
      );
    }

    const json = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      error?: { message?: string; code?: string };
    };
    if (json.error) {
      const msg = json.error.message ?? 'api error';
      const code =
        /quota|billing|insufficient/i.test(msg) ? 'quota' : 'other';
      throw new TranslateError(msg.slice(0, 120), code);
    }

    const content = json.choices?.[0]?.message?.content ?? '';
    const expected = req.items.map((i) => i.id);
    try {
      return parseTranslationPayload(content, expected);
    } catch (err) {
      throw new TranslateError(
        err instanceof Error ? err.message : 'invalid model output',
        'invalid',
      );
    }
  }
}

function joinUrl(base: string, path: string): string {
  const b = base.replace(/\/+$/, '');
  if (b.endsWith('/chat/completions')) return b;
  return `${b}${path}`;
}

async function fetchWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: ctrl.signal });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new TranslateError('request timed out', 'timeout');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
