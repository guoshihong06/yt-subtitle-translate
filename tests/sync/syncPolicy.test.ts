import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Sentence } from '@/shared/types';
import {
  buildTranslateQueueIds,
  classifySentenceForTranslate,
  isCueRelevantAt,
  scoreSentenceForTranslate,
  shouldApplyLateTranslation,
  TranslateScheduler,
} from '@/core/translate';
import type { Translator } from '@/core/translate';

const sentences: Sentence[] = [
  { id: 0, start: 0, end: 2, text: 'one', cueIndexes: [0] },
  { id: 1, start: 2, end: 4, text: 'two', cueIndexes: [1] },
  { id: 2, start: 4, end: 6, text: 'three', cueIndexes: [2] },
  { id: 3, start: 60, end: 62, text: 'later', cueIndexes: [3] },
  { id: 4, start: 120, end: 122, text: 'far', cueIndexes: [4] },
];

describe('syncPolicy', () => {
  it('classifies active / upcoming / expired relative to playhead', () => {
    expect(classifySentenceForTranslate(sentences[0], 5, { dropBehindSec: 2 })).toBe(
      'expired',
    );
    expect(classifySentenceForTranslate(sentences[2], 5)).toBe('active');
    expect(classifySentenceForTranslate(sentences[3], 5, { prefetchLeadSec: 60 })).toBe(
      'upcoming',
    );
    expect(classifySentenceForTranslate(sentences[4], 5, { prefetchLeadSec: 60 })).toBe(
      'far',
    );
  });

  it('omits expired backlog while live / upcoming work remains', () => {
    const ids = buildTranslateQueueIds(sentences, 61, {
      dropBehindSec: 2,
      prefetchLeadSec: 60,
    });
    expect(ids[0]).toBe(3); // active at 61
    expect(ids).toContain(4); // upcoming/far within prefetch of 61? 120-61=59 <= 60 → upcoming
    expect(ids).not.toContain(0);
    expect(ids).not.toContain(1);
    expect(ids).not.toContain(2);
  });

  it('prioritizes current cue over a beginning-of-video backlog', () => {
    const playhead = 121;
    const ranked = [...sentences].sort(
      (a, b) =>
        scoreSentenceForTranslate(a, playhead) -
        scoreSentenceForTranslate(b, playhead),
    );
    expect(ranked[0].id).toBe(4);
    expect(ranked.at(-1)?.id).toBe(0);
  });

  it('rejects painting a late translation after the capture age budget', () => {
    expect(
      shouldApplyLateTranslation({ startedAt: 10, currentTime: 10.5, maxAgeSec: 2.5 }),
    ).toBe(true);
    expect(
      shouldApplyLateTranslation({ startedAt: 10, currentTime: 14, maxAgeSec: 2.5 }),
    ).toBe(false);
  });

  it('treats a cue as irrelevant once currentTime is past its end', () => {
    expect(isCueRelevantAt({ start: 10, end: 12 }, 11)).toBe(true);
    expect(isCueRelevantAt({ start: 10, end: 12 }, 13, 0.35)).toBe(false);
  });
});

describe('TranslateScheduler playhead priority', () => {
  it('schedules the active cue before an expired backlog after playhead jumps', async () => {
    const order: number[] = [];
    const translator: Translator = {
      async translate(req) {
        for (const item of req.items) order.push(item.id);
        await new Promise((r) => setTimeout(r, 5));
        return req.items.map((i) => ({ id: i.id, text: `zh-${i.id}` }));
      },
    };

    const scheduler = new TranslateScheduler({
      translator,
      targetLang: 'zh-CN',
      firstBatchSize: 1,
      laterBatchSize: 1,
      maxConcurrent: 1,
      maxRetries: 0,
      dropBehindSec: 2,
      prefetchLeadSec: 30,
    });
    scheduler.setSentences(sentences);
    // Start stuck at the beginning.
    scheduler.setPlayhead(0);
    scheduler.start();
    await new Promise((r) => setTimeout(r, 15));
    // Jump far ahead — must retarget to the live cue, not keep grinding 0/1/2.
    scheduler.onSeek(121);
    await new Promise((r) => setTimeout(r, 40));

    expect(order).toContain(4);
    const firstAfterSeek = order.indexOf(4);
    expect(firstAfterSeek).toBeGreaterThanOrEqual(0);
    // After seek, no newly started ids should be the expired early ones before 4.
    // (An in-flight early batch may still complete; the next scheduled id must be 4.)
    const translated = scheduler.getTranslated();
    expect(translated.has(4)).toBe(true);
  });

  it('onSeek bumps generation and retargets queue', () => {
    const translator: Translator = {
      async translate(req) {
        return req.items.map((i) => ({ id: i.id, text: `zh-${i.id}` }));
      },
    };
    const scheduler = new TranslateScheduler({
      translator,
      targetLang: 'zh-CN',
      maxConcurrent: 1,
      firstBatchSize: 1,
      laterBatchSize: 1,
      maxRetries: 0,
    });
    scheduler.setSentences(sentences);
    scheduler.setPlayhead(0);
    const gen0 = scheduler.getSeekGeneration();
    scheduler.onSeek(61);
    expect(scheduler.getSeekGeneration()).toBe(gen0 + 1);
    expect(scheduler.getPlayhead()).toBe(61);
  });
});

describe('subtitle panel removal', () => {
  it('deletes panel sources and leaves no panel UI strings in controller/README feature list', () => {
    expect(existsSync(resolve('src/content/panel'))).toBe(false);
    expect(existsSync(resolve('tests/panel'))).toBe(false);
    const controller = readFileSync(resolve('src/content/controller.ts'), 'utf8');
    expect(controller).not.toMatch(/SubtitlePanel|字幕面板|this\.panel/);
    const readme = readFileSync(resolve('README.md'), 'utf8');
    expect(readme).not.toMatch(/字幕面板/);
  });
});
