import { BASIC_TRANSLATOR_MODEL_ID } from '@/shared/constants';
import { toTranslatorLang } from './langCodes';
import {
  TranslateError,
  type TranslateRequest,
  type TranslateResultItem,
  type Translator,
} from './types';

export type TranslatorAvailability =
  | 'available'
  | 'downloadable'
  | 'downloading'
  | 'unavailable';

type ChromeTranslator = {
  translate: (text: string) => Promise<string>;
  destroy?: () => void;
};

type TranslatorStatic = {
  availability: (opts: {
    sourceLanguage: string;
    targetLanguage: string;
  }) => Promise<TranslatorAvailability>;
  create: (opts: {
    sourceLanguage: string;
    targetLanguage: string;
    monitor?: (m: EventTarget) => void;
  }) => Promise<ChromeTranslator>;
};

/** Live Translator.create() handles in this document, keyed by language pair. */
const handles = new Map<string, ChromeTranslator>();
/** In-flight create() promises so concurrent callers share one instance. */
const creating = new Map<string, Promise<ChromeTranslator>>();

export function getTranslatorStatic(): TranslatorStatic | null {
  const g = globalThis as unknown as { Translator?: TranslatorStatic };
  return g.Translator ?? null;
}

export function isTranslatorApiPresent(): boolean {
  return getTranslatorStatic() != null;
}

export function translatorPairKey(
  sourceLang: string,
  targetLang: string,
): string {
  return `${toTranslatorLang(sourceLang)}→${toTranslatorLang(targetLang)}`;
}

export function isTranslatorQuotaError(message?: string | null): boolean {
  return /translation service count exceeded|exceeded the limitation|ExceedsServiceCountLimitation/i.test(
    message ?? '',
  );
}

/** Test helper: drop cached handles without calling destroy (mocks may omit it). */
export function resetChromeTranslatorHandlesForTests(): void {
  handles.clear();
  creating.clear();
}

export function countCachedChromeTranslators(): number {
  return handles.size;
}

export async function checkTranslatorAvailability(
  sourceLang: string,
  targetLang: string,
): Promise<TranslatorAvailability> {
  const T = getTranslatorStatic();
  if (!T) return 'unavailable';
  const sourceLanguage = toTranslatorLang(sourceLang);
  const targetLanguage = toTranslatorLang(targetLang);
  try {
    return await T.availability({ sourceLanguage, targetLanguage });
  } catch {
    return 'unavailable';
  }
}

export interface EnsureModelOptions {
  sourceLang: string;
  targetLang: string;
  onProgress?: (loaded: number) => void;
}

/**
 * Create or reuse a translator for a language pair in this document.
 * Concurrent callers share one in-flight create(); the result is cached
 * until releaseChromeTranslator() (or a pair replacement) destroys it.
 */
export async function ensureChromeTranslator(
  opts: EnsureModelOptions,
): Promise<ChromeTranslator> {
  const T = getTranslatorStatic();
  if (!T) {
    throw new TranslateError(
      'Translator API missing — need Chrome 138+ desktop',
      'unavailable',
    );
  }
  const sourceLanguage = toTranslatorLang(opts.sourceLang);
  const targetLanguage = toTranslatorLang(opts.targetLang);
  const key = translatorPairKey(opts.sourceLang, opts.targetLang);

  const cached = handles.get(key);
  if (cached) return cached;
  const inflight = creating.get(key);
  if (inflight) return inflight;

  const promise = (async () => {
    const availability = await T.availability({
      sourceLanguage,
      targetLanguage,
    });
    if (availability === 'unavailable') {
      throw new TranslateError(
        `language pair unavailable (${sourceLanguage}→${targetLanguage})`,
        'unavailable',
      );
    }
    try {
      const instance = await T.create({
        sourceLanguage,
        targetLanguage,
        monitor(m) {
          m.addEventListener('downloadprogress', ((e: Event) => {
            const pe = e as ProgressEvent;
            const loaded =
              typeof pe.loaded === 'number' && Number.isFinite(pe.loaded)
                ? pe.loaded
                : 0;
            opts.onProgress?.(loaded);
          }) as EventListener);
        },
      });
      handles.set(key, instance);
      return instance;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (isTranslatorQuotaError(msg)) {
        throw new TranslateError(
          '浏览器翻译实例已达上限，请稍后再试，或关闭其他正在翻译的标签页',
          'quota',
        );
      }
      if (/NotAllowedError|user activation|gesture/i.test(msg)) {
        throw new TranslateError(
          '需要用户手势以下载翻译模型，请在弹窗中点击「下载浏览器翻译模型」',
          'need_download',
        );
      }
      throw new TranslateError(msg.slice(0, 160), 'other');
    }
  })();

  creating.set(key, promise);
  try {
    return await promise;
  } finally {
    if (creating.get(key) === promise) creating.delete(key);
  }
}

export function releaseChromeTranslator(pairKey?: string): void {
  const keys = pairKey ? [pairKey] : [...handles.keys()];
  for (const key of keys) {
    const instance = handles.get(key);
    handles.delete(key);
    try {
      instance?.destroy?.();
    } catch {
      /* already destroyed */
    }
  }
}

export class ChromeBuiltinTranslator implements Translator {
  readonly serviceId = BASIC_TRANSLATOR_MODEL_ID;
  private instance: ChromeTranslator | null = null;
  private pairKey = '';

  constructor(
    private readonly getPair: () => { sourceLang: string; targetLang: string },
  ) {}

  /** Reuse the shared handle; used by ENSURE_TRANSLATOR_MODEL (no extra create). */
  async ensureReady(opts?: {
    sourceLang?: string;
    targetLang?: string;
    onProgress?: (loaded: number) => void;
  }): Promise<void> {
    const sourceLang = opts?.sourceLang ?? this.getPair().sourceLang;
    const targetLang = opts?.targetLang ?? this.getPair().targetLang;
    const key = translatorPairKey(sourceLang, targetLang);
    if (this.instance && this.pairKey === key) return;
    if (this.instance && this.pairKey && this.pairKey !== key) {
      releaseChromeTranslator(this.pairKey);
      this.instance = null;
    }
    this.instance = await ensureChromeTranslator({
      sourceLang,
      targetLang,
      onProgress: opts?.onProgress,
    });
    this.pairKey = key;
  }

  async translate(req: TranslateRequest): Promise<TranslateResultItem[]> {
    if (req.items.length === 0) return [];
    const sourceLang = req.sourceLang ?? this.getPair().sourceLang;
    const targetLang = req.targetLang || this.getPair().targetLang;
    const key = translatorPairKey(sourceLang, targetLang);

    const availability = await checkTranslatorAvailability(
      sourceLang,
      targetLang,
    );
    if (availability === 'unavailable') {
      throw new TranslateError(
        `浏览器不支持该语言对 ${key}`,
        'unavailable',
      );
    }
    if (availability === 'downloadable') {
      throw new TranslateError(
        '需要先下载浏览器翻译模型',
        'need_download',
      );
    }
    if (availability === 'downloading') {
      throw new TranslateError('浏览器翻译模型下载中', 'downloading');
    }

    await this.ensureReady({ sourceLang, targetLang });

    const out: TranslateResultItem[] = [];
    for (const item of req.items) {
      // Sequential — Chrome docs: translations are processed sequentially
      const text = (await this.instance!.translate(item.text)).trim();
      if (!text) {
        throw new TranslateError('empty translation result', 'invalid');
      }
      out.push({ id: item.id, text });
    }
    return out;
  }
}
