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
  TranslateChannel,
} from '@/shared/types';
import { trackKey } from '@/core/captions';

const emptySettings: ExtensionSettings = {
  enabled: true,
  translateChannel: 'basic',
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
  const [downloadMsg, setDownloadMsg] = useState('');
  const [downloadPct, setDownloadPct] = useState<number | null>(null);

  const refresh = useCallback(async () => {
    const s = await chrome.runtime.sendMessage({ type: 'GET_SETTINGS' });
    if (s?.settings) setSettings(s.settings);
    const st = await chrome.runtime.sendMessage({ type: 'GET_STATE' });
    if (st?.state) setState(st.state);
    else {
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
    const onMsg = (msg: {
      type?: string;
      payload?: { loaded?: number };
    }) => {
      if (msg.type === 'TRANSLATOR_DOWNLOAD_PROGRESS') {
        const loaded = msg.payload?.loaded;
        if (typeof loaded === 'number') {
          setDownloadPct(loaded);
          setDownloadMsg(`下载进度 ${Math.round(loaded * 100)}%`);
        }
      }
    };
    chrome.runtime.onMessage.addListener(onMsg);
    return () => {
      clearInterval(id);
      chrome.runtime.onMessage.removeListener(onMsg);
    };
  }, [refresh]);

  async function patch(partial: Partial<ExtensionSettings>) {
    setBusy(true);
    try {
      const res = await chrome.runtime.sendMessage({
        type: 'SET_SETTINGS',
        payload: partial,
      });
      if (res?.settings) setSettings(res.settings);
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function downloadModel() {
    setBusy(true);
    setDownloadMsg('开始下载…');
    setDownloadPct(0);
    try {
      // Prefer creating in popup (has user gesture). Fall back to offscreen message.
      const sourceLang =
        state?.tracks?.find((t) => trackKey(t) === state.selectedTrackKey)
          ?.languageCode ??
        state?.tracks?.[0]?.languageCode ??
        'en';
      const targetLang = settings.targetLang || 'zh-CN';

      const T = (globalThis as unknown as { Translator?: {
        availability: (o: { sourceLanguage: string; targetLanguage: string }) => Promise<string>;
        create: (o: {
          sourceLanguage: string;
          targetLanguage: string;
          monitor?: (m: EventTarget) => void;
        }) => Promise<{ translate: (s: string) => Promise<string>; destroy?: () => void }>;
      } }).Translator;

      if (T) {
        const toCode = (code: string) => {
          const l = code.toLowerCase();
          if (l.startsWith('zh-hant') || l.startsWith('zh-tw') || l.startsWith('zh-hk'))
            return 'zh-Hant';
          if (l.startsWith('zh')) return 'zh';
          return code.split('-')[0] || 'en';
        };
        const sourceLanguage = toCode(sourceLang);
        const targetLanguage = toCode(targetLang);
        const translator = await T.create({
          sourceLanguage,
          targetLanguage,
          monitor(m) {
            m.addEventListener('downloadprogress', ((e: Event) => {
              const pe = e as ProgressEvent;
              if (typeof pe.loaded === 'number') {
                setDownloadPct(pe.loaded);
                setDownloadMsg(`下载进度 ${Math.round(pe.loaded * 100)}%`);
              }
            }) as EventListener);
          },
        });
        translator.destroy?.();
        setDownloadMsg('模型已就绪。正在通知页面开始翻译…');
      } else {
        const res = await chrome.runtime.sendMessage({
          type: 'ENSURE_TRANSLATOR_MODEL',
          payload: { sourceLang, targetLang },
        });
        if (!res?.ok) {
          setDownloadMsg(
            res?.error ??
              '当前 Chrome 无 Translator API（需桌面版 Chrome 138+），或请改用高级设置',
          );
          return;
        }
        setDownloadMsg('模型已就绪（经 offscreen）。');
      }

      // Nudge content script to retry hydrate
      await chrome.runtime.sendMessage({
        type: 'SET_SETTINGS',
        payload: { translateChannel: 'basic' },
      });
      await refresh();
    } catch (err) {
      setDownloadMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const statusText = state
    ? state.statusDetail || STATUS_LABELS[state.status] || state.status
    : '未检测到 YouTube 标签页';

  const channel: TranslateChannel = settings.translateChannel ?? 'basic';
  const showDownload =
    channel === 'basic' &&
    (state?.status === 'need_model_download' ||
      state?.status === 'downloading_model' ||
      state?.status === 'translator_unavailable' ||
      downloadMsg.length > 0);

  return (
    <div className="popup">
      <header className="popup__header">
        <h1>{EXTENSION_NAME}</h1>
        <span className="badge">{PHASE_LABEL}</span>
      </header>
      <p className="muted">v{EXTENSION_VERSION}</p>

      <section className="card">
        <label className="row">
          <span>翻译渠道</span>
          <select
            value={channel}
            disabled={busy}
            onChange={(e) =>
              void patch({
                translateChannel: e.target.value as TranslateChannel,
              })
            }
          >
            <option value="basic">基础版（浏览器内置，无需 Key）</option>
            <option value="advanced">高级设置（大模型 API）</option>
          </select>
        </label>
        <p className="muted">
          {channel === 'basic'
            ? '基础版使用 Chrome Translator API，一般不应用术语表与标题/简介上下文。'
            : '高级版使用你配置的 OpenAI 兼容接口，支持术语表与上下文。'}
        </p>
      </section>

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
            渠道 {state.translateChannel ?? channel} · 视频 {state.videoId} ·
            获取 {state.acquisition ?? '—'} · 句数 {state.sentenceCount ?? 0} ·
            已译 {state.translatedCount ?? 0}
            {state.cacheHit ? ' · 缓存命中' : ''}
          </p>
        ) : null}

        {showDownload ? (
          <div className="download-box">
            <p className="muted">
              首次使用基础版可能需要下载浏览器端翻译模型（Chrome 官方 Translator
              API）。请点击下方按钮（需用户手势）。
            </p>
            {downloadPct != null ? (
              <p className="muted">进度：{Math.round(downloadPct * 100)}%</p>
            ) : null}
            {downloadMsg ? <p className="muted">{downloadMsg}</p> : null}
            <button type="button" disabled={busy} onClick={() => void downloadModel()}>
              下载浏览器翻译模型
            </button>
          </div>
        ) : null}

        <div className="btn-row">
          <button type="button" onClick={() => chrome.runtime.openOptionsPage()}>
            {channel === 'advanced' ? '高级 API / 术语表' : '打开设置'}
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
