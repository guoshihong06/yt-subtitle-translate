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
  pageBlockSelector,
  shouldConsiderElement,
  shouldDisablePageBilingualOnUrl,
  normalizeSegmentText,
} from '@/core/page';
import { loadSettings } from '@/core/storage';
import { EXTENSION_NAME } from '@/shared/constants';
import type { ExtensionSettings } from '@/shared/types';
import { TranslateError, type TranslateItem } from '@/core/translate/types';
import pageCss from './pageBilingual.css?inline';

/** Minimal Translator surface — defined in translate/types; re-export path via Background RPC. */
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
        glossary: cfg.channel === 'advanced' ? (req.glossary ?? cfg.glossary) : undefined,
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
  private observer: MutationObserver | null = null;
  private debounceTimer = 0;
  private scanning = false;
  private stopped = false;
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
    await this.applySettings(this.settings);
  }

  private bindMessages(): void {
    chrome.runtime.onMessage.addListener((msg, _s, sendResponse) => {
      if (!msg || typeof msg !== 'object') return;
      const type = (msg as { type?: string }).type;
      if (type === 'SETTINGS_UPDATED' || type === 'PAGE_BILINGUAL_REFRESH') {
        void loadSettings().then((s) => this.applySettings(s));
        sendResponse?.({ ok: true });
        return true;
      }
      if (type === 'PING') {
        sendResponse?.({ ok: true, pageBilingual: true });
        return true;
      }
      return undefined;
    });
  }

  private async applySettings(settings: ExtensionSettings): Promise<void> {
    this.settings = settings;
    const want = Boolean(settings.pageBilingualEnabled);
    if (want && !this.enabled) {
      this.enabled = true;
      this.stopped = false;
      this.startObserver();
      void this.scanAndTranslate();
      console.info(`[${EXTENSION_NAME}] page bilingual on`);
    } else if (!want && this.enabled) {
      this.enabled = false;
      this.stopObserver();
      this.clearTranslations();
      console.info(`[${EXTENSION_NAME}] page bilingual off`);
    } else if (want && this.enabled) {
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

  private async scanAndTranslate(): Promise<void> {
    if (!this.enabled || this.stopped || this.scanning) return;
    if (shouldDisablePageBilingualOnUrl(location.href)) return;
    this.scanning = true;
    try {
      const pending: HostRecord[] = [];
      const nodes = document.querySelectorAll(pageBlockSelector());
      for (const node of nodes) {
        const el = node as HTMLElement;
        if (!shouldConsiderElement(el, { excludeYoutubePlayer: true })) {
          continue;
        }
        // Skip blocks that nest other block candidates (prefer leaf paragraphs).
        if (el.querySelector(pageBlockSelector())) {
          // Still allow li/heading that wrap inline-only content; if nested blocks exist, skip.
          const nested = el.querySelector(pageBlockSelector());
          if (nested && nested !== el) continue;
        }
        const text = this.ownText(el);
        const evaluated = evaluateBlockText(
          text,
          this.settings?.targetLang ?? 'zh-CN',
        );
        if (!evaluated.ok) continue;

        let id: number;
        if (el.hasAttribute(PAGE_SEG_ATTR)) {
          id = Number(el.getAttribute(PAGE_SEG_ID_ATTR) || 0);
          if (!id || this.translated.has(id) || this.inFlight.has(id)) continue;
          // Text changed after prior mark — reassign
          const prev = this.hosts.get(id);
          if (prev && prev.text === evaluated.text) continue;
        }
        id = this.nextId++;
        el.setAttribute(PAGE_SEG_ATTR, '1');
        el.setAttribute(PAGE_SEG_ID_ATTR, String(id));
        el.classList.add(PAGE_HOST_CLASS);

        // Use <span display:block> so we stay valid inside <p>/<li>/<h*>/<td>.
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
          translationEl.textContent = '翻译中…';
          el.appendChild(translationEl);
        }

        const rec: HostRecord = {
          id,
          el,
          text: evaluated.text,
          node: translationEl,
        };
        this.hosts.set(id, rec);
        pending.push(rec);
        if (pending.length >= PAGE_TRANSLATE_BATCH_SIZE * 4) break;
      }

      const toTranslate = pending.filter(
        (r) => !this.translated.has(r.id) && !this.inFlight.has(r.id),
      );
      for (let i = 0; i < toTranslate.length; i += PAGE_TRANSLATE_BATCH_SIZE) {
        const batch = toTranslate.slice(i, i + PAGE_TRANSLATE_BATCH_SIZE);
        await this.translateBatch(batch);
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
        targetLang: this.settings?.targetLang ?? 'zh-CN',
        glossary: this.settings?.glossary,
      });
      const byId = new Map(results.map((x) => [x.id, x.text]));
      for (const r of batch) {
        const text = byId.get(r.id);
        if (!text) {
          r.node.setAttribute('data-status', 'error');
          r.node.textContent = '翻译失败';
          continue;
        }
        this.translated.set(r.id, text);
        r.node.setAttribute('data-status', 'done');
        r.node.textContent = text;
      }
    } catch (err) {
      const msg =
        err instanceof TranslateError ? err.message : '翻译失败';
      for (const r of batch) {
        r.node.setAttribute('data-status', 'error');
        r.node.textContent = msg.slice(0, 80);
      }
    } finally {
      for (const r of batch) this.inFlight.delete(r.id);
    }
  }
}
