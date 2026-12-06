import {
  parseCaptionPayload,
  preprocessCaptions,
  selectPreferredTrack,
  trackKey,
  isSimplifiedChinese,
} from '@/core/captions';
import { mapTranslationsToTimeline } from '@/core/timeline';
import {
  TranslateScheduler,
  shouldApplyLateTranslation,
  type Translator,
} from '@/core/translate';
import {
  buildCacheKey,
  getCacheEntry,
  putCacheEntry,
  loadSettings,
  saveSettings,
} from '@/core/storage';
import { sanitizeOverlayError } from '@/shared/userFacing';
import {
  ADVANCED_TRANSLATOR_SERVICE_ID,
  BASIC_TRANSLATOR_MODEL_ID,
  BASIC_TRANSLATOR_SERVICE_ID,
  DEFAULTS,
  EXTENSION_NAME,
  PROMPT_VERSION,
  STATUS_LABELS,
} from '@/shared/constants';
import type {
  CaptionTrackInfo,
  DisplayCue,
  ExtensionSettings,
  ExtensionStatus,
  RuntimeStateSnapshot,
  Sentence,
} from '@/shared/types';
import { InjectBridge } from './bridge';
import { observeDomCaptions } from './domFallback';
import { downloadJson } from './export';
import {
  hideNativeCaptions,
  showNativeCaptions,
  SubtitleOverlay,
} from './overlay/subtitleOverlay';

interface PlayerStatePayload {
  videoId?: string;
  pageKind?: 'watch' | 'shorts' | 'live' | 'other';
  tracks?: CaptionTrackInfo[];
  recentCaptures?: Array<{ url: string; body: string; at: number }>;
}

/** Page-side translator that RPCs to the service worker */
class BackgroundTranslator implements Translator {
  constructor(
    private readonly getConfig: () => {
      channel: 'basic' | 'advanced';
      apiBaseUrl: string;
      apiModel: string;
      apiKey: string;
      glossary: Record<string, string>;
      targetLang: string;
      sourceLang?: string;
      meta?: {
        videoTitle?: string;
        channel?: string;
        description?: string;
      };
    },
  ) {}

