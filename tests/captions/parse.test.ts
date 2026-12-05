import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseCaptionPayload, parseJson3 } from '@/core/captions';

function loadFixture(name: string) {
  return JSON.parse(
    readFileSync(resolve('tests/fixtures', name), 'utf8'),
  ) as { events: unknown[]; provenance: string };
}

describe('parseJson3', () => {
  it('parses synthesized en-manual fixture', () => {
    const raw = loadFixture('en-manual.json');
    expect(raw.provenance).toBe('synthesized');
    const cues = parseJson3(raw);
    expect(cues.length).toBeGreaterThan(0);
    expect(cues[0].text).toContain('strangers');
    expect(cues[0].end).toBeGreaterThan(cues[0].start);
  });

  it('parses ja and ko fixtures', () => {
    expect(parseJson3(loadFixture('ja.json')).length).toBe(4);
    expect(parseJson3(loadFixture('ko.json')).length).toBe(4);
  });

  it('parses timedtext xml', () => {
    const xml = `<?xml version="1.0"?><transcript>
      <text start="1.0" dur="2.0">Hello &amp; welcome</text>
      <text start="3.5" dur="1.5">World</text>
    </transcript>`;
    const cues = parseCaptionPayload(xml);
    expect(cues).toHaveLength(2);
    expect(cues[0].text).toBe('Hello & welcome');
    expect(cues[0].start).toBe(1);
    expect(cues[0].end).toBe(3);
  });
});
