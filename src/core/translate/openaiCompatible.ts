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

/**
 * Normalize a user-entered OpenAI-compatible base URL to a chat/completions
 * endpoint. Relay sites often need `/v1` even when the user only typed the origin.
 *
 * Rules (after trim + strip trailing slashes):
 * - already ends with `/chat/completions` → unchanged
 * - path already contains `/v1` → append `/chat/completions`
 * - otherwise (origin-only or no `/v1`) → append `/v1/chat/completions`
 */
export function normalizeChatCompletionsUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return trimmed;
  if (/\/chat\/completions$/i.test(trimmed)) return trimmed;

  try {
    const u = new URL(trimmed);
    const path = (u.pathname || '/').replace(/\/+$/, '') || '/';
    if (/(^|\/)v1(\/|$)/i.test(path)) {
      return `${trimmed}/chat/completions`;
    }
    return `${trimmed}/v1/chat/completions`;
  } catch {
    if (/(^|\/)v1(\/|$)/i.test(trimmed)) {
      return `${trimmed}/chat/completions`;
    }
    return `${trimmed}/v1/chat/completions`;
  }
}

/** Host + pathname only (no query/hash/credentials) for safe error messages. */
export function describeApiEndpoint(url: string): string {
  try {
    const u = new URL(url);
    return `${u.host}${u.pathname}`;
  } catch {
    return url.trim().slice(0, 120);
  }
}


/** chrome.permissions origins pattern for an API base URL (https://host/*). */
export function apiHostOriginPattern(apiBaseUrl: string): string | null {
  try {
    const u = new URL(apiBaseUrl.trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return `${u.protocol}//${u.host}/*`;
  } catch {
    return null;
  }
}


export function looksLikeHtmlBody(text: string): boolean {
  const head = text.trimStart().slice(0, 64).toLowerCase();
  return (
    head.startsWith('<!doctype') ||
    head.startsWith('<html') ||
    (head.startsWith('<') && !head.startsWith('{') && !head.startsWith('['))
  );
}

export class OpenAICompatibleTranslator implements Translator {
  constructor(private readonly config: OpenAICompatibleConfig) {}

  async translate(req: TranslateRequest): Promise<TranslateResultItem[]> {
    const { baseUrl, model, apiKey } = this.config;
    if (!baseUrl?.trim() || !apiKey?.trim() || !model?.trim()) {
      throw new TranslateError('missing API configuration', 'auth');
    }
    if (req.items.length === 0) return [];

    const endpoint = normalizeChatCompletionsUrl(baseUrl);
    const endpointLabel = describeApiEndpoint(endpoint);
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
      throw new TranslateError(
        `鉴权失败（HTTP ${response.status}，请求：${endpointLabel}）`,
        'auth',
      );
    }
    if (response.status === 429) {
      throw new TranslateError('rate limited', 'rate_limit');
    }
    if (response.status === 402) {
      throw new TranslateError('quota exceeded', 'quota');
    }

    const rawText = await response.text().catch(() => '');

    if (!response.ok) {
      if (looksLikeHtmlBody(rawText)) {
        throw htmlInsteadOfJsonError(endpointLabel);
      }
      throw new TranslateError(
        `HTTP ${response.status}${rawText ? ` (${rawText.slice(0, 80)})` : ''}`,
        response.status === 408 ? 'timeout' : 'other',
      );
    }

    if (looksLikeHtmlBody(rawText)) {
      throw htmlInsteadOfJsonError(endpointLabel);
    }

    let json: {
      choices?: Array<{ message?: { content?: string } }>;
      error?: { message?: string; code?: string };
    };
    try {
      json = JSON.parse(rawText) as typeof json;
    } catch {
      throw htmlInsteadOfJsonError(endpointLabel);
    }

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

function htmlInsteadOfJsonError(endpointLabel: string): TranslateError {
  return new TranslateError(
    `接口返回了网页而不是 JSON，请检查 API 地址是否为 https://你的域名/v1（当前请求：${endpointLabel}）`,
    'invalid',
  );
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
