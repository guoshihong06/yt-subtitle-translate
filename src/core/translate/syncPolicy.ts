import { DEFAULTS } from '@/shared/constants';
import type { Sentence } from '@/shared/types';

export interface SyncPolicyOptions {
  /** Drop / deprioritize cues that ended this many seconds before playhead. */
  dropBehindSec?: number;
  /** Prefer translating cues starting within this many seconds ahead. */
  prefetchLeadSec?: number;
}

export type TranslateBucket = 'active' | 'upcoming' | 'far' | 'past' | 'expired';

/**
 * Classify a sentence relative to the live playhead for translate scheduling.
 * Expired = ended well before playhead (should not block live captions).
 */
export function classifySentenceForTranslate(
  sentence: Sentence,
  playhead: number,
  opts: SyncPolicyOptions = {},
): TranslateBucket {
  const dropBehind = opts.dropBehindSec ?? 2;
  const prefetch = opts.prefetchLeadSec ?? DEFAULTS.prefetchLeadSec;

  if (sentence.start <= playhead && playhead < sentence.end) return 'active';
  if (sentence.end <= playhead - dropBehind) return 'expired';
  if (sentence.end <= playhead) return 'past';
  if (sentence.start - playhead <= prefetch) return 'upcoming';
  return 'far';
}

/**
 * Lower score = translate sooner.
 * Expired cues sort last so a slow Translator cannot stay stuck on the start
 * of the video while the playhead has already moved on.
 */
export function scoreSentenceForTranslate(
  sentence: Sentence,
  playhead: number,
  opts: SyncPolicyOptions = {},
): number {
  const bucket = classifySentenceForTranslate(sentence, playhead, opts);
  switch (bucket) {
    case 'active':
      return -1e6 + sentence.start;
    case 'upcoming':
      return sentence.start - playhead;
    case 'far':
      return 1e6 + (sentence.start - playhead);
    case 'past':
      return 1e8 + (playhead - sentence.end);
    case 'expired':
      return 1e9 + (playhead - sentence.end);
  }
}

/** True when a cue's time window is still relevant for on-screen display. */
export function isCueRelevantAt(
  cue: { start: number; end: number },
  currentTime: number,
  graceSec = 0.35,
): boolean {
  return (
    currentTime + graceSec >= cue.start && currentTime < cue.end + graceSec
  );
}

/**
 * DOM / live-line translations: if the translator finishes after the capture
 * age budget, cache the result but do not paint it as the current caption.
 */
export function shouldApplyLateTranslation(opts: {
  startedAt: number;
  currentTime: number;
  /** Max seconds after capture that a late result may still paint. */
  maxAgeSec?: number;
}): boolean {
  const maxAge = opts.maxAgeSec ?? 2.5;
  if (opts.currentTime + 0.05 < opts.startedAt) {
    // Seeked backward — allow paint; caller should also check seq.
    return true;
  }
  return opts.currentTime - opts.startedAt <= maxAge;
}

/**
 * Build an ordered id list for the translate queue.
 * When there is live/upcoming work, expired backlog is omitted entirely so
 * concurrency slots are not wasted on the beginning of the video.
 */
export function buildTranslateQueueIds(
  sentences: Sentence[],
  playhead: number,
  opts: SyncPolicyOptions & {
    shouldTranslate?: (id: number) => boolean;
    inFlight?: Set<number>;
  } = {},
): number[] {
  const should =
    opts.shouldTranslate ??
    ((_id: number) => true);
  const inFlight = opts.inFlight ?? new Set<number>();

  const pending = sentences.filter(
    (s) => should(s.id) && !inFlight.has(s.id),
  );
  const hasLiveWork = pending.some((s) => {
    const b = classifySentenceForTranslate(s, playhead, opts);
    return b === 'active' || b === 'upcoming' || b === 'far' || b === 'past';
  });

  const ranked = pending
    .filter((s) => {
      if (!hasLiveWork) return true;
      return classifySentenceForTranslate(s, playhead, opts) !== 'expired';
    })
    .sort(
      (a, b) =>
        scoreSentenceForTranslate(a, playhead, opts) -
        scoreSentenceForTranslate(b, playhead, opts),
    )
    .map((s) => s.id);

  return ranked;
}
