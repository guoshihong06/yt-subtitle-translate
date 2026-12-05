/**
 * MAIN-world inject: intercept player timedtext XHR/fetch, talk to player API.
 * Must stay lightweight; no secrets.
 */
(() => {
  const SOURCE = 'yt-subtitle-translate';
  type BridgeType =
    | 'INJECT_READY'
    | 'CONTENT_READY'
    | 'TIMEDTEXT_CAPTURE'
    | 'TRACK_LIST'
    | 'PLAYER_STATE'
    | 'COMMAND'
    | 'COMMAND_RESULT'
    | 'DOM_CAPTION';

  interface Envelope<T = unknown> {
    source: string;
    type: BridgeType;
    payload?: T;
    requestId?: string;
  }

  const recentCaptures: Array<{
    url: string;
    body: string;
    at: number;
  }> = [];
  const MAX_RECENT = 6;

  function emit<T>(type: BridgeType, payload?: T, requestId?: string): void {
    window.postMessage(
      { source: SOURCE, type, payload, requestId } satisfies Envelope<T>,
      window.location.origin,
    );
  }

  function isTimedtextUrl(url: string): boolean {
    return /\/api\/timedtext/i.test(url) || /[?&]fmt=json3/i.test(url);
  }

  function remember(url: string, body: string): void {
    if (!body || body.length < 2) return;
    recentCaptures.unshift({ url, body, at: Date.now() });
    if (recentCaptures.length > MAX_RECENT) recentCaptures.pop();
    emit('TIMEDTEXT_CAPTURE', {
      url,
      body,
      // never log body in console
      byteLength: body.length,
    });
  }

  // --- XHR intercept (player commonly uses XHR for timedtext) ---
  const xhrOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (
    method: string,
    url: string | URL,
    ...rest: unknown[]
  ) {
    const urlStr = String(url);
    (this as XMLHttpRequest & { __ytstUrl?: string }).__ytstUrl = urlStr;
    if (isTimedtextUrl(urlStr)) {
      this.addEventListener('load', function () {
        try {
          const raw = (this as XMLHttpRequest).responseText;
          if (raw && raw.length > 0) remember(urlStr, raw);
        } catch {
          /* ignore */
        }
      });
    }
    return xhrOpen.apply(
      this,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      [method, url, ...(rest as any[])] as any,
    );
  };

  // --- fetch intercept ---
  const origFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    const res = await origFetch(input, init);
    if (isTimedtextUrl(url)) {
      try {
        const clone = res.clone();
        const text = await clone.text();
        if (text && text.length > 0) remember(url, text);
      } catch {
        /* ignore */
      }
    }
    return res;
  };

  function getPlayer(): {
    getVideoData?: () => { video_id?: string };
    getPlayerResponse?: () => unknown;
    getOption?: (module: string, option: string) => unknown;
    setOption?: (module: string, option: string, value: unknown) => void;
    toggleSubtitles?: () => void;
    isAtLiveHead?: () => boolean;
    getCurrentTime?: () => number;
    getAdState?: () => number;
  } | null {
    const doc = document as Document & {
      getElementById(id: string): HTMLElement | null;
    };
    const el =
      doc.getElementById('movie_player') ||
      doc.querySelector('.html5-video-player');
    return (el as unknown as ReturnType<typeof getPlayer>) ?? null;
  }

  function extractTracks(): unknown[] {
    const player = getPlayer();
    try {
      const pr = player?.getPlayerResponse?.() as {
        captions?: {
          playerCaptionsTracklistRenderer?: {
            captionTracks?: unknown[];
          };
        };
      };
      const tracks =
        pr?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
      if (Array.isArray(tracks) && tracks.length) return tracks;
    } catch {
      /* ignore */
    }
    try {
      const list = player?.getOption?.('captions', 'tracklist');
      if (Array.isArray(list) && list.length) return list;
    } catch {
      /* ignore */
    }
    // ytInitialPlayerResponse may be stale after SPA nav — still useful as hint
    try {
      const w = window as unknown as {
        ytInitialPlayerResponse?: {
          captions?: {
            playerCaptionsTracklistRenderer?: { captionTracks?: unknown[] };
          };
        };
      };
      const tracks =
        w.ytInitialPlayerResponse?.captions
          ?.playerCaptionsTracklistRenderer?.captionTracks;
      if (Array.isArray(tracks)) return tracks;
    } catch {
      /* ignore */
    }
    return [];
  }

  function normalizeTrack(raw: Record<string, unknown>) {
    const nameObj = raw.name as
      | { simpleText?: string; runs?: Array<{ text?: string }> }
      | string
      | undefined;
    let name = '';
    if (typeof nameObj === 'string') name = nameObj;
    else if (nameObj?.simpleText) name = nameObj.simpleText;
    else if (nameObj?.runs)
      name = nameObj.runs.map((r) => r.text ?? '').join('');
    const baseUrl = typeof raw.baseUrl === 'string' ? raw.baseUrl : '';
    return {
      baseUrl,
      languageCode:
        typeof raw.languageCode === 'string' ? raw.languageCode : '',
      kind: typeof raw.kind === 'string' ? raw.kind : '',
      name: name || String(raw.languageCode ?? 'unknown'),
      isTranslated: /[?&]tlang=/.test(baseUrl) || Boolean(raw.translationLanguage),
      vssId: typeof raw.vssId === 'string' ? raw.vssId : undefined,
    };
  }

  function videoIdFromLocation(): string | undefined {
    try {
      const u = new URL(location.href);
      if (u.pathname.startsWith('/shorts/')) {
        return u.pathname.split('/')[2];
      }
      if (u.pathname === '/watch') return u.searchParams.get('v') ?? undefined;
      return u.searchParams.get('v') ?? undefined;
    } catch {
      return undefined;
    }
  }

  function pageKind(): 'watch' | 'shorts' | 'live' | 'other' {
    const path = location.pathname;
    if (path.startsWith('/shorts/')) return 'shorts';
    if (path === '/watch') {
      const player = getPlayer();
      try {
        if (player?.isAtLiveHead?.()) return 'live';
      } catch {
        /* ignore */
      }
      // live badge heuristic
      if (document.querySelector('.ytp-live')) return 'live';
      return 'watch';
    }
    return 'other';
  }

  function enableCaptions(languageCode?: string, kind?: string): boolean {
    const player = getPlayer();
    if (!player?.setOption) return false;
    try {
      const tracklist = extractTracks().map((t) =>
        normalizeTrack(t as Record<string, unknown>),
      );
      let track = tracklist[0];
      if (languageCode) {
        track =
          tracklist.find(
            (t) =>
              t.languageCode === languageCode &&
              (kind == null || t.kind === kind) &&
              !t.isTranslated,
          ) ?? track;
      }
      if (!track) return false;
      player.setOption('captions', 'track', {
        languageCode: track.languageCode,
        kind: track.kind || undefined,
      });
      return true;
    } catch {
      return false;
    }
  }

  function hideCaptions(): void {
    const player = getPlayer();
    try {
      player?.setOption?.('captions', 'track', {});
    } catch {
      /* ignore */
    }
  }

  function handleCommand(payload: {
    action: string;
    languageCode?: string;
    kind?: string;
  }): unknown {
    switch (payload.action) {
      case 'GET_STATE': {
        const player = getPlayer();
        let videoId = videoIdFromLocation();
        try {
          videoId = player?.getVideoData?.()?.video_id ?? videoId;
        } catch {
          /* ignore */
        }
        return {
          videoId,
          pageKind: pageKind(),
          currentTime: player?.getCurrentTime?.() ?? 0,
          tracks: extractTracks().map((t) =>
            normalizeTrack(t as Record<string, unknown>),
          ),
          recentCaptures: recentCaptures.map((c) => ({
            url: c.url,
            body: c.body,
            byteLength: c.body.length,
            at: c.at,
          })),
        };
      }
      case 'ENABLE_CAPTIONS':
        return { ok: enableCaptions(payload.languageCode, payload.kind) };
      case 'HIDE_CAPTIONS':
        hideCaptions();
        return { ok: true };
      case 'GET_RECENT_CAPTURES':
        return {
          captures: recentCaptures.map((c) => ({
            url: c.url,
            body: c.body,
            at: c.at,
          })),
        };
      default:
        return { ok: false, error: 'unknown_action' };
    }
  }

  window.addEventListener('message', (event: MessageEvent) => {
    if (event.source !== window) return;
    if (event.origin !== window.location.origin) return;
    const data = event.data as Envelope | null;
    if (!data || data.source !== SOURCE) return;
    if (data.type === 'CONTENT_READY') {
      emit('INJECT_READY', { href: location.href });
      return;
    }
    if (data.type === 'COMMAND') {
      const result = handleCommand(
        (data.payload ?? { action: '' }) as {
          action: string;
          languageCode?: string;
          kind?: string;
        },
      );
      emit('COMMAND_RESULT', result, data.requestId);
    }
  });

  emit('INJECT_READY', { href: location.href });
})();
