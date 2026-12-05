import {
  OpenAICompatibleTranslator,
  TranslateError,
} from '@/core/translate';
import {
  cacheStats,
  clearCache,
  loadSettings,
  saveSettings,
  redactSettings,
} from '@/core/storage';
import {
  EXTENSION_NAME,
  EXTENSION_VERSION,
  PHASE_LABEL,
} from '@/shared/constants';
import { createPong, isRuntimeMessage } from '@/shared/messages';
import type {
  ExtensionSettings,
  TranslateBatchMessage,
} from '@/shared/types';

console.info(
  `[${EXTENSION_NAME}] service worker ${EXTENSION_VERSION} (${PHASE_LABEL})`,
);

const OFFSCREEN_PATH = 'src/offscreen/index.html';
let lastState: unknown = null;
let creatingOffscreen: Promise<void> | null = null;

chrome.runtime.onInstalled.addListener((details) => {
  console.info(`[${EXTENSION_NAME}] onInstalled:`, details.reason);
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // Offscreen-targeted messages must be handled only by the offscreen page
  if (
    message &&
    typeof message === 'object' &&
    (message as { target?: string }).target === 'offscreen'
  ) {
    return false;
  }

  void handleMessage(message, sender)
    .then(sendResponse)
    .catch((err: unknown) => {
      sendResponse({
        ok: false,
        error: err instanceof Error ? err.message : 'unknown error',
      });
    });
  return true;
});

async function handleMessage(
  message: unknown,
  sender: chrome.runtime.MessageSender,
): Promise<unknown> {
  if (!isRuntimeMessage(message)) {
    // Allow progress events without full typing
    if (
      message &&
      typeof message === 'object' &&
      (message as { type?: string }).type === 'TRANSLATOR_DOWNLOAD_PROGRESS'
    ) {
      await broadcastToYoutubeTabs(message);
      return { ok: true };
    }
    return { ok: false, error: 'invalid message' };
  }

  switch (message.type) {
    case 'PING':
      return createPong();
    case 'GET_SETTINGS': {
      const settings = await loadSettings();
      return { ok: true, settings, redacted: redactSettings(settings) };
    }
    case 'SET_SETTINGS': {
      const patch = (message as { payload?: Partial<ExtensionSettings> })
        .payload;
      const next = await saveSettings(patch ?? {});
      if (next.translateChannel === 'advanced' && next.apiBaseUrl) {
        await ensureHostPermission(next.apiBaseUrl);
      }
      await chrome.runtime
        .sendMessage({
          type: 'SETTINGS_UPDATED',
          settings: redactSettings(next),
        })
        .catch(() => undefined);
      await broadcastToYoutubeTabs({ type: 'SETTINGS_UPDATED' });
      return { ok: true, settings: next, redacted: redactSettings(next) };
    }
    case 'GET_STATE': {
      const tabId =
        sender.tab?.id ??
        (
          await chrome.tabs.query({
            active: true,
            currentWindow: true,
            url: ['https://www.youtube.com/*', 'https://youtube.com/*'],
          })
        )[0]?.id;
      if (tabId != null) {
        try {
          const res = await chrome.tabs.sendMessage(tabId, {
            type: 'GET_STATE',
          });
          if (res?.state) lastState = res.state;
          return res;
        } catch {
          /* fall through */
        }
      }
      return { ok: true, state: lastState };
    }
    case 'STATE_UPDATED': {
      lastState = (message as { state?: unknown }).state ?? null;
      return { ok: true };
    }
    case 'TRANSLATE_BATCH':
      return translateBatch(message as TranslateBatchMessage);
    case 'GET_TRANSLATOR_AVAILABILITY': {
      await setupOffscreenDocument();
      return chrome.runtime.sendMessage({
        type: 'GET_TRANSLATOR_AVAILABILITY',
        target: 'offscreen',
        payload: (message as { payload?: unknown }).payload,
      });
    }
    case 'ENSURE_TRANSLATOR_MODEL': {
      await setupOffscreenDocument();
      return chrome.runtime.sendMessage({
        type: 'ENSURE_TRANSLATOR_MODEL',
        target: 'offscreen',
        payload: (message as { payload?: unknown }).payload,
      });
    }
    case 'CLEAR_CACHE': {
      await clearCache().catch(() => undefined);
      await broadcastToYoutubeTabs({ type: 'CLEAR_CACHE' });
      return { ok: true };
    }
    case 'CACHE_STATS': {
      const stats = await cacheStats().catch(() => ({ count: 0, bytes: 0 }));
      return { ok: true, stats };
    }
    case 'REQUEST_HOST_PERMISSION': {
      const url = (message as { payload?: { origin?: string } }).payload
        ?.origin;
      if (!url) return { ok: false, error: 'missing origin' };
      const granted = await ensureHostPermission(url);
      return { ok: granted };
    }
    case 'EXPORT_CAPTIONS':
    case 'SELECT_TRACK':
    case 'RETRANSLATE_SENTENCE':
    case 'SEEK_TO': {
      const [tab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
        url: ['https://www.youtube.com/*', 'https://youtube.com/*'],
      });
      if (tab?.id == null) return { ok: false, error: 'no youtube tab' };
      return chrome.tabs.sendMessage(tab.id, message);
    }
    default:
      return { ok: false, error: 'unhandled' };
  }
}

