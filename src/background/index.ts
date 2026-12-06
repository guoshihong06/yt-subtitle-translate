import {
  OpenAICompatibleTranslator,
  TranslateError,
  apiHostOriginPattern,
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
  YOUTUBE_URL_PATTERNS,
} from '@/shared/constants';
import { shouldNotifyPageTab } from '@/core/page';
import { createPong, isRuntimeMessage } from '@/shared/messages';
import type {
  ExtensionSettings,
  TranslateBatchMessage,
} from '@/shared/types';

console.info(
  `[${EXTENSION_NAME}] service worker ${EXTENSION_VERSION}`,
);

const OFFSCREEN_PATH = 'src/offscreen/index.html';
let lastState: unknown = null;
let creatingOffscreen: Promise<void> | null = null;

chrome.runtime.onInstalled.addListener((details) => {
  console.info(`[${EXTENSION_NAME}] onInstalled:`, details.reason);
  void injectIntoOpenYoutubeTabs();
});

chrome.runtime.onStartup.addListener(() => {
  void injectIntoOpenYoutubeTabs();
});

chrome.permissions.onAdded.addListener((perms) => {
  void (async () => {
    const origins = perms.origins ?? [];
    if (origins.length === 0) return;
    const pending = await chrome.storage.local.get([
      'page_bilingual_pending_v1',
    ]);
    const flag = pending.page_bilingual_pending_v1;
    if (!flag) return;
    await saveSettings({ pageBilingualEnabled: true });
    await chrome.storage.local.remove('page_bilingual_pending_v1');
    await injectPageBilingualIntoOpenTabs();
    await broadcastToPageTabs({ type: 'SETTINGS_UPDATED' });
  })();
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
      // Do NOT chrome.permissions.request here — SW has no user gesture.
      // Options/popup must request the API origin before calling SET_SETTINGS.
      let apiPermissionOk = true;
      if (next.translateChannel === 'advanced' && next.apiBaseUrl) {
        apiPermissionOk = await hasHostPermission(next.apiBaseUrl);
      }
      await chrome.runtime
        .sendMessage({
          type: 'SETTINGS_UPDATED',
          settings: redactSettings(next),
        })
        .catch(() => undefined);
      await broadcastToYoutubeTabs({ type: 'SETTINGS_UPDATED' });
      await broadcastToPageTabs({ type: 'SETTINGS_UPDATED' });
      if (next.pageBilingualEnabled) {
        await injectPageBilingualIntoOpenTabs();
      }
      return {
        ok: true,
        settings: next,
        redacted: redactSettings(next),
        apiPermissionOk,
      };
    }
    case 'GET_STATE': {
      const tab = await resolveYoutubeTab(sender.tab?.id);
      if (tab?.id == null) {
        return {
          ok: false,
          reason: 'no_tab',
          error: '未检测到 YouTube 标签页，请先打开一个 YouTube 视频页面，再点击插件图标',
          state: lastState,
        };
      }
      const res = await getStateFromTab(tab.id);
      if (res?.state) {
        lastState = res.state;
        return res;
      }
      return {
        ok: false,
        reason: 'need_refresh',
        error:
          '已找到 YouTube 页面，但页面还没有加载本扩展。请刷新该 YouTube 标签页后再打开插件',
        state: lastState,
      };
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
      const res = await chrome.runtime.sendMessage({
        type: 'ENSURE_TRANSLATOR_MODEL',
        target: 'offscreen',
        payload: (message as { payload?: unknown }).payload,
      });
      if (res?.ok) {
        await chrome.storage.local
          .remove('page_bilingual_need_model')
          .catch(() => undefined);
        await broadcastToYoutubeTabs({ type: 'RETRY_TRANSLATE' });
        await broadcastToPageTabs({ type: 'RETRY_TRANSLATE' });
      }
      return res;
    }
    case 'RETRY_TRANSLATE': {
      await chrome.storage.local
        .remove('page_bilingual_need_model')
        .catch(() => undefined);
      await broadcastToYoutubeTabs({ type: 'RETRY_TRANSLATE' });
      await broadcastToPageTabs({ type: 'RETRY_TRANSLATE' });
      return { ok: true };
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
      // Check-only. chrome.permissions.request must run in popup/options (user gesture).
      const url = (message as { payload?: { origin?: string } }).payload
        ?.origin;
      if (!url) return { ok: false, error: 'missing origin' };
      const granted = await hasHostPermission(url);
      return {
        ok: granted,
        granted,
        error: granted
          ? undefined
          : '缺少 API 域名访问权限，请在设置页重新保存并允许访问',
      };
    }
    case 'INJECT_PAGE_BILINGUAL': {
      const tabId = (message as { payload?: { tabId?: number } }).payload?.tabId;
      if (tabId == null) return { ok: false, error: 'missing tabId' };
      const ok = await ensurePageBilingualScript(tabId);
      if (ok) {
        void chrome.tabs
          .sendMessage(tabId, { type: 'PAGE_BILINGUAL_REFRESH' })
          .catch(() => undefined);
      }
      return { ok };
    }
    case 'REQUEST_PAGE_PERMISSION': {
      const origin = (message as { payload?: { origin?: string } }).payload
        ?.origin;
      if (!origin) return { ok: false, error: 'missing origin' };
      try {
        const already = await chrome.permissions.contains({
          origins: [origin],
        });
        if (already) return { ok: true, granted: true };
        // Must be called from a user-gesture context (popup). SW fallback may fail.
        const granted = await chrome.permissions.request({ origins: [origin] });
        return { ok: granted, granted };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'permission failed',
        };
      }
    }
    case 'ENABLE_PAGE_BILINGUAL': {
      const enabled = Boolean(
        (message as { payload?: { enabled?: boolean } }).payload?.enabled,
      );
      const next = await saveSettings({ pageBilingualEnabled: enabled });
      await broadcastToPageTabs({ type: 'SETTINGS_UPDATED' });
      if (enabled) await injectPageBilingualIntoOpenTabs();
      return { ok: true, settings: next, redacted: redactSettings(next) };
    }
    case 'TEST_API':
      return testAdvancedApi(message as { payload?: {
        apiBaseUrl?: string;
        apiModel?: string;
        apiKey?: string;
      } });
    case 'EXPORT_CAPTIONS':
    case 'SELECT_TRACK':
    case 'RETRANSLATE_SENTENCE':
    case 'SEEK_TO': {
      const tab = await resolveYoutubeTab();
      if (tab?.id == null) return { ok: false, error: 'no youtube tab' };
      const ready = await ensureContentScript(tab.id);
      if (!ready) {
        return {
          ok: false,
          error: '请先刷新 YouTube 标签页后再试',
        };
      }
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

  if (!(await hasHostPermission(p.apiBaseUrl))) {
    return {
      type: 'TRANSLATE_BATCH_RESULT',
      ok: false,
      error: '缺少 API 域名访问权限，请在设置页重新保存并允许访问',
      errorCode: 'auth',
      requestId: message.requestId,
    };
  }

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

async function queryYoutubeTabs(): Promise<chrome.tabs.Tab[]> {
  return chrome.tabs.query({ url: [...YOUTUBE_URL_PATTERNS] });
}

/** Prefer the sender tab, then the active YouTube tab, then any YouTube tab. */
async function resolveYoutubeTab(
  preferredTabId?: number,
): Promise<chrome.tabs.Tab | undefined> {
  const tabs = await queryYoutubeTabs();
  if (tabs.length === 0) return undefined;
  if (preferredTabId != null) {
    const preferred = tabs.find((tab) => tab.id === preferredTabId);
    if (preferred) return preferred;
  }
  const [currentWindow] = await chrome.windows.getCurrent({ populate: false }).then(
    (w) => [w],
    () => [undefined],
  );
  const currentId = currentWindow?.id;
  const scored = [...tabs].sort((a, b) => {
    const score = (tab: chrome.tabs.Tab) => {
      let s = 0;
      if (tab.active && currentId != null && tab.windowId === currentId) s += 8;
      if (tab.active) s += 4;
      if (currentId != null && tab.windowId === currentId) s += 2;
      if (tab.audible) s += 1;
      return s;
    };
    const diff = score(b) - score(a);
    if (diff !== 0) return diff;
    return (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0);
  });
  return scored[0];
}

async function getStateFromTab(
  tabId: number,
): Promise<{ ok?: boolean; state?: unknown } | null> {
  try {
    const res = (await chrome.tabs.sendMessage(tabId, {
      type: 'GET_STATE',
    })) as { ok?: boolean; state?: unknown } | undefined;
    if (res?.state) return res;
  } catch {
    /* content script missing */
  }
  const injected = await ensureContentScript(tabId);
  if (!injected) return null;
  try {
    const res = (await chrome.tabs.sendMessage(tabId, {
      type: 'GET_STATE',
    })) as { ok?: boolean; state?: unknown } | undefined;
    if (res?.state) return res;
  } catch {
    return null;
  }
  return null;
}

async function ensureContentScript(tabId: number): Promise<boolean> {
  try {
    const res = (await chrome.tabs.sendMessage(tabId, { type: 'PING' })) as
      | { ok?: boolean }
      | undefined;
    if (res?.ok) return true;
  } catch {
    /* inject below */
  }
  try {
    const manifest = chrome.runtime.getManifest();
    const scripts = [...(manifest.content_scripts ?? [])].sort((a, b) => {
      const world = (cs: typeof a) =>
        (cs as { world?: string }).world === 'MAIN' ? 0 : 1;
      return world(a) - world(b);
    });
    for (const cs of scripts) {
      if (!cs.js?.length) continue;
      await chrome.scripting.executeScript({
        target: { tabId, allFrames: Boolean(cs.all_frames) },
        files: cs.js,
        world:
          (cs as { world?: chrome.scripting.ExecutionWorld }).world ??
          'ISOLATED',
      });
    }
    return true;
  } catch (err) {
    console.warn(`[${EXTENSION_NAME}] inject failed`, err);
    return false;
  }
}

async function injectIntoOpenYoutubeTabs(): Promise<void> {
  const tabs = await queryYoutubeTabs();
  for (const tab of tabs) {
    if (tab.id != null) {
      await ensureContentScript(tab.id);
    }
  }
}

async function broadcastToYoutubeTabs(message: unknown): Promise<void> {
  const tabs = await queryYoutubeTabs();
  for (const tab of tabs) {
    if (tab.id != null) {
      void chrome.tabs.sendMessage(tab.id, message).catch(() => undefined);
    }
  }
}

/** Check only — never request from the service worker (needs a user gesture). */
async function hasHostPermission(apiBaseUrl: string): Promise<boolean> {
  try {
    const origin = apiHostOriginPattern(apiBaseUrl);
    if (!origin) return false;
    return await chrome.permissions.contains({ origins: [origin] });
  } catch {
    return false;
  }
}

async function testAdvancedApi(message: {
  payload?: { apiBaseUrl?: string; apiModel?: string; apiKey?: string };
}): Promise<unknown> {
  const apiBaseUrl = message.payload?.apiBaseUrl?.trim() ?? '';
  const apiModel = message.payload?.apiModel?.trim() ?? '';
  const apiKey = message.payload?.apiKey ?? '';
  if (!apiBaseUrl || !apiModel || !apiKey.trim()) {
    return {
      ok: false,
      error: '请先填写 API Base URL、模型和 API Key',
      errorCode: 'auth',
    };
  }
  if (!(await hasHostPermission(apiBaseUrl))) {
    return {
      ok: false,
      error: '缺少 API 域名访问权限，请先点击「保存并启用高级设置」并允许访问',
      errorCode: 'auth',
    };
  }
  const translator = new OpenAICompatibleTranslator({
    baseUrl: apiBaseUrl,
    model: apiModel,
    apiKey,
    timeoutMs: 20_000,
  });
  try {
    const items = await translator.translate({
      items: [{ id: 0, text: 'ping' }],
      targetLang: 'zh-CN',
    });
    const sample = items[0]?.text?.trim() ?? '';
    return {
      ok: true,
      // Never echo the key; short translated sample only.
      detail: sample ? `连接成功，试译：${sample.slice(0, 40)}` : '连接成功',
    };
  } catch (err) {
    const te =
      err instanceof TranslateError
        ? err
        : new TranslateError(err instanceof Error ? err.message : 'error');
    return { ok: false, error: te.message, errorCode: te.code };
  }
}

async function ensurePageBilingualScript(tabId: number): Promise<boolean> {
  try {
    const res = (await chrome.tabs.sendMessage(tabId, { type: 'PING' })) as
      | { ok?: boolean; pageBilingual?: boolean }
      | undefined;
    if (res?.ok && res.pageBilingual) return true;
  } catch {
    /* inject below */
  }
  try {
    const manifest = chrome.runtime.getManifest();
    const pageCs = (manifest.content_scripts ?? []).find((cs) =>
      (cs.js ?? []).some(
        (file) => file.includes('content/page') || file.includes('page/index'),
      ),
    );
    const cs =
      pageCs ??
      (manifest.content_scripts ?? []).find((c) =>
        (c.exclude_matches ?? []).some((m) => m.includes('youtube')),
      );
    if (!cs?.js?.length) {
      console.warn(`[${EXTENSION_NAME}] page bilingual script not in manifest`);
      return false;
    }
    await chrome.scripting.executeScript({
      target: { tabId },
      files: cs.js,
      world: 'ISOLATED',
    });
    return true;
  } catch (err) {
    console.warn(`[${EXTENSION_NAME}] page inject failed`, err);
    return false;
  }
}

async function injectPageBilingualIntoOpenTabs(): Promise<void> {
  const tabs = await queryPageBilingualTabs();
  for (const tab of tabs) {
    if (tab.id == null) continue;
    await ensurePageBilingualScript(tab.id);
    await chrome.tabs
      .sendMessage(tab.id, { type: 'PAGE_BILINGUAL_REFRESH' })
      .catch(() => undefined);
  }
}

async function queryPageBilingualTabs(): Promise<chrome.tabs.Tab[]> {
  const tabs = await chrome.tabs.query({});
  return tabs.filter(
    (tab) => tab.id != null && shouldNotifyPageTab(tab.url ?? null),
  );
}

async function broadcastToPageTabs(message: unknown): Promise<void> {
  const tabs = await queryPageBilingualTabs();
  // Await every send so the MV3 service worker is not killed mid-broadcast.
  // Missing tab.url used to skip already-injected background pages.
  await Promise.all(
    tabs.map((tab) =>
      tab.id == null
        ? Promise.resolve()
        : chrome.tabs.sendMessage(tab.id, message).catch(() => undefined),
    ),
  );
}
