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

let lastState: unknown = null;

chrome.runtime.onInstalled.addListener((details) => {
  console.info(`[${EXTENSION_NAME}] onInstalled:`, details.reason);
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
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
      if (next.apiBaseUrl) {
        await ensureHostPermission(next.apiBaseUrl);
      }
      await chrome.runtime.sendMessage({
        type: 'SETTINGS_UPDATED',
        settings: redactSettings(next),
      }).catch(() => undefined);
      // Notify tabs
      const tabs = await chrome.tabs.query({
        url: ['https://www.youtube.com/*', 'https://youtube.com/*'],
      });
      for (const tab of tabs) {
        if (tab.id != null) {
          void chrome.tabs
            .sendMessage(tab.id, { type: 'SETTINGS_UPDATED' })
            .catch(() => undefined);
        }
      }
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
    case 'CLEAR_CACHE': {
      // Cache lives in page IndexedDB; ask active YouTube tab, also clear here if any
      await clearCache().catch(() => undefined);
      const tabs = await chrome.tabs.query({
        active: true,
        url: ['https://www.youtube.com/*', 'https://youtube.com/*'],
      });
      for (const tab of tabs) {
        if (tab.id != null) {
          void chrome.tabs
            .sendMessage(tab.id, { type: 'CLEAR_CACHE' })
            .catch(() => undefined);
        }
      }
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
    // Never log items text or api key
    console.info(
      `[${EXTENSION_NAME}] translate batch size=${p.items.length} model=${p.apiModel}`,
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
    console.info(
      `[${EXTENSION_NAME}] translate failed code=${te.code}`,
    );
    return {
      type: 'TRANSLATE_BATCH_RESULT',
      ok: false,
      error: te.message,
      errorCode: te.code,
      requestId: message.requestId,
    };
  }
}

async function ensureHostPermission(apiBaseUrl: string): Promise<boolean> {
  try {
    const origin = originPattern(apiBaseUrl);
    if (!origin) return false;
    const already = await chrome.permissions.contains({
      origins: [origin],
    });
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