async function translateBatch(message: TranslateBatchMessage): Promise<unknown> {
  const p = message.payload;
  const channel = p?.channel ?? 'basic';

  if (channel === 'basic') {
    try {
      await setupOffscreenDocument();
      console.info(
        `[${EXTENSION_NAME}] basic translate batch size=${p.items.length}`,
      );
      const res = await chrome.runtime.sendMessage({
        type: 'OFFSCREEN_TRANSLATE',
        target: 'offscreen',
        requestId: message.requestId,
        payload: {
          items: p.items,
          sourceLang: p.sourceLang,
          targetLang: p.targetLang,
        },
      });
      if (!res?.ok) {
        const code = mapBuiltinError(res?.error);
        return {
          type: 'TRANSLATE_BATCH_RESULT',
          ok: false,
          error: res?.error ?? 'basic translate failed',
          errorCode: code,
          requestId: message.requestId,
        };
      }
      return {
        type: 'TRANSLATE_BATCH_RESULT',
        ok: true,
        items: res.items,
        requestId: message.requestId,
      };
    } catch (err) {
      const te =
        err instanceof TranslateError
          ? err
          : new TranslateError(err instanceof Error ? err.message : 'error');
      return {
        type: 'TRANSLATE_BATCH_RESULT',
        ok: false,
        error: te.message,
        errorCode: te.code,
        requestId: message.requestId,
      };
    }
  }

  if (!p?.apiKey || !p.apiBaseUrl || !p.apiModel) {
    return {
      type: 'TRANSLATE_BATCH_RESULT',
      ok: false,
      error: 'missing API configuration',
      errorCode: 'auth',
      requestId: message.requestId,
    };
  }

  await ensureHostPermission(p.apiBaseUrl);

  const translator = new OpenAICompatibleTranslator({
    baseUrl: p.apiBaseUrl,
    model: p.apiModel,
    apiKey: p.apiKey,
  });

  try {
    console.info(
      `[${EXTENSION_NAME}] advanced translate batch size=${p.items.length} model=${p.apiModel}`,
    );
    const items = await translator.translate({
      items: p.items,
      context: p.context,
      meta: p.meta,
      glossary: p.glossary,
      sourceLang: p.sourceLang,
      targetLang: p.targetLang,
    });
    return {
      type: 'TRANSLATE_BATCH_RESULT',
      ok: true,
      items,
      requestId: message.requestId,
    };
  } catch (err) {
    const te =
      err instanceof TranslateError
        ? err
        : new TranslateError(err instanceof Error ? err.message : 'error');
    console.info(`[${EXTENSION_NAME}] translate failed code=${te.code}`);
    return {
      type: 'TRANSLATE_BATCH_RESULT',
      ok: false,
      error: te.message,
      errorCode: te.code,
      requestId: message.requestId,
    };
  }
}

function mapBuiltinError(
  error?: string,
):
  | 'unavailable'
  | 'need_download'
  | 'downloading'
  | 'other' {
  const msg = error ?? '';
  if (/missing|138|Translator API/i.test(msg)) return 'unavailable';
  if (/手势|need_download|下载浏览器翻译模型|downloadable/i.test(msg))
    return 'need_download';
  if (/下载中|downloading/i.test(msg)) return 'downloading';
  if (/unavailable|不支持该语言/i.test(msg)) return 'unavailable';
  return 'other';
}

async function setupOffscreenDocument(): Promise<void> {
  const offscreenUrl = chrome.runtime.getURL(OFFSCREEN_PATH);
  const existing = await chrome.runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT'],
    documentUrls: [offscreenUrl],
  });
  if (existing.length > 0) return;

  if (creatingOffscreen) {
    await creatingOffscreen;
    return;
  }

  creatingOffscreen = chrome.offscreen.createDocument({
    url: OFFSCREEN_PATH,
    reasons: ['DOM_SCRAPING'],
    justification:
      'Run Chrome built-in Translator API which requires a document (unavailable in service workers)',
  });
  try {
    await creatingOffscreen;
  } finally {
    creatingOffscreen = null;
  }
}

async function broadcastToYoutubeTabs(message: unknown): Promise<void> {
  const tabs = await chrome.tabs.query({
    url: ['https://www.youtube.com/*', 'https://youtube.com/*'],
  });
  for (const tab of tabs) {
    if (tab.id != null) {
      void chrome.tabs.sendMessage(tab.id, message).catch(() => undefined);
    }
  }
}

async function ensureHostPermission(apiBaseUrl: string): Promise<boolean> {
  try {
    const origin = originPattern(apiBaseUrl);
    if (!origin) return false;
    const already = await chrome.permissions.contains({ origins: [origin] });
    if (already) return true;
    return await chrome.permissions.request({ origins: [origin] });
  } catch {
    return false;
  }
}

function originPattern(apiBaseUrl: string): string | null {
  try {
    const u = new URL(apiBaseUrl);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return `${u.protocol}//${u.host}/*`;
  } catch {
    return null;
  }
}
