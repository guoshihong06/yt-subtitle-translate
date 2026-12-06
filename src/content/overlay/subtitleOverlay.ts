import { DEFAULTS } from '@/shared/constants';
import type { DisplayCue, ExtensionSettings, SubtitleStylePreset } from '@/shared/types';
import { findCueIndexAt } from '@/core/timeline';

export class SubtitleOverlay {
  private host: HTMLDivElement | null = null;
  private root: ShadowRoot | null = null;
  private box: HTMLDivElement | null = null;
  private primaryEl: HTMLDivElement | null = null;
  private secondaryEl: HTMLDivElement | null = null;
  private cues: DisplayCue[] = [];
  private lastIndex = -1;
  private raf = 0;
  private video: HTMLVideoElement | null = null;
  private settings: ExtensionSettings | null = null;
  private hiddenForAd = false;
  private dragging = false;
  private dragStartY = 0;
  private dragStartBottom = 0;
  private onPositionChange?: (bottomPx: number) => void;

  mount(playerContainer: HTMLElement): void {
    this.unmount();
    this.host = document.createElement('div');
    this.host.id = 'ytst-overlay-host';
    this.host.style.cssText =
      'position:absolute;inset:0;pointer-events:none;z-index:9999;';
    this.root = this.host.attachShadow({ mode: 'open' });
    this.root.innerHTML = `
      <style>
        :host { all: initial; }
        .wrap {
          position: absolute; left: 50%; transform: translateX(-50%);
          width: min(70%, 900px); text-align: center; pointer-events: auto;
          cursor: grab; user-select: none;
        }
        .wrap.dragging { cursor: grabbing; }
        .line {
          display: inline-block; max-width: 100%;
          line-height: 1.35; font-family: "Noto Sans SC", "PingFang SC",
            system-ui, sans-serif; white-space: pre-wrap; word-break: break-word;
        }
        .primary { font-weight: 600; }
        .secondary { margin-top: 2px; opacity: 0.75; font-weight: 400; }
        .hidden { display: none !important; }
      </style>
      <div class="wrap">
        <div class="line primary"></div>
        <div class="line secondary"></div>
      </div>
    `;
    this.box = this.root.querySelector('.wrap');
    this.primaryEl = this.root.querySelector('.primary');
    this.secondaryEl = this.root.querySelector('.secondary');
    playerContainer.style.position =
      playerContainer.style.position || 'relative';
    playerContainer.appendChild(this.host);
    this.bindDrag();
    this.applySettings(this.settings);
  }

  unmount(): void {
    this.stop();
    this.host?.remove();
    this.host = null;
    this.root = null;
    this.box = null;
    this.primaryEl = null;
    this.secondaryEl = null;
  }

  setOnPositionChange(cb: (bottomPx: number) => void): void {
    this.onPositionChange = cb;
  }

  setVideo(video: HTMLVideoElement | null): void {
    this.video = video;
  }

  setCues(cues: DisplayCue[]): void {
    this.cues = cues;
    this.lastIndex = -1;
    this.renderAt(this.video?.currentTime ?? 0);
  }

  applySettings(settings: ExtensionSettings | null): void {
    this.settings = settings;
    if (!this.box || !settings) return;
    this.box.style.bottom = `${settings.positionBottomPx}px`;
    this.box.style.opacity = String(settings.opacity);
    if (this.primaryEl) {
      this.primaryEl.style.fontSize = `${settings.fontSize}px`;
      applyPreset(this.primaryEl, settings.stylePreset, true);
    }
    if (this.secondaryEl) {
      this.secondaryEl.style.fontSize = `${Math.max(12, settings.fontSize - 4)}px`;
      applyPreset(this.secondaryEl, settings.stylePreset, false);
    }
  }

  setHiddenForAd(hidden: boolean): void {
    this.hiddenForAd = hidden;
    if (this.box) this.box.classList.toggle('hidden', hidden);
  }

