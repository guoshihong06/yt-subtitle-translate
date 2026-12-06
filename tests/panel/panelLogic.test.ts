import { describe, expect, it } from 'vitest';
import {
  canExportCaptions,
  filterPanelSentences,
  findActiveSentenceIndex,
  formatPanelTime,
  resolvePanelEmptyState,
  seekTimeForSentence,
} from '@/content/panel/panelLogic';
import type { Sentence } from '@/shared/types';

const sentences: Sentence[] = [
  { id: 10, start: 0, end: 2.5, text: 'Hello world', cueIndexes: [0] },
  {
    id: 11,
    start: 2.5,
    end: 5,
    text: 'Second line about Chrome',
    cueIndexes: [1],
  },
  {
    id: 12,
    start: 65,
    end: 70,
    text: 'Later cue',
    cueIndexes: [2],
  },
];

describe('panelLogic', () => {
  it('formats panel timestamps', () => {
    expect(formatPanelTime(0)).toBe('0:00');
    expect(formatPanelTime(65)).toBe('1:05');
    expect(formatPanelTime(3661)).toBe('1:01:01');
  });

  it('filters by original, translation, and timestamp', () => {
    const translations = new Map([
      [10, '你好世界'],
      [11, '关于浏览器的第二行'],
    ]);
    expect(filterPanelSentences(sentences, translations, '  ')).toHaveLength(3);
    expect(filterPanelSentences(sentences, translations, 'chrome')).toEqual([
      sentences[1],
    ]);
    expect(filterPanelSentences(sentences, translations, '你好')).toEqual([
      sentences[0],
    ]);
    expect(filterPanelSentences(sentences, translations, '1:05')).toEqual([
      sentences[2],
    ]);
  });

  it('finds active sentence for playhead highlight', () => {
    expect(findActiveSentenceIndex(sentences, 1)).toBe(0);
    expect(findActiveSentenceIndex(sentences, 2.5)).toBe(1);
    expect(findActiveSentenceIndex(sentences, 4.9)).toBe(1);
    // Gap after second sentence → stay on latest started
    expect(findActiveSentenceIndex(sentences, 20)).toBe(1);
    expect(findActiveSentenceIndex(sentences, 66)).toBe(2);
    expect(findActiveSentenceIndex([], 1)).toBe(-1);
  });

  it('returns sentence start as seek target', () => {
    expect(seekTimeForSentence(sentences[1])).toBe(2.5);
    expect(seekTimeForSentence({ ...sentences[0], start: -1 })).toBe(0);
  });

  it('guards empty export', () => {
    expect(canExportCaptions(0)).toBe(false);
    expect(canExportCaptions(3)).toBe(true);
  });

  it('resolves empty / loading / no-captions / no-match states', () => {
    expect(
      resolvePanelEmptyState({
        sentenceCount: 3,
        filteredCount: 3,
        status: 'ready',
        hasQuery: false,
      }),
    ).toBeNull();

    expect(
      resolvePanelEmptyState({
        sentenceCount: 3,
        filteredCount: 0,
        status: 'ready',
        hasQuery: true,
      })?.kind,
    ).toBe('no_match');

    expect(
      resolvePanelEmptyState({
        sentenceCount: 0,
        filteredCount: 0,
        status: 'no_captions',
        hasQuery: false,
      })?.kind,
    ).toBe('no_captions');

    expect(
      resolvePanelEmptyState({
        sentenceCount: 0,
        filteredCount: 0,
        status: 'reading_captions',
        hasQuery: false,
      })?.kind,
    ).toBe('loading');

    expect(
      resolvePanelEmptyState({
        sentenceCount: 0,
        filteredCount: 0,
        status: 'translate_failed',
        hasQuery: false,
      })?.kind,
    ).toBe('error');
  });
});
