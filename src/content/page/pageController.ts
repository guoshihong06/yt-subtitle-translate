import {
  PAGE_HOST_CLASS,
  PAGE_MUTATION_DEBOUNCE_MS,
  PAGE_SEG_ATTR,
  PAGE_SEG_ID_ATTR,
  PAGE_STYLE_ID,
  PAGE_TRANSLATE_BATCH_SIZE,
  PAGE_TRANSLATION_ATTR,
  PAGE_TRANSLATION_CLASS,
  evaluateBlockText,
  isIncompleteTranslationStatus,
  isModelDownloadError,
  pageBlockSelector,
  pageBilingualApplyAction,
  shouldConsiderElement,
  shouldDisablePageBilingualOnUrl,
  normalizeSegmentText,
} from '@/core/page';
import {
  loadSettings,
  mergeSettings,
  SETTINGS_STORAGE_KEY,
} from '@/core/storage';
import { EXTENSION_NAME } from '@/shared/constants';
import type { ExtensionSettings } from '@/shared/types';
import { TranslateError, type TranslateItem } from '@/core/translate/types';
import pageCss from './pageBilingual.css?inline';

class BackgroundTranslator {
  constructor(
    private readonly getConfig: () => {
      channel: 'basic' | 'advanced';
      apiBaseUrl: string;
      apiModel: string;
      apiKey: string;
      glossary: Record<string, string>;
      targetLang: string;
    },
  ) {}

