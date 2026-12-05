import type { MESSAGE_SOURCE } from './constants';

/** Unified caption cue (Phase 1+) */
export interface Cue {
  start: number;
  end: number;
  text: string;
  words?: Array<{ start: number; end: number; text: string }>;
}

export type SubtitleStylePreset = 'outline' | 'soft-bg' | 'classic';

export type ExtensionStatus =
  | 'idle'
  | 'no_captions'
  | 'reading_captions'
  | 'translating'
  | 'ready'
  | 'translate_failed'
  | 'quota_exceeded'
  | 'unsupported';

export interface ExtensionSettings {
  enabled: boolean;
  targetLang: string;
  bilingual: boolean;
  fontSize: number;
  stylePreset: SubtitleStylePreset;
  opacity: number;
  /** Populated in later phases via options page → chrome.storage.local */
  apiBaseUrl?: string;
  apiModel?: string;
  /** Never log or commit the real key */
  apiKey?: string;
  glossary?: Record<string, string>;
}

export type RuntimeMessageType =
  | 'PING'
  | 'PONG'
  | 'GET_SETTINGS'
  | 'SETTINGS_UPDATED'
  | 'TRANSLATE_BATCH'
  | 'TRANSLATE_BATCH_RESULT';

export interface RuntimeMessageBase {
  type: RuntimeMessageType;
}

export interface PingMessage extends RuntimeMessageBase {
  type: 'PING';
}

export interface PongMessage extends RuntimeMessageBase {
  type: 'PONG';
  phase: string;
}

export type RuntimeMessage = PingMessage | PongMessage | RuntimeMessageBase;

/** Inject (MAIN) ↔ content (ISOLATED) via window.postMessage */
export type InjectBridgeType =
  | 'INJECT_READY'
  | 'CONTENT_READY'
  | 'PLAYER_EVENT'
  | 'CAPTION_HINT';

export interface InjectBridgeEnvelope<T = unknown> {
  source: typeof MESSAGE_SOURCE;
  type: InjectBridgeType;
  payload?: T;
}

export function isInjectBridgeEnvelope(
  value: unknown,
): value is InjectBridgeEnvelope {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return v.source === 'yt-subtitle-translate' && typeof v.type === 'string';
}
