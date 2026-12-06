import { DEFAULTS } from '@/shared/constants';
import type { Sentence } from '@/shared/types';
import {
  buildTranslateQueueIds,
  classifySentenceForTranslate,
  type SyncPolicyOptions,
} from './syncPolicy';
import { TranslateError, type TranslateResultItem, type Translator } from './types';

export interface SchedulerMeta {
  videoTitle?: string;
  channel?: string;
  description?: string;
}

export interface TranslateSchedulerOptions extends SyncPolicyOptions {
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
 * Prefetch translator: prioritize the active / upcoming window, skip an
 * expired backlog while live work remains, first small batch then larger
 * batches, concurrency capped, retries with backoff.
 *
 * In-flight batches are not abortable (network / Translator API), but:
 * - new batches never pull expired ids while live work is pending
 * - seek bumps a generation so late results still cache but the queue
 *   immediately retargets the new playhead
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
  /** Bumped on seek so late batch completions re-pump against the new head. */
  private seekGeneration = 0;

  constructor(private readonly opts: TranslateSchedulerOptions) {}

  getTranslated(): Map<number, string> {
    return new Map(this.translated);
  }

  getFailed(): Map<number, string> {
    return new Map(this.failed);
  }

  getPlayhead(): number {
    return this.playhead;
  }

  getSeekGeneration(): number {
    return this.seekGeneration;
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

  /**
   * Seek: retarget queue immediately. In-flight requests still finish and
   * cache, but the next free slot translates the new current / upcoming cues.
   */
  onSeek(timeSec: number): void {
    this.seekGeneration += 1;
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
    await this.runBatch([id], this.seekGeneration);
    return this.translated.get(id);
  }

  private policy(): SyncPolicyOptions {
    return {
      dropBehindSec: this.opts.dropBehindSec ?? 2,
      prefetchLeadSec: this.opts.prefetchLeadSec ?? DEFAULTS.prefetchLeadSec,
    };
  }

  private rebuildQueue(): void {
    const should =
      this.opts.shouldTranslate ??
      ((id: number) => !this.translated.has(id));

    this.queue = buildTranslateQueueIds(this.sentences, this.playhead, {
      ...this.policy(),
      shouldTranslate: should,
      inFlight: this.inFlight,
    });
  }

  private nextBatchSize(): number {
    const first = this.opts.firstBatchSize ?? DEFAULTS.firstBatchSize;
    const later = this.opts.laterBatchSize ?? DEFAULTS.laterBatchSize;
    const headId = this.queue[0];
    if (headId == null) return later;
    const head = this.sentences.find((s) => s.id === headId);
    if (head) {
      const bucket = classifySentenceForTranslate(
        head,
        this.playhead,
        this.policy(),
      );
      // Urgent: now-playing or near-ahead — translate one at a time.
      if (bucket === 'active' || bucket === 'upcoming') {
        if (
          bucket === 'active' ||
          head.start - this.playhead <= 8
        ) {
          return 1;
        }
      }
    }
    return this.translated.size === 0 ? first : later;
  }

  private takeNextBatch(batchSize: number): number[] {
    const batch: number[] = [];
    const policy = this.policy();
    const hasLiveInQueue = this.queue.some((id) => {
      const s = this.sentences.find((x) => x.id === id);
      if (!s) return false;
      const b = classifySentenceForTranslate(s, this.playhead, policy);
      return b === 'active' || b === 'upcoming' || b === 'far' || b === 'past';
    });

    while (batch.length < batchSize && this.queue.length > 0) {
      const id = this.queue.shift()!;
      if (this.translated.has(id) || this.inFlight.has(id)) continue;
      const s = this.sentences.find((x) => x.id === id);
      if (!s) continue;
      const bucket = classifySentenceForTranslate(s, this.playhead, policy);
      // Never start translating an expired backlog while live work remains.
      if (bucket === 'expired' && hasLiveInQueue) continue;
      this.inFlight.add(id);
      batch.push(id);
    }
    return batch;
  }

  private async pump(): Promise<void> {
    const maxConcurrent =
      this.opts.maxConcurrent ?? DEFAULTS.maxConcurrentTranslate;

    while (!this.stopped && this.active < maxConcurrent && this.queue.length > 0) {
      const batchSize = this.nextBatchSize();
      const batch = this.takeNextBatch(batchSize);
      if (batch.length === 0) break;
      const generation = this.seekGeneration;
      this.active += 1;
      void this.runBatch(batch, generation).finally(() => {
        this.active -= 1;
        // After any batch (including ones started before a seek), rebuild so
        // the free slot picks the current playhead window — not the old backlog.
        if (!this.stopped) {
          this.rebuildQueue();
          void this.pump();
        }
      });
    }
  }

  private async runBatch(ids: number[], generation: number): Promise<void> {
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
        // Always cache progress. Display layer binds to currentTime separately;
        // seek generation only affects which ids we schedule next.
        this.opts.onProgress?.(this.getTranslated());
        void generation; // retained for call-site clarity / future abort hooks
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
