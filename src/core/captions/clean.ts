import { DEFAULTS } from '@/shared/constants';
import type { Cue, Sentence } from '@/shared/types';

const SENTENCE_END = /[.!?。！？…]$/;

export interface CleanOptions {
  pauseMergeGapSec?: number;
  maxSentenceChars?: number;
}

/**
 * Remove rolling ASR accumulation where each cue re-includes prior words.
 * Strategy: if cue N's text starts with cue N-1's text (or vice versa as
 * growing prefix), keep only the newest longest unique segment timing.
 */
export function dedupeRollingCaptions(cues: Cue[]): Cue[] {
  if (cues.length === 0) return [];
  const out: Cue[] = [];

  for (const cue of cues) {
    const text = cue.text.replace(/\s+/g, ' ').trim();
    if (!text) continue;

    const prev = out[out.length - 1];
    if (!prev) {
      out.push({ ...cue, text });
      continue;
    }

    const prevText = prev.text;
    // Growing accumulation: new text starts with previous
    if (text.startsWith(prevText) && text.length > prevText.length) {
      const added = text.slice(prevText.length).trim();
      // Extend previous end; replace text with full accumulation for now —
      // sentence merge will handle; for dedupe we replace prev with newest full
      out[out.length - 1] = {
        ...prev,
        end: Math.max(prev.end, cue.end),
        text,
        words: cue.words ?? prev.words,
      };
      if (!added) {
        /* identical */
      }
      continue;
    }

    // New cue is a prefix of previous (rare) — keep longer previous
    if (prevText.startsWith(text) && prevText.length >= text.length) {
      out[out.length - 1] = {
        ...prev,
        end: Math.max(prev.end, cue.end),
      };
      continue;
    }

    // Overlapping window with high token overlap — treat as refresh
    const overlap = tokenOverlapRatio(prevText, text);
    if (overlap >= 0.7 && cue.start < prev.end + 0.5) {
      out[out.length - 1] = {
        start: prev.start,
        end: Math.max(prev.end, cue.end),
        text: text.length >= prevText.length ? text : prevText,
        words: cue.words ?? prev.words,
      };
      continue;
    }

    out.push({ ...cue, text });
  }

  return out;
}

function tokenOverlapRatio(a: string, b: string): number {
  const ta = new Set(a.toLowerCase().split(/\s+/).filter(Boolean));
  const tb = b.toLowerCase().split(/\s+/).filter(Boolean);
  if (ta.size === 0 || tb.length === 0) return 0;
  let hit = 0;
  for (const t of tb) if (ta.has(t)) hit += 1;
  return hit / Math.max(tb.length, 1);
}

/**
 * Merge fragment cues into sentences / semantic chunks.
 */
export function mergeIntoSentences(
  cues: Cue[],
  options: CleanOptions = {},
): Sentence[] {
  const gapSec = options.pauseMergeGapSec ?? DEFAULTS.pauseMergeGapSec;
  const maxChars = options.maxSentenceChars ?? DEFAULTS.maxSentenceChars;
  const sentences: Sentence[] = [];
  let buf: Cue[] = [];
  let bufText = '';

  const flush = () => {
    if (buf.length === 0) return;
    const text = bufText.replace(/\s+/g, ' ').trim();
    if (!text) {
      buf = [];
      bufText = '';
      return;
    }
    sentences.push({
      id: sentences.length,
      start: buf[0].start,
      end: buf[buf.length - 1].end,
      text,
      cueIndexes: buf.map((_, i) => i), // replaced below with absolute
    });
    // Fix cueIndexes to absolute indices stored on cues via side channel
    const absolute = buf.map((c) => (c as Cue & { __idx?: number }).__idx ?? 0);
    sentences[sentences.length - 1].cueIndexes = absolute;
    buf = [];
    bufText = '';
  };

  const indexed = cues.map((c, i) => Object.assign({ ...c }, { __idx: i }));

  for (const cue of indexed) {
    const gap =
      buf.length > 0 ? cue.start - buf[buf.length - 1].end : 0;
    const nextText = bufText
      ? `${bufText} ${cue.text}`.replace(/\s+/g, ' ').trim()
      : cue.text;

    const shouldSplit =
      buf.length > 0 &&
      (gap > gapSec ||
        SENTENCE_END.test(bufText.trim()) ||
        nextText.length > maxChars);

    if (shouldSplit) flush();

    buf.push(cue);
    bufText = bufText
      ? `${bufText} ${cue.text}`.replace(/\s+/g, ' ').trim()
      : cue.text;

    if (SENTENCE_END.test(cue.text.trim()) || bufText.length >= maxChars) {
      flush();
    }
  }
  flush();

  return sentences;
}

/** Full preprocess pipeline for raw cues */
export function preprocessCaptions(
  cues: Cue[],
  options?: CleanOptions,
): { cues: Cue[]; sentences: Sentence[] } {
  const cleaned = dedupeRollingCaptions(cues);
  const sentences = mergeIntoSentences(cleaned, options);
  return { cues: cleaned, sentences };
}
