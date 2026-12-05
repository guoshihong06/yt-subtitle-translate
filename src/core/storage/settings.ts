import { DEFAULTS } from '@/shared/constants';
import type { ExtensionSettings } from '@/shared/types';

const STORAGE_KEY = 'settings_v1';

export const DEFAULT_SETTINGS: ExtensionSettings = {
  enabled: DEFAULTS.enabled,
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
  return {
    ...DEFAULT_SETTINGS,
    ...partial,
    translateChannel:
      partial?.translateChannel === 'advanced' ? 'advanced' : 'basic',
    glossary: {
      ...DEFAULT_SETTINGS.glossary,
      ...(partial?.glossary ?? {}),
    },
  };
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
