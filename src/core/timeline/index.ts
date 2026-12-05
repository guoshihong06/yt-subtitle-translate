import { DEFAULTS } from '@/shared/constants';
import type { DisplayCue, Sentence } from '@/shared/types';

export interface TimelineOptions {
  minCueDisplayMs?: number;
  maxLineChars?: number;
  maxDisplayLines?: number;
}

const SPLIT_PUNCT = /(?<=[，,、；;：:.!?。！？…])/;

/**
 * Map one translated sentence onto the source time range.
 * Overly long text is split into ≤ maxDisplayLines segments by punctuation
 * or character ratio; min duration enforced; adjacent ranges de-overlapped.
 */
export function mapTranslationsToTimeline(
  sentences: Sentence[],
  translations: Map<number, string> | Record<number, string>,
  options: TimelineOptions = {},
): DisplayCue[] {
  const minMs = options.minCueDisplayMs ?? DEFAULTS.minCueDisplayMs;
  const maxLineChars = options.maxLineChars ?? DEFAULTS.maxLineChars;
  const maxLines = options.maxDisplayLines ?? DEFAULTS.maxDisplayLines;
  const get =
    translations instanceof Map
      ? (id: number) => translations.get(id)
      : (id: number) => translations[id];

  const raw: DisplayCue[] = [];

  for (const s of sentences) {
    const translated = get(s.id);
    const primary = (translated ?? s.text).trim();
    const segments = splitForDisplay(primary, maxLineChars, maxLines);
    const totalChars = segments.reduce((n, t) => n + Math.max(t.length, 1), 0);
    const span = Math.max(s.end - s.start, minMs / 1000);
    let cursor = s.start;

    for (let i = 0; i < segments.length; i++) {
      const ratio = Math.max(segments[i].length, 1) / totalChars;
      let dur = span * ratio;
      if (i === segments.length - 1) {
        dur = Math.max(s.end - cursor, minMs / 1000);
      } else {
        dur = Math.max(dur, minMs / 1000);
      }
      const end = cursor + dur;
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

function resolveOverlaps(cues: DisplayCue[], minDur: number): DisplayCue[] {
  if (cues.length === 0) return [];
  const sorted = [...cues].sort((a, b) => a.start - b.start || a.end - b.end);
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const cur = sorted[i];
    if (cur.start < prev.end) {
      // Shrink previous if possible, else push current
      const mid = (prev.start + cur.end) / 2;
      if (mid - prev.start >= minDur && cur.end - mid >= minDur) {
        prev.end = mid;
        cur.start = mid;
      } else {
        cur.start = prev.end;
        if (cur.end - cur.start < minDur) {
          cur.end = cur.start + minDur;
        }
      }
    }
  }
  return sorted.map((c, id) => ({ ...c, id }));
}

/** Binary search display cue index for currentTime */
export function findCueIndexAt(
  cues: DisplayCue[],
  time: number,
): number {
  let lo = 0;
  let hi = cues.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const c = cues[mid];
    if (time < c.start) {
      hi = mid - 1;
    } else if (time >= c.end) {
      lo = mid + 1;
    } else {
      return mid;
    }
    if (c.start <= time) ans = mid;
  }
  if (ans >= 0 && time >= cues[ans].start && time < cues[ans].end) return ans;
  return -1;
}
