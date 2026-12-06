import type { MESSAGE_SOURCE } from './constants';

/** Unified caption cue */
export interface Cue {
  start: number;
  end: number;
  text: string;
  words?: Array<{ start: number; end: number; text: string }>;
}

/** Merged sentence built from one or more cues */
export interface Sentence {
  id: number;
  start: number;
  end: number;
  text: string;
  cueIndexes: number[];
}

/** Timed display unit after translation mapping */
export interface DisplayCue {
  id: number;
  start: number;
  end: number;
  /** Primary line (translation or original) */
  text: string;
  /** Optional secondary (original in bilingual mode) */
  original?: string;
  sentenceId?: number;
  pending?: boolean;
}

export type SubtitleStylePreset = 'outline' | 'soft-bg' | 'classic';

export type TranslateChannel = 'basic' | 'advanced';

export type ExtensionStatus =
  | 'idle'
  | 'detecting'
  | 'no_captions'
  | 'reading_captions'
  | 'translating'
  | 'ready'
  | 'translate_failed'
  | 'quota_exceeded'
  | 'missing_api_key'
  | 'unsupported_live'
  | 'unsupported_shorts'
  | 'using_zh_track'
  | 'degraded_dom'
  | 'downloading_model'
  | 'need_model_download'
  | 'translator_unavailable';

export interface CaptionTrackInfo {
  baseUrl: string;
  languageCode: string;
  /** empty = human; asr = auto */
  kind: string;
  name: string;
  isTranslated: boolean;
  vssId?: string;
}

export interface ExtensionSettings {
  enabled: boolean;
  /** basic = Chrome Translator API; advanced = OpenAI-compatible LLM */
  translateChannel: TranslateChannel;
  targetLang: string;
  bilingual: boolean;
  fontSize: number;
  stylePreset: SubtitleStylePreset;
  opacity: number;
  positionBottomPx: number;
  apiBaseUrl: string;
  apiModel: string;
  /** Never log or commit the real key */
  apiKey: string;
  glossary: Record<string, string>;
  preferredTrackKey?: string;
  /** Webpage bilingual reading (原文 + 译文). Default off. */
  pageBilingualEnabled: boolean;
}

export interface RuntimeStateSnapshot {
  status: ExtensionStatus;
  statusDetail?: string;
  translateChannel?: TranslateChannel;
  modelDownloadProgress?: number;
  videoId?: string;
  tracks: CaptionTrackInfo[];
  selectedTrackKey?: string;
  sentenceCount?: number;
  translatedCount?: number;
  cacheHit?: boolean;
  acquisition?: 'intercept' | 'player_url' | 'dom' | 'none';
}

export type RuntimeMessageType =
  | 'PING'
  | 'PONG'
  | 'GET_SETTINGS'
  | 'SET_SETTINGS'
  | 'SETTINGS_UPDATED'
  | 'GET_STATE'
  | 'STATE_UPDATED'
  | 'TRANSLATE_BATCH'
  | 'TRANSLATE_BATCH_RESULT'
  | 'CLEAR_CACHE'
  | 'CACHE_STATS'
  | 'REQUEST_HOST_PERMISSION'
  | 'EXPORT_CAPTIONS'
  | 'RETRANSLATE_SENTENCE'
  | 'SEEK_TO'
  | 'SELECT_TRACK'
  | 'ENSURE_TRANSLATOR_MODEL'
  | 'TRANSLATOR_DOWNLOAD_PROGRESS'
  | 'GET_TRANSLATOR_AVAILABILITY'
  | 'RETRY_TRANSLATE'
  | 'TEST_API'
  | 'ENABLE_PAGE_BILINGUAL'
  | 'INJECT_PAGE_BILINGUAL'
  | 'REQUEST_PAGE_PERMISSION';

export interface RuntimeMessageBase {
  type: RuntimeMessageType;
  requestId?: string;
}

export interface PingMessage extends RuntimeMessageBase {
  type: 'PING';
}

export interface PongMessage extends RuntimeMessageBase {
  type: 'PONG';
  version: string;
}

export interface TranslateBatchMessage extends RuntimeMessageBase {
  type: 'TRANSLATE_BATCH';
  payload: {
    channel: TranslateChannel;
    items: { id: number; text: string }[];
    context?: { prev: string[]; next?: string[] };
    meta?: {
      videoTitle?: string;
      channel?: string;
      description?: string;
    };
    glossary?: Record<string, string>;
    sourceLang?: string;
    targetLang: string;
    apiBaseUrl?: string;
    apiModel?: string;
    apiKey?: string;
  };
}

export interface TranslateBatchResultMessage extends RuntimeMessageBase {
  type: 'TRANSLATE_BATCH_RESULT';
  ok: boolean;
  items?: { id: number; text: string }[];
  error?: string;
  errorCode?: 'quota' | 'timeout' | 'rate_limit' | 'auth' | 'network' | 'invalid' | 'other' | 'unavailable' | 'need_download' | 'downloading';
}

export type RuntimeMessage =
  | PingMessage
  | PongMessage
  | TranslateBatchMessage
  | TranslateBatchResultMessage
  | RuntimeMessageBase;

/** Inject (MAIN) ↔ content (ISOLATED) via window.postMessage */
export type InjectBridgeType =
  | 'INJECT_READY'
  | 'CONTENT_READY'
  | 'TIMEDTEXT_CAPTURE'
  | 'TRACK_LIST'
  | 'PLAYER_STATE'
  | 'COMMAND'
  | 'COMMAND_RESULT'
  | 'DOM_CAPTION';

export interface InjectBridgeEnvelope<T = unknown> {
  source: typeof MESSAGE_SOURCE;
  type: InjectBridgeType;
  payload?: T;
  requestId?: string;
}

export function isInjectBridgeEnvelope(
  value: unknown,
): value is InjectBridgeEnvelope {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return v.source === 'yt-subtitle-translate' && typeof v.type === 'string';
}
