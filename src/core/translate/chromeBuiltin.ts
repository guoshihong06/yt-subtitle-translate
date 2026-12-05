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

export function getTranslatorStatic(): TranslatorStatic | null {
  const g = globalThis as unknown as { Translator?: TranslatorStatic };
  return g.Translator ?? null;
}

export function isTranslatorApiPresent(): boolean {
  return getTranslatorStatic() != null;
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
 * Create a translator (may download language packs).
 * Call from a user-gesture context when availability is downloadable/downloading.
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
  const availability = await T.availability({ sourceLanguage, targetLanguage });
  if (availability === 'unavailable') {
    throw new TranslateError(
      `language pair unavailable (${sourceLanguage}→${targetLanguage})`,
      'unavailable',
    );
  }

  try {
    return await T.create({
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
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/NotAllowedError|user activation|gesture/i.test(msg)) {
      throw new TranslateError(
        '需要用户手势以下载翻译模型，请在弹窗中点击「下载浏览器翻译模型」',
        'need_download',
      );
    }
    throw new TranslateError(msg.slice(0, 160), 'other');
  }
}

export class ChromeBuiltinTranslator implements Translator {
  readonly serviceId = BASIC_TRANSLATOR_MODEL_ID;
  private instance: ChromeTranslator | null = null;
  private pairKey = '';

  constructor(
    private readonly getPair: () => { sourceLang: string; targetLang: string },
  ) {}

  async translate(req: TranslateRequest): Promise<TranslateResultItem[]> {
    if (req.items.length === 0) return [];
    const sourceLang = req.sourceLang ?? this.getPair().sourceLang;
    const targetLang = req.targetLang || this.getPair().targetLang;
    const key = `${toTranslatorLang(sourceLang)}→${toTranslatorLang(targetLang)}`;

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

    if (!this.instance || this.pairKey !== key) {
      this.instance = await ensureChromeTranslator({
        sourceLang,
        targetLang,
      });
      this.pairKey = key;
    }

    const out: TranslateResultItem[] = [];
    for (const item of req.items) {
      // Sequential — Chrome docs: translations are processed sequentially
      const text = (await this.instance.translate(item.text)).trim();
      if (!text) {
        throw new TranslateError('empty translation result', 'invalid');
      }
      out.push({ id: item.id, text });
    }
    return out;
  }
}