  async translate(req: {
    items: TranslateItem[];
    sourceLang?: string;
    targetLang: string;
    glossary?: Record<string, string>;
  }): Promise<{ id: number; text: string }[]> {
    const cfg = this.getConfig();
    const requestId = `pg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const response = await chrome.runtime.sendMessage({
      type: 'TRANSLATE_BATCH',
      requestId,
      payload: {
        channel: cfg.channel,
        items: req.items,
        sourceLang: req.sourceLang,
        targetLang: req.targetLang || cfg.targetLang,
        glossary:
          cfg.channel === 'advanced'
            ? (req.glossary ?? cfg.glossary)
            : undefined,
        apiBaseUrl: cfg.apiBaseUrl,
        apiModel: cfg.apiModel,
        apiKey: cfg.apiKey,
      },
    });
    if (!response?.ok) {
      throw new TranslateError(
        response?.error ?? 'translate failed',
        response?.errorCode ?? 'other',
      );
    }
    return response.items as { id: number; text: string }[];
  }
}

interface HostRecord {
  id: number;
  el: HTMLElement;
  text: string;
  node: HTMLElement;
}

export class PageBilingualController {
  private settings: ExtensionSettings | null = null;
  private enabled = false;
  private nextId = 1;
  private hosts = new Map<number, HostRecord>();
  private inFlight = new Set<number>();
  private translated = new Map<number, string>();
  /** Hosts that failed and should be retried when the model is ready. */
  private failed = new Map<number, string>();
  private observer: MutationObserver | null = null;
  private debounceTimer = 0;
  private scanning = false;
  private stopped = false;
  private modelBlocked = false;
  private recovering = false;
  private translator = new BackgroundTranslator(() => ({
    channel: this.settings?.translateChannel ?? 'basic',
    apiBaseUrl: this.settings?.apiBaseUrl ?? '',
    apiModel: this.settings?.apiModel ?? '',
    apiKey: this.settings?.apiKey ?? '',
    glossary: this.settings?.glossary ?? {},
    targetLang: this.settings?.targetLang ?? 'zh-CN',
  }));

  async start(): Promise<void> {
    if (shouldDisablePageBilingualOnUrl(location.href)) {
      console.info(`[${EXTENSION_NAME}] page bilingual skipped on YouTube`);
      return;
    }
    this.settings = await loadSettings();
    this.ensureStyle();
    this.bindMessages();
    this.bindSettingsWatch();
    await this.applySettings(this.settings);
  }

  private bindMessages(): void {
    chrome.runtime.onMessage.addListener((msg, _s, sendResponse) => {
      if (!msg || typeof msg !== 'object') return;
      const type = (msg as { type?: string }).type;
      if (
        type === 'SETTINGS_UPDATED' ||
        type === 'PAGE_BILINGUAL_REFRESH' ||
        type === 'RETRY_TRANSLATE'
      ) {
        void loadSettings().then(async (s) => {
          await this.applySettings(s);
          if (type === 'RETRY_TRANSLATE' || type === 'PAGE_BILINGUAL_REFRESH') {
            this.modelBlocked = false;
            await this.retryFailedHosts();
          }
        });
        sendResponse?.({ ok: true });
        return true;
      }
      if (type === 'PING') {
        sendResponse?.({
          ok: true,
          pageBilingual: true,
          modelBlocked: this.modelBlocked,
          failedCount: this.failed.size,
        });
        return true;
      }
      if (type === 'GET_PAGE_BILINGUAL_STATE') {
        sendResponse?.({
          ok: true,
          enabled: this.enabled,
          modelBlocked: this.modelBlocked,
          failedCount: this.failed.size,
          translatedCount: this.translated.size,
        });
        return true;
      }
      return undefined;
    });
  }

  /**
   * storage.onChanged reaches every injected content script, including
   * background tabs that may miss tabs.sendMessage if the SW exits early
   * or tab.url was hidden from query().
   */
  private bindSettingsWatch(): void {
    if (!chrome.storage?.onChanged) return;
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes[SETTINGS_STORAGE_KEY]) return;
      const next = mergeSettings(
        changes[SETTINGS_STORAGE_KEY].newValue as
          | Partial<ExtensionSettings>
          | undefined,
      );
      void this.applySettings(next);
    });
  }

  private async applySettings(settings: ExtensionSettings): Promise<void> {
    this.settings = settings;
    const want = Boolean(settings.pageBilingualEnabled);
    const action = pageBilingualApplyAction(this.enabled, want);
    if (action === 'start') {
      this.enabled = true;
      this.stopped = false;
      this.startObserver();
      void this.scanAndTranslate();
      console.info(`[${EXTENSION_NAME}] page bilingual on`);
    } else if (action === 'stop') {
      this.enabled = false;
      this.stopObserver();
      this.clearTranslations();
      this.modelBlocked = false;
      console.info(`[${EXTENSION_NAME}] page bilingual off`);
    } else if (action === 'rescan') {
      void this.scanAndTranslate();
    }
  }

  private ensureStyle(): void {
    if (document.getElementById(PAGE_STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = PAGE_STYLE_ID;
    style.textContent = pageCss;
    (document.head || document.documentElement).appendChild(style);
  }

  private startObserver(): void {
    if (this.observer) return;
    this.observer = new MutationObserver(() => {
      window.clearTimeout(this.debounceTimer);
      this.debounceTimer = window.setTimeout(() => {
        void this.scanAndTranslate();
      }, PAGE_MUTATION_DEBOUNCE_MS);
    });
    this.observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  }

  private stopObserver(): void {
    this.observer?.disconnect();
    this.observer = null;
    window.clearTimeout(this.debounceTimer);
  }

  private clearTranslations(): void {
    for (const rec of this.hosts.values()) {
      rec.node.remove();
      rec.el.classList.remove(PAGE_HOST_CLASS);
      rec.el.removeAttribute(PAGE_SEG_ATTR);
      rec.el.removeAttribute(PAGE_SEG_ID_ATTR);
    }
    this.hosts.clear();
    this.inFlight.clear();
    this.translated.clear();
    this.failed.clear();
  }

  private ownText(el: HTMLElement): string {
    const parts: string[] = [];
    for (const node of el.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) {
        parts.push(node.textContent ?? '');
        continue;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) continue;
      const child = node as HTMLElement;
      if (
        child.hasAttribute(PAGE_TRANSLATION_ATTR) ||
        child.classList.contains(PAGE_TRANSLATION_CLASS)
      ) {
        continue;
      }
      parts.push(child.innerText || child.textContent || '');
    }
    return normalizeSegmentText(parts.join(' '));
  }

  private collectIncompleteHosts(): HostRecord[] {
    const out: HostRecord[] = [];
    for (const rec of this.hosts.values()) {
      if (this.translated.has(rec.id) || this.inFlight.has(rec.id)) continue;
      const status = rec.node.getAttribute('data-status');
      if (
        this.failed.has(rec.id) ||
        isIncompleteTranslationStatus(status)
      ) {
        out.push(rec);
      }
    }
    return out;
  }

  private async retryFailedHosts(): Promise<void> {
    if (!this.enabled) return;
    this.modelBlocked = false;
    const batch = this.collectIncompleteHosts();
    for (const r of batch) {
      this.failed.delete(r.id);
      r.node.setAttribute('data-status', 'pending');
      r.node.textContent = '翻译中…';
    }
    for (let i = 0; i < batch.length; i += PAGE_TRANSLATE_BATCH_SIZE) {
      await this.translateBatch(batch.slice(i, i + PAGE_TRANSLATE_BATCH_SIZE));
      if (this.modelBlocked) break;
    }
    // Also pick up any not-yet-attempted segments
    void this.scanAndTranslate();
  }


  private scheduleRecoverIncomplete(): void {
    if (this.recovering || !this.enabled) return;
    this.recovering = true;
    void (async () => {
      try {
        const batch = this.collectIncompleteHosts();
        if (batch.length === 0) {
          void this.scanAndTranslate();
          return;
        }
        for (const r of batch) {
          this.failed.delete(r.id);
          r.node.setAttribute('data-status', 'pending');
          r.node.textContent = '翻译中…';
        }
        for (let i = 0; i < batch.length; i += PAGE_TRANSLATE_BATCH_SIZE) {
          await this.translateBatch(batch.slice(i, i + PAGE_TRANSLATE_BATCH_SIZE));
          if (this.modelBlocked) break;
        }
        if (!this.modelBlocked) {
          void this.scanAndTranslate();
        }
      } finally {
        this.recovering = false;
      }
    })();
  }

  /** If Chrome reports the model ready, clear the block and finish leftovers. */
  private async maybeUnblockFromAvailability(): Promise<void> {
    if (!this.enabled || !this.modelBlocked) return;
    try {
      const avail = await chrome.runtime.sendMessage({
        type: 'GET_TRANSLATOR_AVAILABILITY',
        payload: {
          sourceLang: 'en',
          targetLang: this.settings?.targetLang ?? 'zh-CN',
        },
      });
      if (avail?.availability === 'available') {
        this.modelBlocked = false;
        await chrome.storage.local
          .remove('page_bilingual_need_model')
          .catch(() => undefined);
        await this.retryFailedHosts();
      }
    } catch {
      /* ignore */
    }
  }

  private async scanAndTranslate(): Promise<void> {
    if (!this.enabled || this.stopped || this.scanning) return;
    if (shouldDisablePageBilingualOnUrl(location.href)) return;
    this.scanning = true;
    try {
      if (this.modelBlocked) {
        // Quietly recover when the model became usable without a toggle.
        await this.maybeUnblockFromAvailability();
        if (!this.modelBlocked) {
          // Unblock already kicked retryFailedHosts; avoid double work this tick.
          return;
        }
      }
      const pending: HostRecord[] = [];
      const nodes = document.querySelectorAll(pageBlockSelector());
      for (const node of nodes) {
        const el = node as HTMLElement;
        if (!shouldConsiderElement(el, { excludeYoutubePlayer: true, includeExistingHosts: true })) {
          continue;
        }
        const nested = el.querySelector(pageBlockSelector());
        if (nested && nested !== el) continue;

        const text = this.ownText(el);
        const evaluated = evaluateBlockText(
          text,
          this.settings?.targetLang ?? 'zh-CN',
          el.tagName,
        );
        if (!evaluated.ok) continue;

        let id = Number(el.getAttribute(PAGE_SEG_ID_ATTR) || 0);
        if (id > 0) {
          if (this.translated.has(id) || this.inFlight.has(id)) continue;
          if (this.failed.has(id) && this.modelBlocked) {
            // Keep label honest while blocked (avoid frozen 「翻译中…」).
            const prev = this.hosts.get(id);
            if (prev) {
              prev.node.setAttribute('data-status', 'need_download');
              prev.node.textContent = '需要先下载浏览器翻译模型';
            }
            continue;
          }
          const prev = this.hosts.get(id);
          const status = prev?.node.getAttribute('data-status');
          // Only skip when already done; pending/error must be re-queued.
          if (prev && prev.text === evaluated.text && status === 'done') {
            continue;
          }
        } else {
          id = this.nextId++;
          el.setAttribute(PAGE_SEG_ATTR, '1');
          el.setAttribute(PAGE_SEG_ID_ATTR, String(id));
          el.classList.add(PAGE_HOST_CLASS);
        }

        let translationEl = el.querySelector(
          `:scope > .${PAGE_TRANSLATION_CLASS}`,
        ) as HTMLElement | null;
        if (!translationEl) {
          translationEl = document.createElement('span');
          translationEl.className = PAGE_TRANSLATION_CLASS;
          translationEl.setAttribute(PAGE_TRANSLATION_ATTR, '1');
          translationEl.setAttribute('data-status', 'pending');
          translationEl.setAttribute(
            'lang',
            this.settings?.targetLang ?? 'zh-CN',
          );
          translationEl.textContent = this.modelBlocked
            ? '需要先下载浏览器翻译模型'
            : '翻译中…';
          if (this.modelBlocked) {
            translationEl.setAttribute('data-status', 'need_download');
          }
          el.appendChild(translationEl);
        }

        const rec: HostRecord = {
          id,
          el,
          text: evaluated.text,
          node: translationEl,
        };
        this.hosts.set(id, rec);
        if (this.modelBlocked) {
          this.failed.set(id, 'need_download');
          rec.node.setAttribute('data-status', 'need_download');
          rec.node.textContent = '需要先下载浏览器翻译模型';
          continue;
        }
        pending.push(rec);
        if (pending.length >= PAGE_TRANSLATE_BATCH_SIZE * 4) break;
      }

      const toTranslate = pending.filter(
        (r) => !this.translated.has(r.id) && !this.inFlight.has(r.id),
      );
      for (let i = 0; i < toTranslate.length; i += PAGE_TRANSLATE_BATCH_SIZE) {
        const batch = toTranslate.slice(i, i + PAGE_TRANSLATE_BATCH_SIZE);
        await this.translateBatch(batch);
        if (this.modelBlocked) break;
      }
    } finally {
      this.scanning = false;
    }
  }

  private async translateBatch(batch: HostRecord[]): Promise<void> {
    if (batch.length === 0) return;
    for (const r of batch) this.inFlight.add(r.id);
    try {
      const items = batch.map((r) => ({ id: r.id, text: r.text }));
      const results = await this.translator.translate({
        items,
        // Page text is usually English; Chrome pair en→zh is the common case.
        sourceLang: 'en',
        targetLang: this.settings?.targetLang ?? 'zh-CN',
        glossary: this.settings?.glossary,
      });
      const byId = new Map(results.map((x) => [x.id, x.text]));
      let anyOk = false;
      for (const r of batch) {
        const text = byId.get(r.id);
        if (!text) {
          r.node.setAttribute('data-status', 'error');
          r.node.textContent = '翻译失败';
          this.failed.set(r.id, 'empty');
          continue;
        }
        anyOk = true;
        this.translated.set(r.id, text);
        this.failed.delete(r.id);
        r.node.setAttribute('data-status', 'done');
        r.node.textContent = text;
      }
      if (anyOk) {
        // Reality: translation works — clear blocked flag and finish leftovers
        // without requiring the user to toggle off/on.
        this.modelBlocked = false;
        void chrome.storage.local
          .remove('page_bilingual_need_model')
          .catch(() => undefined);
        this.scheduleRecoverIncomplete();
      }
    } catch (err) {
      const code = err instanceof TranslateError ? err.code : 'other';
      const msg =
        err instanceof TranslateError ? err.message : '翻译失败';
      const needModel = isModelDownloadError(code, msg);
      if (needModel) {
        this.modelBlocked = true;
        void chrome.storage.local
          .set({ page_bilingual_need_model: true })
          .catch(() => undefined);
      }
      for (const r of batch) {
        this.failed.set(r.id, code);
        r.node.setAttribute(
          'data-status',
          needModel ? 'need_download' : 'error',
        );
        r.node.textContent = needModel
          ? '需要先下载浏览器翻译模型'
          : msg.slice(0, 80);
      }
    } finally {
      for (const r of batch) this.inFlight.delete(r.id);
    }
  }
}
