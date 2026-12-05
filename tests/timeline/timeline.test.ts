import { describe, expect, it } from 'vitest';
import {
  findCueIndexAt,
  mapTranslationsToTimeline,
} from '@/core/timeline';
import type { Sentence } from '@/shared/types';

const sentences: Sentence[] = [
  { id: 0, start: 0, end: 4, text: 'Hello world', cueIndexes: [0] },
  {
    id: 1,
    start: 4,
    end: 8,
    text: 'This is a much longer sentence that will need splitting when translated into a very long Chinese string for testing purposes.',
    cueIndexes: [1],
  },
];

describe('timeline mapping', () => {
  it('covers source range and marks pending when missing translation', () => {
    const cues = mapTranslationsToTimeline(sentences, new Map([[0, '你好世界']]));
    expect(cues.some((c) => c.sentenceId === 0 && c.text === '你好世界')).toBe(
      true,
    );
    expect(cues.some((c) => c.sentenceId === 1 && c.pending)).toBe(true);
  });

  it('splits long translation and avoids overlap', () => {
    const long =
      '这是一段非常非常长的中文翻译，用于测试分行与时间轴拆分是否合理，避免字幕重叠，并且需要超过两行容量。';
    const cues = mapTranslationsToTimeline(
      sentences,
      new Map([
        [0, '你好'],
        [1, long],
      ]),
      { maxLineChars: 16, maxDisplayLines: 2, minCueDisplayMs: 500 },
    );
    for (let i = 1; i < cues.length; i++) {
      expect(cues[i].start).toBeGreaterThanOrEqual(cues[i - 1].end - 1e-6);
    }
    expect(cues.filter((c) => c.sentenceId === 1).length).toBeGreaterThan(1);
  });

  it('binary searches active cue', () => {
    const cues = mapTranslationsToTimeline(
      sentences,
      new Map([
        [0, 'A'],
        [1, 'B'],
      ]),
    );
    const idx = findCueIndexAt(cues, cues[0].start + 0.01);
    expect(idx).toBe(0);
    expect(findCueIndexAt(cues, 999)).toBe(-1);
  });
});