  async translate(req: Parameters<Translator['translate']>[0]) {
    const cfg = this.getConfig();
    const requestId = `tr_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const response = await chrome.runtime.sendMessage({
      type: 'TRANSLATE_BATCH',
      requestId,
      payload: {
        channel: cfg.channel,
        ...req,
        glossary: cfg.channel === 'advanced' ? (req.glossary ?? cfg.glossary) : undefined,
        meta: cfg.channel === 'advanced' ? (req.meta ?? cfg.meta) : undefined,
        targetLang: req.targetLang || cfg.targetLang,
        sourceLang: req.sourceLang ?? cfg.sourceLang,
        apiBaseUrl: cfg.apiBaseUrl,
        apiModel: cfg.apiModel,
        apiKey: cfg.apiKey,
      },
    });
    if (!response?.ok) {
      const { TranslateError } = await import('@/core/translate');
      throw new TranslateError(
        response?.error ?? 'translate failed',
        response?.errorCode ?? 'other',
      );
    }
    return response.items as { id: number; text: string }[];
  }
}

export class ContentController {
  private bridge = new InjectBridge();
  private overlay = new SubtitleOverlay();
  private settings: ExtensionSettings | null = null;
  private status: ExtensionStatus = 'idle';
  private statusDetail = '';
  private videoId: string | undefined;
  private tracks: CaptionTrackInfo[] = [];
  private selectedTrackKey: string | undefined;
  private rawPayload: string | object | null = null;
  private acquisition: RuntimeStateSnapshot['acquisition'] = 'none';
  private sentences: Sentence[] = [];
  private displayCues: DisplayCue[] = [];
  private scheduler: TranslateScheduler | null = null;
  private nativeCaptionObserver: MutationObserver | null = null;
  private domFallbackObserver: MutationObserver | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private adTimer = 0;
  private playheadTimer = 0;
  private wasShowingAd = false;
  private initToken = 0;
  private domTranslateSeq = 0;
  private domLineCache = new Map<string, string>();
  private video: HTMLVideoElement | null = null;
  private meta = {
    videoTitle: '',
    channel: '',
    description: '',
  };

  async start(): Promise<void> {
    console.info(`[${EXTENSION_NAME}] content controller start`);
    this.settings = await loadSettings();
    this.bridge.start();
    this.bridge.on('INJECT_READY', () => void this.refreshFromPlayer());
    this.bridge.on('TIMEDTEXT_CAPTURE', (payload) => {
      void this.onTimedtextCapture(payload as { url: string; body: string });
    });
    this.bridge.on('PLAYER_STATE', () => void this.refreshFromPlayer());

    document.addEventListener('yt-navigate-finish', () => {
      void this.onNavigated();
    });
    window.addEventListener('yt-navigate-finish', () => {
      void this.onNavigated();
    });

    chrome.runtime.onMessage.addListener((msg, _s, sendResponse) => {
      void this.onRuntimeMessage(msg, sendResponse);
      return true;
    });

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes.settings_v1) return;
      void this.onSettingsChanged();
    });

    this.overlay.setOnPositionChange((bottomPx) => {
      void saveSettings({ positionBottomPx: bottomPx });
    });

    await this.onNavigated();
  }

  private async onSettingsChanged(): Promise<void> {
    const prevChannel = this.settings?.translateChannel;
    const wasEnabled = this.settings?.enabled;
    this.settings = await loadSettings();
    this.overlay.applySettings(this.settings);

    if (!this.settings.enabled) {
      this.scheduler?.stop();
      this.displayCues = [];
      this.overlay.setCues([]);
      this.clearNativeCaptionHide();
      const track = this.tracks.find((t) => trackKey(t) === this.selectedTrackKey);
      void this.bridge.command('ENABLE_CAPTIONS', {
        languageCode: track?.languageCode,
        kind: track?.kind,
      });
      this.setStatus('ready', '翻译已关闭，显示 YouTube 原字幕');
      this.publishState();
      return;
    }

    // Translation turned on (or settings changed while on).
    this.ensureNativeCaptionHide();
    if (wasEnabled === false) {
      // Prefer our overlay over native English once the user re-enables.
      if (this.sentences.length > 0 || this.rawPayload) {
        void this.bridge.command('HIDE_CAPTIONS');
      }
    }

    if (prevChannel && prevChannel !== this.settings.translateChannel) {
      this.scheduler?.stop();
      this.scheduler = null;
    }
    this.rebuildDisplay();
    if (this.sentences.length > 0) {
      const track = this.tracks.find((t) => trackKey(t) === this.selectedTrackKey);
      await this.hydrateCacheAndTranslate(track);
    }
    this.publishState();
  }

  private async onRuntimeMessage(
    msg: { type?: string; payload?: unknown },
    sendResponse: (r: unknown) => void,
  ): Promise<void> {
    switch (msg.type) {
      case 'PING':
        sendResponse({ ok: true, type: 'PONG' });
        return;
      case 'GET_STATE':
        sendResponse({ ok: true, state: this.snapshot() });
        return;
      case 'GET_SETTINGS':
        sendResponse({ ok: true, settings: this.settings });
        return;
      case 'SELECT_TRACK': {
        const key = (msg.payload as { trackKey?: string } | undefined)?.trackKey;
        if (key) {
          this.selectedTrackKey = key;
          await saveSettings({ preferredTrackKey: key });
          await this.reloadSelectedTrack();
        }
        sendResponse({ ok: true });
        return;
      }
      case 'EXPORT_CAPTIONS':
        this.exportDeveloperDump();
        sendResponse({ ok: true });
        return;
      case 'SEEK_TO': {
        const t = (msg.payload as { time?: number } | undefined)?.time;
        if (this.video && typeof t === 'number') this.video.currentTime = t;
        sendResponse({ ok: true });
        return;
      }
      case 'CLEAR_CACHE': {
        const { clearCache } = await import('@/core/storage');
        await clearCache();
        sendResponse({ ok: true });
        return;
      }
      case 'TRANSLATOR_DOWNLOAD_PROGRESS': {
        const loaded = (msg.payload as { loaded?: number } | undefined)?.loaded;
        if (typeof loaded === 'number') {
          this.setStatus(
            'downloading_model',
            `正在下载浏览器翻译模型 ${Math.round(loaded * 100)}%`,
          );
          this.publishState({ modelDownloadProgress: loaded });
        }
        sendResponse({ ok: true });
        return;
      }
      case 'RETRANSLATE_SENTENCE': {
        const id = (msg.payload as { sentenceId?: number } | undefined)?.sentenceId;
        if (typeof id === 'number') await this.retranslate(id);
        sendResponse({ ok: true });
        return;
      }
      case 'SETTINGS_UPDATED':
      case 'RETRY_TRANSLATE':
        await this.onSettingsChanged();
        sendResponse({ ok: true });
        return;
      default:
        sendResponse({ ok: false });
    }
  }

  private async onNavigated(): Promise<void> {
    const token = ++this.initToken;
    this.resetSession();
    this.setStatus('detecting');

    const kind = detectPageKind();
    if (kind === 'shorts') {
      this.setStatus('unsupported_shorts');
      return;
    }
    if (kind === 'live') {
      this.setStatus('unsupported_live');
      return;
    }
    if (kind !== 'watch') {
      this.setStatus('idle');
      return;
    }

    await waitForPlayer(8000);
    if (token !== this.initToken) return;

    this.attachToPlayer();
    await this.refreshFromPlayer();
    if (token !== this.initToken) return;

    // Ask player to enable captions so timedtext fires (intercept path)
    const preferred = selectPreferredTrack(
      this.tracks,
      this.settings?.preferredTrackKey,
    );
    if (preferred) {
      this.selectedTrackKey = trackKey(preferred);
      await this.bridge.command('ENABLE_CAPTIONS', {
        languageCode: preferred.languageCode,
        kind: preferred.kind,
      });
    }

    // Give intercept a moment; then try recent captures / fallbacks
    await sleep(1200);
    if (token !== this.initToken) return;

    if (!this.rawPayload) {
      await this.tryRecentCaptures();
    }
    if (!this.rawPayload) {
      await this.tryPlayerUrlFetch(preferred);
    }
    if (!this.rawPayload) {
      this.startDomFallback();
    } else {
      await this.bridge.command('HIDE_CAPTIONS');
    }
  }

  private resetSession(): void {
    this.stopPlayheadTicker();
    this.scheduler?.stop();
    this.scheduler = null;
    this.rawPayload = null;
    this.sentences = [];
    this.displayCues = [];
    this.tracks = [];
    this.selectedTrackKey = undefined;
    this.acquisition = 'none';
    this.domFallbackObserver?.disconnect();
    this.domFallbackObserver = null;
    this.domTranslateSeq += 1;
    this.domLineCache.clear();
    this.overlay.setCues([]);
  }

  private attachToPlayer(): void {
    const container =
      (document.querySelector('#movie_player') as HTMLElement | null) ||
      (document.querySelector('.html5-video-player') as HTMLElement | null);
    const video = document.querySelector(
      'video.html5-main-video, #movie_player video, video',
    ) as HTMLVideoElement | null;
    this.video = video;
    if (video) {
      video.removeEventListener('seeked', this.onVideoSeeked);
      video.addEventListener('seeked', this.onVideoSeeked);
    }
    if (container) {
      this.overlay.mount(container);
      this.overlay.setVideo(video);
      this.overlay.applySettings(this.settings);
      this.overlay.start();
      this.startPlayheadTicker();
      if (this.settings?.enabled) {
        this.ensureNativeCaptionHide();
      } else {
        this.clearNativeCaptionHide();
      }
      this.resizeObserver?.disconnect();
      this.resizeObserver = new ResizeObserver(() => {
        this.overlay.applySettings(this.settings);
      });
      this.resizeObserver.observe(container);
    }
    this.watchAds();
    this.readMeta();
  }

  private readMeta(): void {
    this.meta.videoTitle =
      document
        .querySelector(
          'h1.ytd-watch-metadata yt-formatted-string, h1.title, #title h1',
        )
        ?.textContent?.trim() ?? '';
    this.meta.channel =
      document
        .querySelector('#channel-name a, ytd-channel-name a')
        ?.textContent?.trim() ?? '';
    this.meta.description =
      document
        .querySelector(
          '#description-inline-expander, ytd-text-inline-expander',
        )
        ?.textContent?.trim()
        .slice(0, 800) ?? '';
  }

  private watchAds(): void {
    if (this.adTimer) window.clearInterval(this.adTimer);
    this.adTimer = window.setInterval(() => {
      const ad = this.isAdPlaying();
      this.overlay.setHiddenForAd(ad);
      if (this.wasShowingAd && !ad) {
        void this.onAdEnded();
      }
      this.wasShowingAd = ad;
    }, 500);
  }

  private async refreshFromPlayer(): Promise<void> {
    try {
      const state = await this.bridge.command<PlayerStatePayload>('GET_STATE');
      if (state.pageKind === 'live') {
        this.setStatus('unsupported_live');
        return;
      }
      if (state.pageKind === 'shorts') {
        this.setStatus('unsupported_shorts');
        return;
      }
      this.videoId = state.videoId ?? videoIdFromUrl();
      this.tracks = (state.tracks ?? []).filter((t) => t.baseUrl);
      if (
        this.tracks.length === 0 &&
        state.recentCaptures &&
        state.recentCaptures.length > 0 &&
        !this.rawPayload
      ) {
        const latest = state.recentCaptures[0];
        await this.ingestPayload(latest.body, 'intercept', latest.url);
      }
      this.publishState();
    } catch {
      this.videoId = videoIdFromUrl();
    }
  }

  private isAdPlaying(): boolean {
    const player = document.querySelector(
      '#movie_player, .html5-video-player',
    );
    return Boolean(player?.classList.contains('ad-showing'));
  }

  private async onTimedtextCapture(payload: {
    url: string;
    body: string;
  }): Promise<void> {
    if (!payload?.body) return;
    // Ignore auto-translated tracks
    if (/[?&]tlang=/.test(payload.url)) return;
    // Pre-roll / mid-roll ads have their own short timedtext; ingesting them
    // replaces the real lecture captions and leaves the overlay stuck.
    if (this.isAdPlaying()) return;
    await this.ingestPayload(payload.body, 'intercept', payload.url);
    void this.bridge.command('HIDE_CAPTIONS');
  }

  private async onAdEnded(): Promise<void> {
    const duration = this.video?.duration ?? 0;
    const incomplete = this.sentences.length < 10 && duration > 60;
    if (!incomplete && this.sentences.length > 0) return;
    this.rawPayload = null;
    const track = this.tracks.find((t) => trackKey(t) === this.selectedTrackKey);
    await this.bridge.command('ENABLE_CAPTIONS', {
      languageCode: track?.languageCode,
      kind: track?.kind,
    });
    await sleep(1200);
    if (!this.rawPayload) await this.tryRecentCaptures();
    if (!this.rawPayload && track) await this.tryPlayerUrlFetch(track);
  }

  private async tryRecentCaptures(): Promise<void> {
    try {
      const res = await this.bridge.command<{
        captures: Array<{ url: string; body: string }>;
      }>('GET_RECENT_CAPTURES');
      const usable = (res.captures ?? []).filter(
        (c) => c.body && !/[?&]tlang=/.test(c.url),
      );
      if (usable[0]) {
        await this.ingestPayload(usable[0].body, 'intercept', usable[0].url);
      }
    } catch {
      /* ignore */
    }
  }

  private async tryPlayerUrlFetch(
    track?: CaptionTrackInfo,
  ): Promise<void> {
    if (!track?.baseUrl) return;
    this.setStatus('reading_captions');
    try {
      let url = track.baseUrl;
      // Prefer json3; strip tlang
      url = url.replace(/[?&]tlang=[^&]*/g, '');
      if (!/[?&]fmt=/.test(url)) {
        url += (url.includes('?') ? '&' : '?') + 'fmt=json3';
      } else {
        url = url.replace(/fmt=[^&]*/i, 'fmt=json3');
      }
      const res = await fetch(url, { credentials: 'include' });
      const text = await res.text();
      if (!text || text.length < 2) {
        console.info(
          `[${EXTENSION_NAME}] player_url fetch empty (likely missing pot)`,
        );
        return;
      }
      await this.ingestPayload(text, 'player_url', url);
    } catch {
      /* ignore */
    }
  }

  private startDomFallback(): void {
    if (this.tracks.length === 0) {
      this.setStatus('no_captions');
      return;
    }
    this.acquisition = 'dom';
    this.setStatus('degraded_dom');
    this.domFallbackObserver?.disconnect();
    this.domFallbackObserver = observeDomCaptions((text) => {
      void this.onDomCaptionLine(text);
    });
    // Keep captions enabled so DOM text keeps updating; CSS hides the English.
    void this.bridge.command('ENABLE_CAPTIONS');
    if (this.settings?.enabled) this.ensureNativeCaptionHide();
  }

  /**
   * Live-translate one visible caption line (Immersive-like degraded path).
   * Empty text = native caption cleared — drop the overlay immediately so the
   * previous sentence cannot linger. Never paints English while translation
   * is enabled. A late result updates the existing cue in place (same window)
   * or is cache-only; it must not open a fresh multi-second window from "now".
   */
  private async onDomCaptionLine(text: string): Promise<void> {
    if (!this.settings?.enabled) {
      // Translation off: leave native CC alone (we already un-hid it).
      return;
    }

    const line = text.trim();
    if (!line) {
      // Native caption gone — invalidate in-flight work and clear overlay.
      this.domTranslateSeq += 1;
      this.displayCues = [];
      this.overlay.setCues([]);
      return;
    }

    const startedAt = this.video?.currentTime ?? 0;
    // Hold until the next native line or a clear replaces this cue list.
    // Do not use a short fixed end that outlives the speaker after a late paint.
    const holdEnd = startedAt + 600;
    const paintHeld = (body: string, pending: boolean) => [
      {
        id: 0,
        start: Math.max(0, startedAt - 0.05),
        end: holdEnd,
        text: body,
        pending,
      },
    ];

    const cached = this.domLineCache.get(line);
    if (cached) {
      this.domTranslateSeq += 1; // cancel any older in-flight line
      this.displayCues = paintHeld(cached, false);
      this.overlay.setCues(this.displayCues);
      return;
    }

    // Switch immediately (blank pending); fill Chinese when ready.
    this.displayCues = paintHeld('', true);
    this.overlay.setCues(this.displayCues);

    const seq = ++this.domTranslateSeq;
    try {
      const translator = new BackgroundTranslator(() => ({
        channel: this.settings!.translateChannel ?? 'basic',
        apiBaseUrl: this.settings!.apiBaseUrl,
        apiModel: this.settings!.apiModel,
        apiKey: this.settings!.apiKey,
        glossary: this.settings!.glossary,
        targetLang: this.settings!.targetLang,
        sourceLang: this.tracks.find((tr) => trackKey(tr) === this.selectedTrackKey)
          ?.languageCode,
        meta: this.meta,
      }));
      const items = await translator.translate({
        items: [{ id: 0, text: line }],
        targetLang: this.settings.targetLang,
        sourceLang: this.tracks.find((tr) => trackKey(tr) === this.selectedTrackKey)
          ?.languageCode,
      });
      if (seq !== this.domTranslateSeq) return;
      const zh = items[0]?.text?.trim();
      if (!zh) return;
      this.domLineCache.set(line, zh);
      if (this.domLineCache.size > 200) {
        const first = this.domLineCache.keys().next().value;
        if (first != null) this.domLineCache.delete(first);
      }
      const now = this.video?.currentTime ?? startedAt;
      // Too late for this spoken line — cache only, do not re-open a window.
      if (
        !shouldApplyLateTranslation({
          startedAt,
          currentTime: now,
          maxAgeSec: 1.8,
        })
      ) {
        return;
      }
      // Same capture window — swap text in place; do not restart from `now`.
      this.displayCues = paintHeld(zh, false);
      this.overlay.setCues(this.displayCues);
    } catch (err) {
      if (seq !== this.domTranslateSeq) return;
      const msg = err instanceof Error ? err.message : String(err);
      // Surface model-download / unavailable without falling back to English.
      if (/need_download|下载/i.test(msg)) {
        this.setStatus('need_model_download', msg);
        this.showOverlayNotice('请在扩展弹窗点击「下载浏览器翻译模型」');
      } else if (/unavailable|不支持/i.test(msg)) {
        this.setStatus('translator_unavailable', msg);
      }
      // Keep overlay blank rather than painting English.
    }
  }

  private async reloadSelectedTrack(): Promise<void> {
    const track = this.tracks.find((t) => trackKey(t) === this.selectedTrackKey);
    this.rawPayload = null;
    this.sentences = [];
    if (!track) return;
    await this.bridge.command('ENABLE_CAPTIONS', {
      languageCode: track.languageCode,
      kind: track.kind,
    });
    await sleep(1000);
    if (!this.rawPayload) await this.tryRecentCaptures();
    if (!this.rawPayload) await this.tryPlayerUrlFetch(track);
  }

  private async ingestPayload(
    body: string | object,
    acquisition: NonNullable<RuntimeStateSnapshot['acquisition']>,
    url?: string,
  ): Promise<void> {
    const cues = parseCaptionPayload(body);
    if (cues.length === 0) return;

    this.rawPayload = body;
    this.acquisition = acquisition;
    // Infer track from URL lang if possible
    if (url) {
      const lang = /[?&]lang=([^&]+)/.exec(url)?.[1];
      const kind = /[?&]kind=([^&]+)/.exec(url)?.[1] ?? '';
      if (lang) {
        const match = this.tracks.find(
          (t) =>
            t.languageCode === decodeURIComponent(lang) &&
            (kind ? t.kind === kind : true),
        );
        if (match) this.selectedTrackKey = trackKey(match);
      }
    }

    const track = this.tracks.find((t) => trackKey(t) === this.selectedTrackKey);
    if (track && isSimplifiedChinese(track)) {
      const { sentences } = preprocessCaptions(cues);
      this.sentences = sentences;
      this.setStatus('using_zh_track');
      // Use Chinese track directly as display text
      const translations = new Map(sentences.map((s) => [s.id, s.text]));
      this.displayCues = mapTranslationsToTimeline(sentences, translations).map(
        (d) => ({ ...d, pending: false, original: undefined }),
      );
      this.overlay.setCues(this.displayCues);
      this.publishState();
      return;
    }

    this.setStatus('reading_captions');
    const { sentences } = preprocessCaptions(cues);
    this.sentences = sentences;
    this.scheduler?.stop();
    this.scheduler = null;
    this.rebuildDisplay();

    await this.hydrateCacheAndTranslate(track);
  }

  private async hydrateCacheAndTranslate(
    track?: CaptionTrackInfo,
  ): Promise<void> {
    if (!this.settings?.enabled) {
      this.setStatus('ready');
      return;
    }
    const channel = this.settings.translateChannel ?? 'basic';
    if (
      channel === 'advanced' &&
      (!this.settings.apiKey || !this.settings.apiBaseUrl || !this.settings.apiModel)
    ) {
      this.setStatus('missing_api_key');
      this.showOverlayNotice(
        '未配置 API，请改用基础版或在高级设置中填写',
      );
      return;
    }

    if (channel === 'basic') {
      const avail = await chrome.runtime.sendMessage({
        type: 'GET_TRANSLATOR_AVAILABILITY',
        payload: {
          sourceLang: track?.languageCode ?? 'en',
          targetLang: this.settings.targetLang,
        },
      }).catch(() => null);
      if (!avail?.translatorPresent || avail?.availability === 'unavailable') {
        this.setStatus('translator_unavailable');
        this.showOverlayNotice(
          '浏览器翻译不可用（需 Chrome 138+），或改用高级设置',
        );
        return;
      }
      if (avail.availability === 'downloadable') {
        this.setStatus('need_model_download');
        // Do not paint English onto the overlay — prompt the user instead.
        this.showOverlayNotice('请在扩展弹窗点击「下载浏览器翻译模型」');
        return;
      }
      if (avail.availability === 'downloading') {
        this.setStatus('downloading_model');
      }
    }

    const key = buildCacheKey({
      videoId: this.videoId ?? 'unknown',
      trackKey: this.selectedTrackKey ?? trackKey(track ?? {
        baseUrl: '',
        languageCode: 'und',
        kind: '',
        name: '',
        isTranslated: false,
      }),
      sourceLang: track?.languageCode ?? 'und',
      targetLang: this.settings.targetLang,
      channel,
      service:
        channel === 'basic'
          ? BASIC_TRANSLATOR_SERVICE_ID
          : ADVANCED_TRANSLATOR_SERVICE_ID,
      model:
        channel === 'basic'
          ? BASIC_TRANSLATOR_MODEL_ID
          : this.settings.apiModel,
      promptVersion: channel === 'basic' ? 'builtin-v1' : PROMPT_VERSION,
    });

    const cached = await getCacheEntry(key);
    const seed = new Map<number, string>();
    if (cached?.translations) {
      for (const [id, text] of Object.entries(cached.translations)) {
        seed.set(Number(id), text);
      }
    }

    this.ensureScheduler();
    this.scheduler!.seedTranslations(seed);
    this.rebuildDisplay();
    if (seed.size >= this.sentences.length && this.sentences.length > 0) {
      this.setStatus('ready');
      this.publishState({ cacheHit: true });
      return;
    }
    this.setStatus('translating');
    this.scheduler!.setPlayhead(this.video?.currentTime ?? 0);
    this.scheduler!.start();
    this.publishState({ cacheHit: seed.size > 0 });
  }

  private ensureScheduler(): void {
    if (!this.settings) return;
    // Recreate when channel changes
    const channel = this.settings.translateChannel ?? 'basic';
    if (this.scheduler) {
      this.scheduler.setSentences(this.sentences);
      return;
    }
    const translator = new BackgroundTranslator(() => ({
      channel: this.settings!.translateChannel ?? 'basic',
      apiBaseUrl: this.settings!.apiBaseUrl,
      apiModel: this.settings!.apiModel,
      apiKey: this.settings!.apiKey,
      glossary: this.settings!.glossary,
      targetLang: this.settings!.targetLang,
      sourceLang: this.tracks.find((t) => trackKey(t) === this.selectedTrackKey)
        ?.languageCode,
      meta: this.meta,
    }));
    const basic = channel === 'basic';
    this.scheduler = new TranslateScheduler({
      translator,
      targetLang: this.settings.targetLang,
      glossary: basic ? undefined : this.settings.glossary,
      meta: basic ? undefined : this.meta,
      sourceLang: this.tracks.find((t) => trackKey(t) === this.selectedTrackKey)
        ?.languageCode,
      firstBatchSize: basic
        ? DEFAULTS.basicFirstBatchSize
        : DEFAULTS.firstBatchSize,
      laterBatchSize: basic
        ? DEFAULTS.basicLaterBatchSize
        : DEFAULTS.laterBatchSize,
      maxConcurrent: basic
        ? DEFAULTS.basicMaxConcurrentTranslate
        : DEFAULTS.maxConcurrentTranslate,
      onProgress: (map) => {
        void this.onTranslateProgress(map);
      },
      onError: (err) => {
        const notice = sanitizeOverlayError(err.message);
        if (err.code === 'quota') {
          this.setStatus('quota_exceeded', err.message);
          this.showOverlayNotice(notice || '额度不足');
        } else if (err.code === 'need_download') {
          this.setStatus('need_model_download', err.message);
          this.showOverlayNotice('请在扩展弹窗点击「下载浏览器翻译模型」');
        } else if (err.code === 'downloading') {
          this.setStatus('downloading_model', err.message);
        } else if (err.code === 'unavailable') {
          this.setStatus('translator_unavailable', err.message);
          this.showOverlayNotice(notice || '浏览器翻译不可用');
        } else if (err.code === 'auth') {
          this.setStatus('translate_failed', err.message);
          this.showOverlayNotice(notice || 'API 鉴权或权限失败，请打开扩展设置检查');
        } else {
          this.setStatus('translate_failed', err.message);
          this.showOverlayNotice(notice || '翻译失败，请打开扩展弹窗查看详情');
        }
      },
    });
    this.scheduler.setSentences(this.sentences);
    this.startPlayheadTicker();
  }

  /** Seek: clear stale overlay timing + retarget translate queue. */
  private onVideoSeeked = (): void => {
    const t = this.video?.currentTime ?? 0;
    // Overlay already listens to seeked; force a cue rebuild from current map.
    this.rebuildDisplay();
    this.scheduler?.onSeek(t);
  };

  /** Keep translate queue aligned to the live playhead (not only on seek). */
  private startPlayheadTicker(): void {
    this.stopPlayheadTicker();
    this.playheadTimer = window.setInterval(() => {
      if (!this.video) return;
      const t = this.video.currentTime;
      if (!this.scheduler || this.video.paused) return;
      this.scheduler.setPlayhead(t);
    }, 400);
  }

  private stopPlayheadTicker(): void {
    if (this.playheadTimer) {
      window.clearInterval(this.playheadTimer);
      this.playheadTimer = 0;
    }
  }

  private async onTranslateProgress(map: Map<number, string>): Promise<void> {
    this.rebuildDisplay(map);
    if (map.size >= this.sentences.length) this.setStatus('ready');
    else this.setStatus('translating');

    if (!this.settings || !this.videoId) return;
    const track = this.tracks.find((t) => trackKey(t) === this.selectedTrackKey);
    const channel = this.settings.translateChannel ?? 'basic';
    const key = buildCacheKey({
      videoId: this.videoId,
      trackKey: this.selectedTrackKey ?? 'unknown',
      sourceLang: track?.languageCode ?? 'und',
      targetLang: this.settings.targetLang,
      channel,
      model:
        channel === 'basic'
          ? BASIC_TRANSLATOR_MODEL_ID
          : this.settings.apiModel,
    });
    const translations: Record<string, string> = {};
    for (const [id, text] of map) translations[String(id)] = text;
    try {
      await putCacheEntry({
        key,
        videoId: this.videoId,
        trackKey: this.selectedTrackKey ?? 'unknown',
        sourceLang: track?.languageCode ?? 'und',
        targetLang: this.settings.targetLang,
        channel,
        service:
          channel === 'basic'
            ? BASIC_TRANSLATOR_SERVICE_ID
            : ADVANCED_TRANSLATOR_SERVICE_ID,
        model:
          channel === 'basic'
            ? BASIC_TRANSLATOR_MODEL_ID
            : this.settings.apiModel,
        promptVersion: channel === 'basic' ? 'builtin-v1' : PROMPT_VERSION,
        translations,
        sentences: this.sentences.map((s) => ({
          id: s.id,
          start: s.start,
          end: s.end,
          text: s.text,
        })),
      });
    } catch {
      /* ignore cache errors */
    }
    this.publishState();
  }

  private rebuildDisplay(map?: Map<number, string>): void {
    if (!this.settings?.enabled) {
      this.displayCues = [];
      this.overlay.setCues([]);
      return;
    }
    const translations = map ?? this.scheduler?.getTranslated() ?? new Map();
    // Chinese-only mode: blank pending cues so English source is never shown
    // as if it were the translation (manual-enable confusion vs Immersive).
    this.displayCues = mapTranslationsToTimeline(this.sentences, translations, {
      pendingDisplay: this.settings.bilingual ? 'source' : 'blank',
    });
    if (!this.settings.bilingual) {
      this.displayCues = this.displayCues.map((c) => ({
        ...c,
        original: undefined,
      }));
    }
    this.overlay.setCues(this.displayCues);
  }

  private ensureNativeCaptionHide(): void {
    this.nativeCaptionObserver?.disconnect();
    this.nativeCaptionObserver = hideNativeCaptions();
  }

  private clearNativeCaptionHide(): void {
    showNativeCaptions(document, this.nativeCaptionObserver);
    this.nativeCaptionObserver = null;
  }

  private showOverlayNotice(text: string): void {
    const t = this.video?.currentTime ?? 0;
    this.displayCues = [
      {
        id: 0,
        start: Math.max(0, t - 0.5),
        end: t + 12,
        text,
        pending: true,
      },
    ];
    this.overlay.setCues(this.displayCues);
  }

  private async retranslate(sentenceId: number): Promise<void> {
    if (
      this.settings?.translateChannel === 'advanced' &&
      !this.settings.apiKey
    ) {
      this.setStatus('missing_api_key');
      return;
    }
    this.ensureScheduler();
    this.setStatus('translating');
    await this.scheduler!.retranslateOne(sentenceId);
    const map = this.scheduler!.getTranslated();
    await this.onTranslateProgress(map);
  }

  private exportDeveloperDump(): void {
    downloadJson(`ytst-captions-${this.videoId ?? 'unknown'}.json`, {
      exportedAt: new Date().toISOString(),
      videoId: this.videoId,
      acquisition: this.acquisition,
      selectedTrackKey: this.selectedTrackKey,
      tracks: this.tracks,
      raw: this.rawPayload,
      sentences: this.sentences,
      note: 'Developer export for fixtures. Contains caption text only.',
    });
  }

  private setStatus(status: ExtensionStatus, detail = ''): void {
    this.status = status;
    this.statusDetail = detail || STATUS_LABELS[status] || status;
    this.publishState();
  }

  private snapshot(extra?: Partial<RuntimeStateSnapshot>): RuntimeStateSnapshot {
    return {
      status: this.status,
      statusDetail: this.statusDetail,
      translateChannel: this.settings?.translateChannel ?? 'basic',
      videoId: this.videoId,
      tracks: this.tracks,
      selectedTrackKey: this.selectedTrackKey,
      sentenceCount: this.sentences.length,
      translatedCount: this.scheduler?.getTranslated().size ?? 0,
      acquisition: this.acquisition,
      ...extra,
    };
  }

  private publishState(extra?: Partial<RuntimeStateSnapshot>): void {
    const state = this.snapshot(extra);
    void chrome.runtime.sendMessage({ type: 'STATE_UPDATED', state }).catch(() => {
      /* popup may be closed */
    });
    void chrome.storage.session
      ?.set?.({ runtime_state: state })
      .catch(() => undefined);
  }
}

function detectPageKind(): 'watch' | 'shorts' | 'live' | 'other' {
  const path = location.pathname;
  if (path.startsWith('/shorts/')) return 'shorts';
  if (path === '/watch') {
    if (document.querySelector('.ytp-live')) return 'live';
    return 'watch';
  }
  return 'other';
}

function videoIdFromUrl(): string | undefined {
  try {
    return new URL(location.href).searchParams.get('v') ?? undefined;
  } catch {
    return undefined;
  }
}

function waitForPlayer(timeoutMs: number): Promise<void> {
  const start = Date.now();
  return new Promise((resolve) => {
    const tick = () => {
      if (
        document.querySelector('#movie_player, .html5-video-player, video')
      ) {
        resolve();
        return;
      }
      if (Date.now() - start > timeoutMs) {
        resolve();
        return;
      }
      requestAnimationFrame(tick);
    };
    tick();
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
