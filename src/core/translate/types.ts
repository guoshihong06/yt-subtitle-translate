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

export class TranslateError extends Error {
  constructor(
    message: string,
    readonly code:
      | 'quota'
      | 'timeout'
      | 'rate_limit'
      | 'auth'
      | 'network'
      | 'invalid'
      | 'other'
      | 'unavailable'
      | 'need_download'
      | 'downloading' = 'other',
  ) {
    super(message);
    this.name = 'TranslateError';
  }
}
