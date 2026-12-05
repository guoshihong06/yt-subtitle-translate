import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  dedupeRollingCaptions,
  mergeIntoSentences,
  parseJson3,
  preprocessCaptions,
} from '@/core/captions';

describe('dedupe + merge', () => {
  it('collapses rolling ASR accumulation from en-auto fixture', () => {
    const raw = JSON.parse(
      readFileSync(resolve('tests/fixtures/en-auto.json'), 'utf8'),
    );
    const cues = parseJson3(raw);
    const deduped = dedupeRollingCaptions(cues);
    expect(deduped.length).toBeLessThan(cues.length);
    const joined = deduped.map((c) => c.text).join(' | ');
    // Should not keep every growing prefix as separate final lines only
    expect(deduped.some((c) => c.text.includes('elephants'))).toBe(true);
    expect(joined).toBeTruthy();
  });

  it('merges punctuated human English into fewer sentences', () => {
    const raw = JSON.parse(
      readFileSync(resolve('tests/fixtures/en-manual.json'), 'utf8'),
    );
    const { sentences } = preprocessCaptions(parseJson3(raw));
    expect(sentences.length).toBeGreaterThan(0);
    expect(sentences.length).toBeLessThanOrEqual(parseJson3(raw).length);
    for (const s of sentences) {
      expect(s.end).toBeGreaterThan(s.start);
      expect(s.text.length).toBeGreaterThan(0);
    }
  });

  it('splits on long pause', () => {
    const sentences = mergeIntoSentences(
      [
        { start: 0, end: 1, text: 'hello there' },
        { start: 3.5, end: 4.5, text: 'next idea' },
      ],
      { pauseMergeGapSec: 1 },
    );
    expect(sentences).toHaveLength(2);
  });
});
