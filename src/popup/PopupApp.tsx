import { useCallback, useEffect, useState } from 'react';
import {
  EXTENSION_NAME,
  EXTENSION_VERSION,
  PHASE_LABEL,
  STATUS_LABELS,
} from '@/shared/constants';
import type {
  CaptionTrackInfo,
  ExtensionSettings,
  RuntimeStateSnapshot,
  SubtitleStylePreset,
} from '@/shared/types';
import { trackKey } from '@/core/captions';

const emptySettings: ExtensionSettings = {
  enabled: true,
  targetLang: 'zh-CN',
  bilingual: false,
  fontSize: 20,
  stylePreset: 'outline',
  opacity: 1,
  positionBottomPx: 64,
  apiBaseUrl: '',
  apiModel: '',
  apiKey: '',
  glossary: {},
};

export function PopupApp() {
  const [settings, setSettings] = useState<ExtensionSettings>(emptySettings);
  const [state, setState] = useState<RuntimeStateSnapshot | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    const s = await chrome.runtime.sendMessage({ type: 'GET_SETTINGS' });
    if (s?.settings) setSettings(s.settings);
    const st = await chrome.runtime.sendMessage({ type: 'GET_STATE' });
    if (st?.state) setState(st.state);
    else {
      // Ask active tab directly
      const [tab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
        url: ['https://www.youtube.com/*', 'https://youtube.com/*'],
      });
      if (tab?.id != null) {
        try {
          const res = await chrome.tabs.sendMessage(tab.id, { type: 'GET_STATE' });
          if (res?.state) setState(res.state);
        } catch {
          setState(null);
        }
      }
    }
  }, []);

  useEffect(() => {
    void refresh();
    const id = window.setInterval(() => void refresh(), 2000);
    return () => clearInterval(id);
  }, [refresh]);

  async function patch(partial: Partial<ExtensionSettings>) {
    setBusy(true);
    try {
      const res = await chrome.runtime.sendMessage({
        type: 'SET_SETTINGS',
        payload: partial,
      });
      if (res?.settings) setSettings(res.settings);
    } finally {
      setBusy(false);
    }
  }

  const statusText = state
    ? state.statusDetail || STATUS_LABELS[state.status] || state.status
    : '未检测到 YouTube 标签页';

  return (
    <div className="popup">
      <header className="popup__header">
        <h1>{EXTENSION_NAME}</h1>
        <span className="badge">{PHASE_LABEL}</span>
      </header>
      <p className="muted">v{EXTENSION_VERSION}</p>

      <section className="card">
        <label className="row">
          <span>启用翻译</span>
          <input
            type="checkbox"
            checked={settings.enabled}
            disabled={busy}
            onChange={(e) => void patch({ enabled: e.target.checked })}
          />
        </label>
        <label className="row">
          <span>目标语言</span>
          <select
            value={settings.targetLang}
            disabled={busy}
            onChange={(e) => void patch({ targetLang: e.target.value })}
          >
            <option value="zh-CN">简体中文</option>
          </select>
        </label>
        <label className="row">
          <span>显示模式</span>
          <select
            value={settings.bilingual ? 'bilingual' : 'zh-only'}
            disabled={busy}
            onChange={(e) =>
              void patch({ bilingual: e.target.value === 'bilingual' })
            }
          >
            <option value="zh-only">仅中文</option>
            <option value="bilingual">双语</option>
          </select>
        </label>
        <label className="row">
          <span>字号</span>
          <input
            type="range"
            min={14}
            max={40}
            value={settings.fontSize}
            disabled={busy}
            onChange={(e) => void patch({ fontSize: Number(e.target.value) })}
          />
          <span>{settings.fontSize}</span>
        </label>
        <label className="row">
          <span>上移</span>
          <input
            type="range"
            min={24}
            max={200}
            value={settings.positionBottomPx}
            disabled={busy}
            onChange={(e) =>
              void patch({ positionBottomPx: Number(e.target.value) })
            }
          />
        </label>
        <label className="row">
          <span>样式</span>
          <select
            value={settings.stylePreset}
            disabled={busy}
            onChange={(e) =>
              void patch({
                stylePreset: e.target.value as SubtitleStylePreset,
              })
            }
          >
            <option value="outline">描边</option>
            <option value="soft-bg">轻底色</option>
            <option value="classic">经典底</option>
          </select>
        </label>
        <label className="row">
          <span>透明度</span>
          <input
            type="range"
            min={0.4}
            max={1}
            step={0.05}
            value={settings.opacity}
            disabled={busy}
            onChange={(e) => void patch({ opacity: Number(e.target.value) })}
          />
        </label>
      </section>

      <section className="card">
        <label className="row">
          <span>源字幕轨道</span>
          <select
            value={state?.selectedTrackKey ?? ''}
            disabled={!state?.tracks?.length}
            onChange={(e) =>
              void chrome.runtime.sendMessage({
                type: 'SELECT_TRACK',
                payload: { trackKey: e.target.value },
              })
            }
          >
            <option value="">（自动）</option>
            {(state?.tracks ?? []).map((t: CaptionTrackInfo) => (
              <option key={trackKey(t)} value={trackKey(t)}>
                {t.name} ({t.languageCode}
                {t.kind === 'asr' ? ', 自动' : ''}
                {t.isTranslated ? ', 译轨' : ''})
              </option>
            ))}
          </select>
        </label>
      </section>

      <section className="card status">
        <div className="row">
          <span>状态</span>
          <strong>{statusText}</strong>
        </div>
        {state?.videoId ? (
          <p className="muted">
            视频 {state.videoId} · 获取方式 {state.acquisition ?? '—'} · 句数{' '}
            {state.sentenceCount ?? 0} · 已译 {state.translatedCount ?? 0}
            {state.cacheHit ? ' · 缓存命中' : ''}
          </p>
        ) : null}
        <div className="btn-row">
          <button type="button" onClick={() => chrome.runtime.openOptionsPage()}>
            API / 术语表
          </button>
          <button
            type="button"
            onClick={() =>
              void chrome.runtime.sendMessage({ type: 'EXPORT_CAPTIONS' })
            }
          >
            开发者导出
          </button>
        </div>
      </section>
    </div>
  );
}
