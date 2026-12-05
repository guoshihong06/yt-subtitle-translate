/**
 * Translator interface for Phase 3+.
 * MVP will ship one adapter (OpenAI-compatible HTTP API).
 * No real adapter or network calls in Phase 0.
 */
export interface TranslateItem {
  id: number;
  text: string;
}

export interface TranslateRequest {
  items: TranslateItem[];
  context?: { prev: string[]; next?: string[] };
  meta?: {
    videoTitle?: string;
    channel?: string;
    description?: string;
  };
  glossary?: Record<string, string>;
  sourceLang?: string;
  targetLang: string;
}

export interface TranslateResultItem {
  id: number;
  text: string;
}

export interface Translator {
  translate(req: TranslateRequest): Promise<TranslateResultItem[]>;
}