  start(): void {
    this.stop();
    const tick = () => {
      if (this.video && !this.video.paused) {
        this.renderAt(this.video.currentTime);
      }
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
    this.video?.addEventListener('seeked', this.onSeek);
    this.video?.addEventListener('timeupdate', this.onTimeUpdate);
  }

  stop(): void {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.video?.removeEventListener('seeked', this.onSeek);
    this.video?.removeEventListener('timeupdate', this.onTimeUpdate);
  }

  private onSeek = (): void => {
    this.renderAt(this.video?.currentTime ?? 0, true);
  };

  private onTimeUpdate = (): void => {
    // Also sync while paused scrubbing via progress bar in some browsers
    if (this.video?.paused) this.renderAt(this.video.currentTime);
  };

  private renderAt(time: number, force = false): void {
    if (!this.primaryEl || !this.secondaryEl || this.hiddenForAd) return;
    const idx = findCueIndexAt(this.cues, time, DEFAULTS.displayLeadSec);
    if (!force && idx === this.lastIndex) return;
    this.lastIndex = idx;
    if (idx < 0) {
      this.primaryEl.textContent = '';
      this.secondaryEl.textContent = '';
      this.secondaryEl.style.display = 'none';
      return;
    }
    const cue = this.cues[idx];
    this.primaryEl.textContent = cue.text;
    const bilingual = this.settings?.bilingual ?? false;
    if (bilingual && cue.original && cue.original !== cue.text) {
      this.secondaryEl.textContent = cue.original;
      this.secondaryEl.style.display = 'inline-block';
    } else {
      this.secondaryEl.textContent = '';
      this.secondaryEl.style.display = 'none';
    }
  }

  private bindDrag(): void {
    if (!this.box) return;
    const el = this.box;
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      this.dragging = true;
      el.classList.add('dragging');
      this.dragStartY = e.clientY;
      this.dragStartBottom =
        this.settings?.positionBottomPx ?? DEFAULTS.positionBottomPx;
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointermove', (e) => {
      if (!this.dragging || !this.settings) return;
      const dy = this.dragStartY - e.clientY;
      const next = Math.max(24, Math.min(280, this.dragStartBottom + dy));
      this.settings = { ...this.settings, positionBottomPx: next };
      el.style.bottom = `${next}px`;
    });
    const end = (e: PointerEvent) => {
      if (!this.dragging) return;
      this.dragging = false;
      el.classList.remove('dragging');
      try {
        el.releasePointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      if (this.settings) this.onPositionChange?.(this.settings.positionBottomPx);
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }
}

function applyPreset(
  el: HTMLElement,
  preset: SubtitleStylePreset,
  primary: boolean,
): void {
  el.style.textShadow = 'none';
  el.style.background = 'transparent';
  el.style.padding = '0';
  el.style.borderRadius = '0';
  el.style.color = primary ? '#fff' : 'rgba(255,255,255,0.85)';
  if (preset === 'outline') {
    el.style.textShadow =
      '0 0 2px #000, 0 0 3px #000, 1px 1px 2px rgba(0,0,0,0.85), -1px -1px 1px rgba(0,0,0,0.6)';
  } else if (preset === 'soft-bg') {
    el.style.background = 'rgba(0,0,0,0.35)';
    el.style.padding = '2px 8px';
    el.style.borderRadius = '6px';
    el.style.textShadow = '0 1px 2px rgba(0,0,0,0.5)';
  } else {
    el.style.background = 'rgba(0,0,0,0.55)';
    el.style.padding = '4px 12px';
    el.style.borderRadius = '4px';
  }
}

const NATIVE_HIDE_STYLE_ID = 'ytst-hide-native-captions';

/**
 * CSS that visually hides native CC without display:none on the caption
 * DOM we observe. display:none on .caption-window prevented timely reads
 * for the degraded DOM path (overlay never learned the line ended).
 */
export function nativeCaptionHideCss(): string {
  return `
    .ytp-caption-window-container,
    .caption-window,
    .captions-text,
    .ytp-caption-segment {
      opacity: 0 !important;
      visibility: hidden !important;
      pointer-events: none !important;
    }
    video::cue,
    video::-webkit-media-text-track-display {
      display: none !important;
    }
  `;
}

/**
 * Hide YouTube's native caption window visually (opacity/visibility) so our
 * overlay is readable, while leaving caption nodes in the layout tree so
 * MutationObserver can still see line changes and clears.
 */
export function hideNativeCaptions(doc: Document = document): MutationObserver {
  let style = doc.getElementById(NATIVE_HIDE_STYLE_ID) as HTMLStyleElement | null;
  if (!style) {
    style = doc.createElement('style');
    style.id = NATIVE_HIDE_STYLE_ID;
    doc.documentElement.appendChild(style);
  }
  style.textContent = nativeCaptionHideCss();
  const hideNode = (n: Element) => {
    const el = n as HTMLElement;
    el.style.setProperty('opacity', '0', 'important');
    el.style.setProperty('visibility', 'hidden', 'important');
    // Do NOT set display:none — observer needs live caption text updates.
  };
  const sweep = () => {
    doc
      .querySelectorAll(
        '.caption-window, .ytp-caption-window-container .ytp-caption-segment, .captions-text',
      )
      .forEach(hideNode);
  };
  sweep();
  const obs = new MutationObserver(sweep);
  obs.observe(doc.documentElement, { childList: true, subtree: true });
  return obs;
}

/** Undo hideNativeCaptions — used when the user turns translation off. */
export function showNativeCaptions(
  doc: Document = document,
  observer?: MutationObserver | null,
): void {
  observer?.disconnect();
  doc.getElementById(NATIVE_HIDE_STYLE_ID)?.remove();
  doc
    .querySelectorAll(
      '.caption-window, .ytp-caption-window-container .ytp-caption-segment, .captions-text',
    )
    .forEach((n) => {
      const el = n as HTMLElement;
      el.style.removeProperty('opacity');
      el.style.removeProperty('visibility');
      el.style.removeProperty('display');
    });
}
