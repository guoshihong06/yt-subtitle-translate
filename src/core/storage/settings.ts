import { DEFAULTS } from '@/shared/constants';
import type { ExtensionSettings } from '@/shared/types';

export const SETTINGS_STORAGE_KEY = 'settings_v1';
const STORAGE_KEY = SETTINGS_STORAGE_KEY;

export const DEFAULT_SETTINGS: ExtensionSettings = {
  enabled: DEFAULTS.enabled,
  pageBilingualEnabled: DEFAULTS.pageBilingualEnabled,
  translateChannel: DEFAULTS.translateChannel,
  targetLang: DEFAULTS.targetLang,
  bilingual: DEFAULTS.bilingual,
  fontSize: DEFAULTS.fontSize,
  stylePreset: DEFAULTS.stylePreset,
  opacity: DEFAULTS.opacity,
  positionBottomPx: DEFAULTS.positionBottomPx,
  apiBaseUrl: '',
  apiModel: '',
  apiKey: '',
  glossary: {},
};

export function mergeSettings(
  partial?: Partial<ExtensionSettings> | null,
): ExtensionSettings {
  const merged: ExtensionSettings = {
    ...DEFAULT_SETTINGS,
    ...partial,
    translateChannel:
      partial?.translateChannel === 'advanced' ? 'advanced' : 'basic',
    glossary: {
      ...DEFAULT_SETTINGS.glossary,
      ...(partial?.glossary ?? {}),
    },
  };
  // Coerce booleans after spread so omitted fields keep defaults / prior values
  // when callers pass a full object (saveSettings always does).
  merged.enabled = Boolean(merged.enabled);
  merged.bilingual = Boolean(merged.bilingual);
  merged.pageBilingualEnabled = Boolean(merged.pageBilingualEnabled);
  return merged;
}

export async function loadSettings(): Promise<ExtensionSettings> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) {
    return { ...DEFAULT_SETTINGS };
  }
  const data = await chrome.storage.local.get(STORAGE_KEY);
  return mergeSettings(
    data[STORAGE_KEY] as Partial<ExtensionSettings> | undefined,
  );
}

export async function saveSettings(
  patch: Partial<ExtensionSettings>,
): Promise<ExtensionSettings> {
  const current = await loadSettings();
  const next = mergeSettings({ ...current, ...patch });
  await chrome.storage.local.set({ [STORAGE_KEY]: next });
  return next;
}

/** Redacted view for logging / UI dumps — never include apiKey */
export function redactSettings(
  s: ExtensionSettings,
): Omit<ExtensionSettings, 'apiKey'> & { apiKeySet: boolean } {
  const { apiKey, ...rest } = s;
  return { ...rest, apiKeySet: Boolean(apiKey) };
}
