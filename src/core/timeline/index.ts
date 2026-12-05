/**
 * Map translated sentences back onto the timeline — Phase 2.
 */
import type { Cue } from '@/shared/types';

export interface TimedText {
  start: number;
  end: number;
  text: string;
}

/** Phase 0 stub */
export function mapTranslationToTimeline(
  _cues: Cue[],
  _translated: string[],
): TimedText[] {
  return [];
}
