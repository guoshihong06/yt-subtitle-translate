/**
 * chrome.storage.local settings + IndexedDB caption cache — Phase 3–4.
 */
import { DEFAULTS } from '@/shared/constants';
import type { ExtensionSettings } from '@/shared/types';

export const DEFAULT_SETTINGS: ExtensionSettings = {
  enabled: true,
  targetLang: DEFAULTS.targetLang,
  bilingual: DEFAULTS.bilingual,
  fontSize: DEFAULTS.fontSize,
  stylePreset: DEFAULTS.stylePreset,
  opacity: DEFAULTS.opacity,
};

/** Phase 0: in-memory defaults only; no chrome.storage round-trip yet */
export async function getSettings(): Promise<ExtensionSettings> {
  return { ...DEFAULT_SETTINGS };
}
