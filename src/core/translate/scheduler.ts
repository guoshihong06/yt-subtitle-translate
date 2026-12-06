import { DEFAULTS } from '@/shared/constants';
import type { Sentence } from '@/shared/types';
import { TranslateError, type TranslateResultItem, type Translator } from './types';

export interface SchedulerMeta {
  videoTitle?: string;
  channel?: string;
  description?: string;
}

export interface TranslateSchedulerOptions {
  translator: Translator;
  sourceLang?: string;
  targetLang: string;
  glossary?: Record<string, string>;
  meta?: SchedulerMeta;
  firstBatchSize?: number;
  laterBatchSize?: number;
  maxConcurrent?: number;
  maxRetries?: number;
  onProgress?: (translated: Map<number, string>) => void;
  onError?: (err: TranslateError, ids: number[]) => void;
  /** Return false to skip (e.g. already cached) */
  shouldTranslate?: (id: number) => boolean;
}

/**
 * Prefetch translator: prioritize sentences after playhead,
 * first small batch then larger batches, concurrency capped, retries with backoff.
 * When the next untranslated sentence is near the playhead, use batch size 1
 * so the currently audible line is not stuck behind a large batch.
 */
export class TranslateScheduler {
  private readonly translated = new Map<number, string>();
  private readonly inFlight = new Set<number>();
  private readonly failed = new Map<number, string>();
  private queue: number[] = [];
  private active = 0;
  private stopped = false;
  private playhead = 0;
  private sentences: Sentence[] = [];

  constructor(private readonly opts: TranslateSchedulerOptions) {}

  getTranslated(): Map<number, string> {
    return new Map(this.translated);
  }

  getFailed(): Map<number, string> {
    return new Map(this.failed);
  }

  setSentences(sentences: Sentence[]): void {
    this.sentences = sentences;
  }

  seedTranslations(entries: Iterable<[number, string]>): void {
    for (const [id, text] of entries) {
      this.translated.set(id, text);
    }
  }

  setPlayhead(timeSec: number): void {
    this.playhead = timeSec;
    this.rebuildQueue();
    void this.pump();
  }

  start(): void {
    this.stopped = false;
    this.rebuildQueue();
    void this.pump();
  }

  stop(): void {
    this.stopped = true;
    this.queue = [];
  }

  async retranslateOne(id: number): Promise<string | undefined> {
    this.translated.delete(id);
    this.failed.delete(id);
    await this.runBatch([id]);
    return this.translated.get(id);
  }

  private rebuildQueue(): void {
    const should =
      this.opts.shouldTranslate ?? ((id: number) => !this.translated.has(id));

    const pending = this.sentences
      .filter((s) => should(s.id) && !this.inFlight.has(s.id))
      .sort((a, b) => {
        // Prefer: currently playing / imminent first, then upcoming, then past.
        const score = (s: Sentence) => {
          if (s.start <= this.playhead && this.playhead < s.end) return -1e6 + s.start;
          if (s.start >= this.playhead) return s.start - this.playhead;
          return 1e9 + (this.playhead - s.end);
        };
        return score(a) - score(b);
      })
      .map((s) => s.id);

    this.queue = pending;
  }

  private nextBatchSize(): number {
    const first = this.opts.firstBatchSize ?? DEFAULTS.firstBatchSize;
    const later = this.opts.laterBatchSize ?? DEFAULTS.laterBatchSize;
    const headId = this.queue[0];
    if (headId == null) return later;
    const head = this.sentences.find((s) => s.id === headId);
    if (head) {
      // Urgent: now-playing or within ~8s ahead — translate one at a time.
      const imminent =
        (head.start <= this.playhead && this.playhead < head.end) ||
        (head.start >= this.playhead && head.start - this.playhead <= 8);
      if (imminent) return 1;
    }
    return this.translated.size === 0 ? first : later;
  }

  private async pump(): Promise<void> {
    const maxConcurrent =
      this.opts.maxConcurrent ?? DEFAULTS.maxConcurrentTranslate;

    while (!this.stopped && this.active < maxConcurrent && this.queue.length > 0) {
      const batchSize = this.nextBatchSize();
      const batch: number[] = [];
      while (batch.length < batchSize && this.queue.length > 0) {
        const id = this.queue.shift()!;
        if (this.translated.has(id) || this.inFlight.has(id)) continue;
        this.inFlight.add(id);
        batch.push(id);
      }
      if (batch.length === 0) break;
      this.active += 1;
      void this.runBatch(batch).finally(() => {
        this.active -= 1;
        void this.pump();
      });
    }
  }

  private async runBatch(ids: number[]): Promise<void> {
    const maxRetries = this.opts.maxRetries ?? DEFAULTS.translateMaxRetries;
    const items = ids
      .map((id) => {
        const s = this.sentences.find((x) => x.id === id);
        return s ? { id, text: s.text } : null;
      })
      .filter((x): x is { id: number; text: string } => x != null);

    if (items.length === 0) {
      for (const id of ids) this.inFlight.delete(id);
      return;
    }

    const minId = Math.min(...items.map((i) => i.id));
    const prev = this.sentences
      .filter((s) => s.id < minId)
      .slice(-3)
      .map((s) => this.translated.get(s.id) ?? s.text);

    let attempt = 0;
    let lastErr: TranslateError | undefined;
    while (attempt <= maxRetries) {
      try {
        const result = await this.opts.translator.translate({
          items,
          context: { prev },
          meta: this.opts.meta,
          glossary: this.opts.glossary,
          sourceLang: this.opts.sourceLang,
          targetLang: this.opts.targetLang,
        });
        this.acceptResult(items, result);
        for (const id of ids) this.inFlight.delete(id);
        this.opts.onProgress?.(this.getTranslated());
        return;
      } catch (err) {
        lastErr =
          err instanceof TranslateError
            ? err
            : new TranslateError(
                err instanceof Error ? err.message : 'unknown',
              );
        attempt += 1;
        if (attempt <= maxRetries) {
          const backoff = Math.min(8000, 400 * 2 ** (attempt - 1));
          await sleep(backoff);
        }
      }
    }

    // Fail soft: keep original (do not write translation)
    for (const id of ids) {
      this.inFlight.delete(id);
      this.failed.set(id, lastErr?.message ?? 'failed');
    }
    if (lastErr) this.opts.onError?.(lastErr, ids);
  }

  private acceptResult(
    items: { id: number; text: string }[],
    result: TranslateResultItem[],
  ): void {
    const byId = new Map(result.map((r) => [r.id, r.text]));
    if (byId.size !== items.length || items.some((i) => !byId.has(i.id))) {
      throw new TranslateError('result id mismatch', 'invalid');
    }
    for (const item of items) {
      this.translated.set(item.id, byId.get(item.id)!);
      this.failed.delete(item.id);
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
