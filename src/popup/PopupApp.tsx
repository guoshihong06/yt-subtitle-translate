import { useCallback, useEffect, useState } from 'react';
import {
  EXTENSION_NAME,
  EXTENSION_VERSION,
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
import {
  PAGE_BILINGUAL_PENDING_KEY,
  friendlyDownloadError,
  originPermissionPattern,
  shouldClearDownloadUi,
} from '@/core/page';
import {
  classifyPopupTab,
  enablePageBilingualMessage,
  otherTabStatusView,
  pageBilingualStatusView,
  sanitizePageHint,
  shouldShowGrantAllSitesButton,
} from './popupView';

const emptySettings: ExtensionSettings = {
  enabled: true,
  pageBilingualEnabled: false,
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
  const [detectError, setDetectError] = useState('');
  const [pageMsg, setPageMsg] = useState('');
  const [pageNeedModel, setPageNeedModel] = useState(false);
  const [activeTabUrl, setActiveTabUrl] = useState('');
  const [pageLive, setPageLive] = useState({
    translatedCount: 0,
    failedCount: 0,
    modelBlocked: false,
  });
  const [hostAccess, setHostAccess] = useState({
    hasAllHttpHosts: false,
    currentOriginGranted: false,
  });

  const refreshSettings = useCallback(async () => {
    const s = await chrome.runtime.sendMessage({ type: 'GET_SETTINGS' });
    if (s?.settings) setSettings(s.settings);
  }, []);

  const refreshState = useCallback(async () => {
    const st = await chrome.runtime.sendMessage({ type: 'GET_STATE' });
    if (st?.state) {
      setState(st.state);
      setDetectError('');
    } else {
      setState(null);
      setDetectError(
        typeof st?.error === 'string' && st.error
          ? st.error
          : '未检测到 YouTube 标签页，请先打开一个 YouTube 视频页面，再点击插件图标',
      );
    }
  }, []);

  const refreshActiveContext = useCallback(async () => {
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    const url = tab?.url ?? '';
    setActiveTabUrl(url);
    const origin = originPermissionPattern(url);
    try {
      const [allHttps, allHttp, current] = await Promise.all([
        chrome.permissions.contains({ origins: ['https://*/*'] }),
        chrome.permissions.contains({ origins: ['http://*/*'] }),
        origin
          ? chrome.permissions.contains({ origins: [origin] })
          : Promise.resolve(false),
      ]);
      setHostAccess({
        hasAllHttpHosts: Boolean(allHttps && allHttp),
        currentOriginGranted: Boolean(current || allHttps || allHttp),
      });
    } catch {
      /* ignore */
    }
    if (tab?.id == null || classifyPopupTab(url) !== 'webpage') {
      setPageLive({ translatedCount: 0, failedCount: 0, modelBlocked: false });
      return;
    }
    try {
      const st = (await chrome.tabs.sendMessage(tab.id, {
        type: 'GET_PAGE_BILINGUAL_STATE',
      })) as {
        translatedCount?: number;
        failedCount?: number;
        modelBlocked?: boolean;
      } | undefined;
      setPageLive({
        translatedCount: st?.translatedCount ?? 0,
        failedCount: st?.failedCount ?? 0,
        modelBlocked: Boolean(st?.modelBlocked),
      });
    } catch {
      setPageLive({ translatedCount: 0, failedCount: 0, modelBlocked: false });
    }
  }, []);

  useEffect(() => {
    void (async () => {
      await refreshSettings();
      await refreshState();
      await refreshActiveContext();
      await finishPendingPageEnable();
      await refreshPageModelNeed();
    })();
    const id = window.setInterval(() => {
      void refreshState();
      void refreshActiveContext();
      void refreshPageModelNeed();
    }, 2000);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount bootstrap
  }, [refreshSettings, refreshState]);

  async function patch(partial: Partial<ExtensionSettings>) {
    setSettings((current) => ({ ...current, ...partial }));
    const res = await chrome.runtime.sendMessage({
      type: 'SET_SETTINGS',
      payload: partial,
    });
    if (res?.settings) setSettings(res.settings);
    await refreshState();
  }

  async function downloadModel() {
    setBusy(true);
    setDownloadMsg('开始下载…');
    setDownloadPct(null);
    try {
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

      let ready = false;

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
        let availability: string | undefined;
        try {
          availability = await T.availability({
            sourceLanguage,
            targetLanguage,
          });
        } catch {
          availability = undefined;
        }
        // Already usable — do not call create() in the popup (it occupies a
        // profile-wide Translator slot and can trip Chrome's service cap).
        if (availability === 'available') {
          ready = true;
        } else {
          try {
            setDownloadMsg('正在准备翻译模型…');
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
            ready = true;
          } catch (createErr) {
            // Popup create can fail even when offscreen / later batches work.
            setDownloadPct(null);
            setDownloadMsg(friendlyDownloadError(createErr));
          }
        }
      }

      if (!ready) {
        const res = await chrome.runtime.sendMessage({
          type: 'ENSURE_TRANSLATOR_MODEL',
          payload: { sourceLang, targetLang },
        });
        if (res?.ok) {
          ready = true;
        } else if (!T) {
          setDownloadPct(null);
          setDownloadMsg(
            friendlyDownloadError(
              res?.error ??
                '当前 Chrome 无 Translator API（需桌面版 Chrome 138+），或请改用高级设置',
            ),
          );
        }
      }

      // Quiet re-check: availability or live page progress wins over a create() failure.
      const avail = await chrome.runtime.sendMessage({
        type: 'GET_TRANSLATOR_AVAILABILITY',
        payload: { sourceLang: 'en', targetLang },
      });
      const availability = avail?.availability as string | undefined;

      let translatedCount = 0;
      try {
        const [tab] = await chrome.tabs.query({
          active: true,
          currentWindow: true,
        });
        if (tab?.id != null) {
          const st = (await chrome.tabs.sendMessage(tab.id, {
            type: 'GET_PAGE_BILINGUAL_STATE',
          })) as { translatedCount?: number } | undefined;
          translatedCount = st?.translatedCount ?? 0;
        }
      } catch {
        /* not a page-bilingual tab */
      }

      if (
        ready ||
        shouldClearDownloadUi({ availability, translatedCount })
      ) {
        setDownloadPct(null);
        setDownloadMsg(
          translatedCount > 0
            ? '翻译已可用，正在同步页面译文…'
            : '模型已就绪，正在通知页面开始翻译…',
        );
        await chrome.storage.local.remove('page_bilingual_need_model');
        setPageNeedModel(false);
        await chrome.runtime.sendMessage({
          type: 'SET_SETTINGS',
          payload: { translateChannel: 'basic' },
        });
        await chrome.runtime.sendMessage({ type: 'RETRY_TRANSLATE' });
        await refreshSettings();
        await refreshState();
        await refreshPageModelNeed();
        return;
      }

      setDownloadPct(null);
      setDownloadMsg(
        availability === 'downloadable' || availability === 'downloading'
          ? '模型尚未就绪，请稍后再点一次下载'
          : friendlyDownloadError('create failed'),
      );
      await refreshPageModelNeed();
    } catch (err) {
      setDownloadPct(null);
      setDownloadMsg(friendlyDownloadError(err));
      await refreshPageModelNeed();
    } finally {
      setBusy(false);
    }
  }

  const tabKind = classifyPopupTab(activeTabUrl);


  async function refreshPageModelNeed(): Promise<boolean> {
    const s = await chrome.runtime.sendMessage({ type: 'GET_SETTINGS' });
    const enabled = Boolean(s?.settings?.pageBilingualEnabled);
    const channel = s?.settings?.translateChannel ?? 'basic';
    if (!enabled || channel !== 'basic') {
      setPageNeedModel(false);
      return false;
    }

    let availability: string | undefined;
    try {
      const avail = await chrome.runtime.sendMessage({
        type: 'GET_TRANSLATOR_AVAILABILITY',
        payload: {
          sourceLang: 'en',
          targetLang: s?.settings?.targetLang ?? 'zh-CN',
        },
      });
      availability = avail?.availability as string | undefined;
    } catch {
      /* ignore */
    }

    let translatedCount = 0;
    try {
      const [tab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });
      if (tab?.id != null) {
        const st = (await chrome.tabs.sendMessage(tab.id, {
          type: 'GET_PAGE_BILINGUAL_STATE',
        })) as { translatedCount?: number } | undefined;
        translatedCount = st?.translatedCount ?? 0;
      }
    } catch {
      /* ignore */
    }

    const stored = await chrome.storage.local.get(['page_bilingual_need_model']);
    if (
      shouldClearDownloadUi({
        availability,
        translatedCount,
        staleNeedFlag: Boolean(stored.page_bilingual_need_model),
      })
    ) {
      await chrome.storage.local.remove('page_bilingual_need_model');
      setPageNeedModel(false);
      setDownloadPct(null);
      // Functional update so a stale interval closure can still clear failure UI.
      setDownloadMsg((prev) => {
        if (!prev) return prev;
        if (
          /Unable to create|暂时无法|模型|下载|开始下载|0%|create translator|未完成/i.test(
            prev,
          )
        ) {
          return '';
        }
        return prev;
      });
      return false;
    }

    const need = Boolean(
      stored.page_bilingual_need_model ||
        availability === 'downloadable' ||
        availability === 'downloading',
    );
    setPageNeedModel(need);
    return need;
  }

  async function finishPendingPageEnable() {
    const data = await chrome.storage.local.get([PAGE_BILINGUAL_PENDING_KEY]);
    const pending = data[PAGE_BILINGUAL_PENDING_KEY] as
      | { origin?: string; tabId?: number }
      | undefined;
    if (!pending?.origin) return;
    try {
      const granted = await chrome.permissions.contains({
        origins: [pending.origin],
      });
      if (granted) {
        await patch({ pageBilingualEnabled: true });
        if (pending.tabId != null) {
          await chrome.runtime.sendMessage({
            type: 'INJECT_PAGE_BILINGUAL',
            payload: { tabId: pending.tabId },
          });
        }
        setPageMsg('已根据你允许的网站权限启用网页双语');
      }
    } finally {
      await chrome.storage.local.remove(PAGE_BILINGUAL_PENDING_KEY);
    }
  }

  async function setPageBilingual(on: boolean) {
    setPageMsg('');
    if (!on) {
      await chrome.storage.local.remove(PAGE_BILINGUAL_PENDING_KEY);
      await patch({ pageBilingualEnabled: false });
      setPageMsg('已关闭网页双语对照');
      return;
    }
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const url = tab?.url ?? '';
    let origin: string | null = null;
    try {
      const u = new URL(url);
      if (u.protocol === 'http:' || u.protocol === 'https:') {
        origin = `${u.protocol}//${u.host}/*`;
      }
    } catch {
      /* ignore */
    }
    if (!origin) {
      setPageMsg('请先打开一个普通网页（http/https），再开启网页双语');
      return;
    }
    if (/youtube\.com|youtu\.be/i.test(origin)) {
      setPageMsg('YouTube 请用上方「字幕显示」；网页双语不在油管观看页启用，以免抢字幕');
      return;
    }

    // Persist intent + optimistic enable BEFORE permissions.request.
    // Chrome closes the popup when the permission dialog opens; without this
    // the toggle appears to stay off until a second click.
    await chrome.storage.local.set({
      [PAGE_BILINGUAL_PENDING_KEY]: { origin, tabId: tab?.id ?? null },
    });
    await patch({ pageBilingualEnabled: true });

    try {
      const already = await chrome.permissions.contains({ origins: [origin] });
      const granted =
        already ||
        (await chrome.permissions.request({ origins: [origin] }));
      if (!granted) {
        await chrome.storage.local.remove(PAGE_BILINGUAL_PENDING_KEY);
        await patch({ pageBilingualEnabled: false });
        setPageMsg('未获得网站访问权限，无法启用网页双语');
        return;
      }
    } catch (err) {
      // Popup may already be gone; pending + onAdded / reopen will finish.
      setPageMsg(err instanceof Error ? err.message : '权限请求失败');
      return;
    }

    await chrome.storage.local.remove(PAGE_BILINGUAL_PENDING_KEY);
    if (tab?.id != null) {
      await chrome.runtime.sendMessage({
        type: 'INJECT_PAGE_BILINGUAL',
        payload: { tabId: tab.id },
      });
    }
    await refreshActiveContext();
    const needModel = await refreshPageModelNeed();
    setPageMsg(enablePageBilingualMessage(needModel));
  }

  async function grantAllHttpsForPage() {
    setPageMsg('');
    await chrome.storage.local.set({
      [PAGE_BILINGUAL_PENDING_KEY]: { origin: 'https://*/*', tabId: null },
    });
    await patch({ pageBilingualEnabled: true });
    try {
      const granted = await chrome.permissions.request({
        origins: ['https://*/*', 'http://*/*'],
      });
      if (!granted) {
        await chrome.storage.local.remove(PAGE_BILINGUAL_PENDING_KEY);
        await patch({ pageBilingualEnabled: false });
        setPageMsg('未授予全部网站权限');
        return;
      }
      await chrome.storage.local.remove(PAGE_BILINGUAL_PENDING_KEY);
      setPageMsg('已授权常见网站，并开启网页双语（新开页面需刷新一次）');
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.id != null) {
        await chrome.runtime.sendMessage({
          type: 'INJECT_PAGE_BILINGUAL',
          payload: { tabId: tab.id },
        });
      }
      await refreshActiveContext();
      await refreshPageModelNeed();
    } catch (err) {
      setPageMsg(err instanceof Error ? err.message : '权限请求失败');
    }
  }

  const channel: TranslateChannel = settings.translateChannel ?? 'basic';
  const youtubeNeedModel =
    tabKind === 'youtube' &&
    (state?.status === 'need_model_download' ||
      state?.status === 'downloading_model' ||
      state?.status === 'translator_unavailable');
  const showDownload =
    channel === 'basic' &&
    (youtubeNeedModel || pageNeedModel);

  const pageStatus =
    tabKind === 'webpage'
      ? pageBilingualStatusView({
          enabled: Boolean(settings.pageBilingualEnabled),
          needModel: showDownload,
          modelBlocked: pageLive.modelBlocked,
          translatedCount: pageLive.translatedCount,
          failedCount: pageLive.failedCount,
        })
      : tabKind === 'other'
        ? otherTabStatusView()
        : null;
  const statusText = pageStatus
    ? pageStatus.text
    : state
      ? state.statusDetail || STATUS_LABELS[state.status] || state.status
      : detectError ||
        '未检测到 YouTube 标签页，请先打开一个 YouTube 视频页面，再点击插件图标';
  const statusTone = pageStatus
    ? pageStatus.tone
    : !state ||
        state.status === 'need_model_download' ||
        state.status === 'translator_unavailable' ||
        state.status === 'translate_failed' ||
        state.status === 'missing_api_key' ||
        detectError
      ? 'warn'
      : 'ok';
  const statusMeta = pageStatus?.meta;
  const visiblePageHint = sanitizePageHint(pageMsg, showDownload);
  const showGrantAll = shouldShowGrantAllSitesButton(hostAccess);

  const translated = state?.translatedCount ?? 0;
  const total = state?.sentenceCount ?? 0;
  const progressPct =
    total > 0 ? Math.min(100, Math.round((translated / total) * 100)) : null;

  return (
    <div className="popup">
      <header className="popup__header">
        <div>
          <h1>{EXTENSION_NAME}</h1>
          <p className="ytst-subtitle">YouTube 字幕预翻 · 网页双语对照</p>
        </div>
        <span className="ytst-version">v{EXTENSION_VERSION}</span>
      </header>

      <section className="ytst-section">
        <div className="ytst-section-head">
          <h2 className="ytst-section-title">翻译渠道</h2>
        </div>
        <label className="ytst-row">
          <span className="ytst-label">当前渠道</span>
          <select
            className="ytst-select"
            value={channel}
            onChange={(e) =>
              void patch({
                translateChannel: e.target.value as TranslateChannel,
              })
            }
          >
            <option value="basic">基础版（浏览器内置）</option>
            <option value="advanced">高级设置（大模型 API）</option>
          </select>
        </label>
        <p className="ytst-hint">
          {channel === 'basic'
            ? '使用 Chrome Translator API，无需 Key；一般不应用术语表与标题/简介上下文。'
            : '使用你配置的 OpenAI 兼容接口，支持术语表与上下文。'}
        </p>
      </section>

      <section className="ytst-section">
        <div className="ytst-section-head">
          <h2 className="ytst-section-title">字幕显示</h2>
        </div>
        <div className="ytst-field-list">
          <label className="ytst-row">
            <span className="ytst-label">启用翻译</span>
            <span className="ytst-switch">
              <input
                type="checkbox"
                checked={settings.enabled}
                onChange={(e) => void patch({ enabled: e.target.checked })}
                aria-label="启用翻译"
              />
              <span className="ytst-switch__track" />
            </span>
          </label>

          <label className="ytst-row">
            <span className="ytst-label">目标语言</span>
            <select
              className="ytst-select"
              value={settings.targetLang}
              onChange={(e) => void patch({ targetLang: e.target.value })}
            >
              <option value="zh-CN">简体中文</option>
            </select>
          </label>

          <label className="ytst-row">
            <span className="ytst-label">显示模式</span>
            <select
              className="ytst-select"
              value={settings.bilingual ? 'bilingual' : 'zh-only'}
              onChange={(e) =>
                void patch({ bilingual: e.target.value === 'bilingual' })
              }
            >
              <option value="zh-only">仅中文</option>
              <option value="bilingual">双语</option>
            </select>
          </label>

          <div className="ytst-row-stack">
            <div className="ytst-row-meta">
              <span className="ytst-label">字号</span>
              <span className="ytst-value">{settings.fontSize}px</span>
            </div>
            <input
              className="ytst-range"
              type="range"
              min={14}
              max={40}
              value={settings.fontSize}
              onChange={(e) => void patch({ fontSize: Number(e.target.value) })}
              aria-label="字号"
            />
          </div>

          <div className="ytst-row-stack">
            <div className="ytst-row-meta">
              <span className="ytst-label">上移</span>
              <span className="ytst-value">{settings.positionBottomPx}px</span>
            </div>
            <input
              className="ytst-range"
              type="range"
              min={24}
              max={200}
              value={settings.positionBottomPx}
              onChange={(e) =>
                void patch({ positionBottomPx: Number(e.target.value) })
              }
              aria-label="上移"
            />
          </div>

          <label className="ytst-row">
            <span className="ytst-label">样式</span>
            <select
              className="ytst-select"
              value={settings.stylePreset}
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

          <div className="ytst-row-stack">
            <div className="ytst-row-meta">
              <span className="ytst-label">透明度</span>
              <span className="ytst-value">
                {Math.round(settings.opacity * 100)}%
              </span>
            </div>
            <input
              className="ytst-range"
              type="range"
              min={0.4}
              max={1}
              step={0.05}
              value={settings.opacity}
              onChange={(e) => void patch({ opacity: Number(e.target.value) })}
              aria-label="透明度"
            />
          </div>
        </div>
      </section>

      
      <section className="ytst-section">
        <div className="ytst-section-head">
          <h2 className="ytst-section-title">网页双语对照</h2>
          <p className="ytst-hint">
            在普通网页保留原文，并在段落下方显示译文。默认关闭；开启时会申请当前网站权限。YouTube 观看页仍只用字幕模式。
          </p>
        </div>
        <div className="ytst-field-list">
          <label className="ytst-row">
            <span className="ytst-label">启用网页双语</span>
            <span className="ytst-switch">
              <input
                type="checkbox"
                checked={Boolean(settings.pageBilingualEnabled)}
                onChange={(e) => void setPageBilingual(e.target.checked)}
                aria-label="启用网页双语对照"
              />
              <span className="ytst-switch__track" />
            </span>
          </label>
          {showGrantAll ? (
            <button
              type="button"
              className="ytst-btn ytst-btn--secondary ytst-btn--block"
              onClick={() => void grantAllHttpsForPage()}
            >
              授权全部网站并开启
            </button>
          ) : null}
          {visiblePageHint ? <p className="ytst-hint">{visiblePageHint}</p> : null}
        </div>
      </section>

{tabKind === 'youtube' ? (
      <section className="ytst-section">
        <div className="ytst-section-head">
          <h2 className="ytst-section-title">源字幕轨道</h2>
        </div>
        <label className="ytst-row">
          <span className="ytst-label">轨道</span>
          <select
            className="ytst-select"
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
      ) : null}

      <section className="ytst-section">
        <div
          className={
            statusTone === 'warn' ? 'ytst-status ytst-status--warn' : 'ytst-status'
          }
        >
          <span className="ytst-status__label">状态</span>
          <p className="ytst-status__text">{statusText}</p>
          {tabKind === 'youtube' && state?.videoId ? (
            <p className="ytst-status__meta">
              {state.translateChannel ?? channel} · {state.videoId} ·{' '}
              {state.acquisition ?? '—'}
              {progressPct != null
                ? ` · 已译 ${translated}/${total}（${progressPct}%）`
                : ''}
              {state.cacheHit ? ' · 缓存命中' : ''}
            </p>
          ) : statusMeta ? (
            <p className="ytst-status__meta">{statusMeta}</p>
          ) : null}
          {tabKind === 'youtube' && progressPct != null && state?.status === 'translating' ? (
            <div className="ytst-progress" aria-hidden="true">
              <div className="ytst-progress__bar">
                <div
                  className="ytst-progress__fill"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          ) : null}
        </div>

        {showDownload ? (
          <div className="download-box">
            <p className="ytst-hint">
              首次使用基础版（YouTube 字幕或网页双语）可能需要下载浏览器端翻译模型（Chrome
              Translator API）。请点击下方按钮（需用户手势）；下载完成后会自动重试译文。
            </p>
            {downloadPct != null ? (
              <div className="ytst-progress">
                <div className="ytst-row-meta">
                  <span className="ytst-hint">模型下载</span>
                  <span className="ytst-value">
                    {Math.round(downloadPct * 100)}%
                  </span>
                </div>
                <div className="ytst-progress__bar">
                  <div
                    className="ytst-progress__fill"
                    style={{ width: `${Math.round(downloadPct * 100)}%` }}
                  />
                </div>
              </div>
            ) : null}
            {downloadMsg ? <p className="ytst-hint">{downloadMsg}</p> : null}
            <button
              type="button"
              className="ytst-btn ytst-btn--success ytst-btn--block"
              disabled={busy}
              onClick={() => void downloadModel()}
            >
              下载浏览器翻译模型
            </button>
          </div>
        ) : null}

        <div className="ytst-btn-row">
          <button
            type="button"
            className="ytst-btn ytst-btn--primary"
            onClick={() => chrome.runtime.openOptionsPage()}
          >
            {channel === 'advanced' ? '高级 API / 术语表' : '打开设置'}
          </button>
          <button
            type="button"
            className="ytst-btn ytst-btn--secondary"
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
