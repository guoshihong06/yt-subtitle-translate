import type { Cue } from '@/shared/types';

interface Json3Seg {
  utf8?: string;
  tOffsetMs?: number;
}

interface Json3Event {
  tStartMs?: number;
  dDurationMs?: number;
  segs?: Json3Seg[];
  aAppend?: number;
}

interface Json3Payload {
  events?: Json3Event[];
  wireMagic?: string;
}

function decodeEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/\\n/g, '\n')
    .replace(/\n+/g, ' ')
    .trim();
}

/** Parse YouTube fmt=json3 body into Cue[] */
export function parseJson3(raw: unknown): Cue[] {
  let data: Json3Payload;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    data = JSON.parse(trimmed) as Json3Payload;
  } else if (raw && typeof raw === 'object') {
    data = raw as Json3Payload;
  } else {
    return [];
  }

  const cues: Cue[] = [];
  for (const ev of data.events ?? []) {
    if (ev.aAppend) continue;
    if (!ev.segs || ev.segs.length === 0) continue;
    const startMs = ev.tStartMs ?? 0;
    const durationMs = ev.dDurationMs ?? 0;
    const parts = ev.segs
      .map((s) => s.utf8 ?? '')
      .join('')
      .replace(/\n+/g, ' ')
      .trim();
    if (!parts) continue;

    const words = ev.segs
      .filter((s) => (s.utf8 ?? '').trim().length > 0)
      .map((s) => {
        const wStart = (startMs + (s.tOffsetMs ?? 0)) / 1000;
        return {
          start: wStart,
          end: wStart,
          text: decodeEntities(s.utf8 ?? ''),
        };
      });

    // Approximate word ends from next offset or event end
    for (let i = 0; i < words.length; i++) {
      const next = words[i + 1];
      words[i].end = next
        ? next.start
        : (startMs + Math.max(durationMs, 1)) / 1000;
    }

    cues.push({
      start: startMs / 1000,
      end: (startMs + Math.max(durationMs, 1)) / 1000,
      text: decodeEntities(parts),
      words: words.length > 0 ? words : undefined,
    });
  }
  return cues;
}

/** Parse legacy srv1/srv2/srv3 or timedtext XML */
export function parseTimedtextXml(xml: string): Cue[] {
  const cues: Cue[] = [];
  const textRe =
    /<text\b([^>]*)>([\s\S]*?)<\/text>/gi;
  let match: RegExpExecArray | null;
  while ((match = textRe.exec(xml)) !== null) {
    const attrs = match[1] ?? '';
    const body = match[2] ?? '';
    const startAttr = /start="([^"]+)"/i.exec(attrs)?.[1];
    const durAttr = /dur="([^"]+)"/i.exec(attrs)?.[1];
    if (startAttr == null) continue;
    const start = Number(startAttr);
    const dur = durAttr != null ? Number(durAttr) : 2;
    if (!Number.isFinite(start)) continue;
    const text = decodeEntities(
      body.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
    );
    if (!text) continue;
    cues.push({
      start,
      end: start + (Number.isFinite(dur) && dur > 0 ? dur : 2),
      text,
    });
  }
  return cues;
}

/** Auto-detect json3 vs xml */
export function parseCaptionPayload(raw: string | object): Cue[] {
  if (typeof raw === 'object') {
    return parseJson3(raw);
  }
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      return parseJson3(trimmed);
    } catch {
      /* fall through */
    }
  }
  if (trimmed.includes('<text')) {
    return parseTimedtextXml(trimmed);
  }
  try {
    return parseJson3(trimmed);
  } catch {
    return parseTimedtextXml(trimmed);
  }
}
