import { DEFAULTS } from '@/shared/constants';
import type { DisplayCue, Sentence } from '@/shared/types';

export interface TimelineOptions {
  minCueDisplayMs?: number;
  maxLineChars?: number;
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

const SPLIT_PUNCT = /(?<=[，,、；;：:.!?。！？…])/;

/**
 * Map one translated sentence onto the source time range.
 * Segments are fitted inside [start, end] so min-duration padding cannot
 * push later sentences later (that caused audible "Chinese after English").
 */
export function mapTranslationsToTimeline(
  sentences: Sentence[],
  translations: Map<number, string> | Record<number, string>,
  options: TimelineOptions = {},
): DisplayCue[] {
  const minMs = options.minCueDisplayMs ?? DEFAULTS.minCueDisplayMs;
  const maxLineChars = options.maxLineChars ?? DEFAULTS.maxLineChars;
  const maxLines = options.maxDisplayLines ?? DEFAULTS.maxDisplayLines;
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
    const segments = splitForDisplay(primary, maxLineChars, maxLines);
    const totalChars = segments.reduce((n, t) => n + Math.max(t.length, 1), 0);
    // Keep the natural spoken window; never invent overflow past s.end.
    const span = Math.max(s.end - s.start, 0.05);
    let cursor = s.start;

    for (let i = 0; i < segments.length; i++) {
      const ratio = Math.max(segments[i].length, 1) / totalChars;
      let end: number;
      if (i === segments.length - 1) {
        end = s.start + span;
      } else {
        end = cursor + span * ratio;
        // Soft floor inside the sentence only — borrow from later segments,
        // do not extend past s.end.
        const remainingSegs = segments.length - i;
        const minDur = Math.min(minMs / 1000, span / remainingSegs);
        if (end - cursor < minDur) {
          end = Math.min(cursor + minDur, s.start + span);
        }
      }
      if (end < cursor) end = cursor;
      raw.push({
        id: raw.length,
        start: cursor,
        end,
        text: segments[i],
        original: translated != null ? s.text : undefined,
        sentenceId: s.id,
        pending: translated == null,
      });
      cursor = end;
    }
  }

  return resolveOverlaps(raw, minMs / 1000);
}

function splitForDisplay(
  text: string,
  maxLineChars: number,
  maxLines: number,
): string[] {
  if (text.length <= maxLineChars * maxLines && !/\n/.test(text)) {
    if (text.length <= maxLineChars) return [text];
  }

  const byPunct = text
    .split(SPLIT_PUNCT)
    .map((p) => p.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  let buf = '';
  for (const part of byPunct.length > 1 ? byPunct : [text]) {
    if (!buf) {
      buf = part;
      continue;
    }
    if ((buf + part).length <= maxLineChars) {
      buf += part;
    } else {
      chunks.push(buf);
      buf = part;
    }
  }
  if (buf) chunks.push(buf);

  // Hard wrap leftover long chunks
  const hard: string[] = [];
  for (const c of chunks) {
    if (c.length <= maxLineChars) {
      hard.push(c);
      continue;
    }
    for (let i = 0; i < c.length; i += maxLineChars) {
      hard.push(c.slice(i, i + maxLineChars));
    }
  }

  if (hard.length <= maxLines) return hard;

  // Collapse into maxLines by merging proportionally
  const out: string[] = Array.from({ length: maxLines }, () => '');
  const per = Math.ceil(hard.length / maxLines);
  for (let i = 0; i < hard.length; i++) {
    const bucket = Math.min(Math.floor(i / per), maxLines - 1);
    out[bucket] = out[bucket] ? `${out[bucket]}${hard[i]}` : hard[i];
  }
  return out.filter(Boolean);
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
 * prefer the later cue so the next translation appears slightly early
 * instead of lingering on the previous line.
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
  // Or lead/overlap on a previous cue when time fell in a tiny gap.
  if (hi >= 0) {
    const c = cues[hi];
    if (time >= c.start - lead && time < c.end) return hi;
  }
  return -1;
}
