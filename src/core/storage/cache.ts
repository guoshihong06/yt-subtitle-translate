import {
  ADVANCED_TRANSLATOR_SERVICE_ID,
  DEFAULTS,
  PROMPT_VERSION,
} from '@/shared/constants';
import type { TranslateChannel } from '@/shared/types';

const DB_NAME = 'yt-subtitle-translate';
const DB_VERSION = 1;
const STORE = 'translations';

export interface CacheEntry {
  key: string;
  videoId: string;
  trackKey: string;
  sourceLang: string;
  targetLang: string;
  service: string;
  model: string;
  promptVersion: string;
  channel?: TranslateChannel;
  translations: Record<string, string>;
  sentences?: Array<{ id: number; start: number; end: number; text: string }>;
  updatedAt: number;
  byteSize: number;
}

export function buildCacheKey(parts: {
  videoId: string;
  trackKey: string;
  sourceLang: string;
  targetLang: string;
  channel: TranslateChannel;
  service?: string;
  model: string;
  promptVersion?: string;
}): string {
  const service =
    parts.service ??
    (parts.channel === 'basic'
      ? 'chrome-translator'
      : ADVANCED_TRANSLATOR_SERVICE_ID);
  return [
    parts.channel,
    parts.videoId,
    parts.trackKey,
    parts.sourceLang,
    parts.targetLang,
    service,
    parts.model,
    parts.promptVersion ??
      (parts.channel === 'basic' ? 'builtin-v1' : PROMPT_VERSION),
  ].join('::');
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('indexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'key' });
        store.createIndex('updatedAt', 'updatedAt');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('idb open failed'));
  });
}

function estimateBytes(entry: Omit<CacheEntry, 'byteSize'>): number {
  return new Blob([JSON.stringify(entry)]).size;
}

export async function getCacheEntry(
  key: string,
): Promise<CacheEntry | undefined> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).get(key);
      req.onsuccess = () => resolve(req.result as CacheEntry | undefined);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return undefined;
  }
}

export async function putCacheEntry(
  entry: Omit<CacheEntry, 'byteSize' | 'updatedAt'> & {
    updatedAt?: number;
    byteSize?: number;
  },
): Promise<void> {
  const full: CacheEntry = {
    ...entry,
    updatedAt: entry.updatedAt ?? Date.now(),
    byteSize: 0,
  };
  full.byteSize = estimateBytes(full);

  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(full);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  await enforceQuota(DEFAULTS.cacheMaxBytes);
}

export async function clearCache(): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    /* ignore */
  }
}

export async function cacheStats(): Promise<{ count: number; bytes: number }> {
  try {
    const db = await openDb();
    const entries = await new Promise<CacheEntry[]>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).getAll();
      req.onsuccess = () => resolve((req.result as CacheEntry[]) ?? []);
      req.onerror = () => reject(req.error);
    });
    return {
      count: entries.length,
      bytes: entries.reduce((n, e) => n + (e.byteSize || 0), 0),
    };
  } catch {
    return { count: 0, bytes: 0 };
  }
}

async function enforceQuota(maxBytes: number): Promise<void> {
  const db = await openDb();
  const entries = await new Promise<CacheEntry[]>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).getAll();
    req.onsuccess = () => resolve((req.result as CacheEntry[]) ?? []);
    req.onerror = () => reject(req.error);
  });
  let total = entries.reduce((n, e) => n + (e.byteSize || 0), 0);
  if (total <= maxBytes) return;
  const sorted = [...entries].sort((a, b) => a.updatedAt - b.updatedAt);
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    for (const e of sorted) {
      if (total <= maxBytes) break;
      store.delete(e.key);
      total -= e.byteSize || 0;
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
