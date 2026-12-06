import { DEFAULTS } from '@/shared/constants';
import type { DisplayCue, Sentence } from '@/shared/types';

export interface TimelineOptions {
  minCueDisplayMs?: number;
  /**
   * @deprecated No longer used for temporal splitting. Overlay wraps with CSS.
   * Kept optional so older call sites do not break.
   */
  maxLineChars?: number;
  /**
   * @deprecated No longer used for temporal splitting. Overlay wraps with CSS.
   */
  maxDisplayLines?: number;
  /** Seconds to open a cue early (display lead). Applied in findCueIndexAt. */
  displayLeadSec?: number;
  /**
   * How to render cues that still lack a translation.
   * - source (default): show original English/source text
   * - blank: show empty primary text so the overlay does not look like
   *   "translation stayed English" while native CC is hidden
   */
  pendingDisplay?: 'source' | 'blank';
}

/**
 * Map each source sentence onto exactly one display cue for its natural
 * [start, end] window. Do not chop by character count — the overlay wraps
 * with CSS. Overlaps are resolved by shrinking the previous cue's end to
 * the next start (never delaying later cues).
 */
export function mapTranslationsToTimeline(
  sentences: Sentence[],
  translations: Map<number, string> | Record<number, string>,
  options: TimelineOptions = {},
): DisplayCue[] {
  const minMs = options.minCueDisplayMs ?? DEFAULTS.minCueDisplayMs;
  const pendingDisplay = options.pendingDisplay ?? 'source';
  const get =
    translations instanceof Map
      ? (id: number) => translations.get(id)
      : (id: number) => translations[id];

  const raw: DisplayCue[] = [];

  for (const s of sentences) {
    const translated = get(s.id);
    const primary = (
      translated ?? (pendingDisplay === 'blank' ? '' : s.text)
    ).trim();
    const end = Math.max(s.end, s.start + 0.05);
    raw.push({
      id: raw.length,
      start: s.start,
      end,
      text: primary,
      original: translated != null ? s.text : undefined,
      sentenceId: s.id,
      pending: translated == null,
    });
  }

  return resolveOverlaps(raw, minMs / 1000);
}

/**
 * De-overlap without delaying later cues: shrink the previous cue's end to
 * the next cue's start whenever possible. That keeps Chinese aligned to
 * sentence.start instead of sliding later through the video.
 */
function resolveOverlaps(cues: DisplayCue[], minDur: number): DisplayCue[] {
  if (cues.length === 0) return [];
  const sorted = [...cues].sort((a, b) => a.start - b.start || a.end - b.end);
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const cur = sorted[i];
    if (cur.start < prev.end) {
      // Prefer not delaying the upcoming cue (speech timing).
      if (cur.start - prev.start >= minDur * 0.35) {
        prev.end = cur.start;
      } else if (cur.end - cur.start >= minDur * 0.35) {
        // Previous is too short to shrink — nudge current start forward slightly
        // but never past its natural mid-point.
        const maxPush = Math.min(prev.end, (cur.start + cur.end) / 2);
        cur.start = maxPush;
        if (cur.end < cur.start) cur.end = cur.start + Math.min(minDur, 0.4);
      } else {
        prev.end = cur.start;
      }
    }
  }
  return sorted.map((c, id) => ({ ...c, id }));
}

/**
 * Find display cue index for currentTime.
 * With leadSec > 0, a cue becomes active leadSec seconds before its start
 * (still ends at cue.end). If the lead window overlaps the previous cue,
 * prefer the later cue so the next line appears slightly early instead of
 * lingering on the previous sentence.
 *
 * Once currentTime >= cue.end and no later cue has started (or entered its
 * lead window), returns -1 so the overlay clears immediately.
 */
export function findCueIndexAt(
  cues: DisplayCue[],
  time: number,
  leadSec: number = DEFAULTS.displayLeadSec,
): number {
  if (cues.length === 0) return -1;
  const lead = Math.max(0, leadSec);

  // Binary search for any cue whose natural range contains time.
  let lo = 0;
  let hi = cues.length - 1;
  let exact = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const c = cues[mid];
    if (time < c.start) {
      hi = mid - 1;
    } else if (time >= c.end) {
      lo = mid + 1;
    } else {
      exact = mid;
      break;
    }
  }

  // Check whether a later cue is within its lead window.
  let upcoming = -1;
  // Candidate starts at lo after the search (first cue with start > time),
  // or exact+1 when we hit an exact match.
  const from = exact >= 0 ? exact + 1 : lo;
  for (let i = from; i < cues.length; i++) {
    const c = cues[i];
    if (c.start - lead > time) break;
    if (time < c.end) upcoming = i;
  }

  if (upcoming >= 0) return upcoming;
  if (exact >= 0) return exact;

  // Pure lead into the first future cue (gap before it).
  if (from < cues.length) {
    const c = cues[from];
    if (time >= c.start - lead && time < c.end) return from;
  }
  // Or lead/overlap on a previous cue when time fell in a tiny gap —
  // never past that cue's end.
  if (hi >= 0) {
    const c = cues[hi];
    if (time >= c.start - lead && time < c.end) return hi;
  }
  return -1;
}
