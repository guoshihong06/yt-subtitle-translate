/**
 * Offscreen document: Chrome Translator API needs a document context.
 * Not available in service workers / web workers (Chrome docs).
 */
import {
  checkTranslatorAvailability,
  ChromeBuiltinTranslator,
  isTranslatorApiPresent,
} from '@/core/translate';
import { EXTENSION_NAME } from '@/shared/constants';

console.info(`[${EXTENSION_NAME}] offscreen translator ready`);

const translator = new ChromeBuiltinTranslator(() => ({
  sourceLang: 'en',
  targetLang: 'zh',
}));

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  // Only handle messages explicitly targeted at this document.
  // Otherwise we race the service worker and break GET_STATE / GET_SETTINGS /
  // SET_SETTINGS (popup shows "unhandled offscreen message", sliders appear dead).
  if (!message || (message as { target?: string }).target !== 'offscreen') {
    return false;
  }
  void handle(message).then(sendResponse).catch((err: unknown) => {
    sendResponse({
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  });
  return true;
});

async function handle(message: {
  type?: string;
  target?: string;
  payload?: Record<string, unknown>;
  requestId?: string;
}): Promise<unknown> {
  switch (message.type) {
    case 'OFFSCREEN_PING':
      return {
        ok: true,
        translatorPresent: isTranslatorApiPresent(),
      };
    case 'GET_TRANSLATOR_AVAILABILITY': {
      const sourceLang = String(message.payload?.sourceLang ?? 'en');
      const targetLang = String(message.payload?.targetLang ?? 'zh-CN');
      if (!isTranslatorApiPresent()) {
        return { ok: true, availability: 'unavailable', translatorPresent: false };
      }
      const availability = await checkTranslatorAvailability(
        sourceLang,
        targetLang,
      );
      return { ok: true, availability, translatorPresent: true };
    }
    case 'ENSURE_TRANSLATOR_MODEL': {
      const sourceLang = String(message.payload?.sourceLang ?? 'en');
      const targetLang = String(message.payload?.targetLang ?? 'zh-CN');
      // Reuse the same handle as OFFSCREEN_TRANSLATE — do not create a second service.
      await translator.ensureReady({
        sourceLang,
        targetLang,
        onProgress: (loaded) => {
          void chrome.runtime.sendMessage({
            type: 'TRANSLATOR_DOWNLOAD_PROGRESS',
            payload: { loaded, sourceLang, targetLang },
          });
        },
      });
      return { ok: true };
    }
    case 'OFFSCREEN_TRANSLATE': {
      const items = (message.payload?.items ?? []) as Array<{
        id: number;
        text: string;
      }>;
      const sourceLang = String(message.payload?.sourceLang ?? 'en');
      const targetLang = String(message.payload?.targetLang ?? 'zh-CN');
      const results = await translator.translate({
        items,
        sourceLang,
        targetLang,
      });
      return { ok: true, items: results, requestId: message.requestId };
    }
    default:
      return { ok: false, error: 'unhandled offscreen message' };
  }
}
