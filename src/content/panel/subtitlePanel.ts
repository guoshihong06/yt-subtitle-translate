import type { DisplayCue, ExtensionStatus, Sentence } from '@/shared/types';
import {
  canExportCaptions,
  filterPanelSentences,
  findActiveSentenceIndex,
  formatPanelTime,
  resolvePanelEmptyState,
  seekTimeForSentence,
} from './panelLogic';

export interface PanelHandlers {
  onSeek: (time: number) => void;
  onCopy: (text: string) => void;
  onExportSrt: () => void;
  onExportTxt: () => void;
  onRetranslate: (sentenceId: number) => void;
}

/**
 * In-page subtitle panel (Shadow DOM). Not React — stays out of YouTube CSS.
 * Inspired by useful caption-panel UX (seek, follow-playhead, bilingual list,
 * clear empty states) without cloning any third-party extension.
 */
export class SubtitlePanel {
  private host: HTMLDivElement | null = null;
  private root: ShadowRoot | null = null;
  private listEl: HTMLDivElement | null = null;
  private searchEl: HTMLInputElement | null = null;
  private emptyEl: HTMLDivElement | null = null;
  private statusEl: HTMLDivElement | null = null;
  private toastEl: HTMLDivElement | null = null;
  private exportSrtBtn: HTMLButtonElement | null = null;
  private exportTxtBtn: HTMLButtonElement | null = null;
  private copyBtn: HTMLButtonElement | null = null;
  private countEl: HTMLSpanElement | null = null;
  private sentences: Sentence[] = [];
  private translations = new Map<number, string>();
  private handlers: PanelHandlers | null = null;
  private open = false;
  private playhead = 0;
  private activeSentenceId: number | null = null;
  private status: ExtensionStatus = 'idle';
  private statusDetail = '';
  private toastTimer = 0;
  private followPlayhead = true;

  mount(parent: HTMLElement, handlers: PanelHandlers): void {
    this.unmount();
    this.handlers = handlers;
    this.host = document.createElement('div');
    this.host.id = 'ytst-panel-host';
    this.host.style.cssText =
      'position:fixed;right:12px;bottom:80px;z-index:100000;';
    this.root = this.host.attachShadow({ mode: 'open' });
    this.root.innerHTML = `
      <style>
        :host { all: initial; font-family: system-ui, -apple-system, "Segoe UI", Roboto, "PingFang SC", "Noto Sans SC", sans-serif; }
        .fab {
          border:0; border-radius:999px; padding:10px 14px; background:#2563eb;
          color:#fff; font-weight:700; cursor:pointer; box-shadow:0 6px 20px rgba(0,0,0,.35);
          font-size:13px;
        }
        .fab:hover { background:#1d4ed8; }
        .panel {
          display:none; width:min(440px,92vw); max-height:min(72vh,680px);
          background:#ffffff; color:#111827; border:1px solid #e5e7eb; border-radius:14px;
          margin-bottom:10px; overflow:hidden; flex-direction:column;
          box-shadow:0 8px 28px rgba(16,24,40,.14);
        }
        .panel.open { display:flex; }
        .header {
          display:flex; align-items:center; justify-content:space-between; gap:8px;
          padding:10px 12px 6px; border-bottom:1px solid #f3f4f6;
        }
        .header h2 {
          margin:0; font-size:14px; font-weight:650; letter-spacing:-0.01em; color:#111827;
        }
        .count { font-size:11px; color:#6b7280; font-variant-numeric:tabular-nums; }
        .status {
          display:none; margin:0 12px; padding:6px 8px; border-radius:8px;
          background:#eff6ff; border:1px solid #dbeafe; color:#1d4ed8;
          font-size:12px; line-height:1.4;
        }
        .status.show { display:block; }
        .status.warn { background:#fffbeb; border-color:#fde68a; color:#92400e; }
        .status.error { background:#fef2f2; border-color:#fecaca; color:#991b1b; }
        .toolbar { display:flex; gap:6px; padding:8px 12px; flex-wrap:wrap; align-items:center; }
        .toolbar input {
          flex:1; min-width:140px; border-radius:8px; border:1px solid #d1d5db;
          background:#fff; color:#111827; padding:7px 10px; font-size:13px; min-height:32px;
        }
        .toolbar input:focus {
          outline:none; border-color:#2563eb; box-shadow:0 0 0 3px rgba(37,99,235,.28);
        }
        .toolbar button {
          border:1px solid #d1d5db; border-radius:8px; padding:6px 10px; background:#fff;
          color:#111827; cursor:pointer; font-size:12px; font-weight:600; min-height:32px;
        }
        .toolbar button:hover:not(:disabled) { background:#f8f9fb; border-color:#9ca3af; }
        .toolbar button:disabled {
          opacity:0.45; cursor:not-allowed;
        }
        .list { overflow:auto; padding:8px 12px 12px; display:flex; flex-direction:column; gap:8px; flex:1; min-height:120px; }
        .row {
          text-align:left; border:1px solid #e5e7eb; border-radius:10px; padding:10px;
          background:#fff; cursor:pointer; transition:border-color .12s ease, background .12s ease, box-shadow .12s ease;
        }
        .row:hover { border-color:#93c5fd; background:#f8fbff; }
        .row.active {
          border-color:#2563eb; background:#eff6ff;
          box-shadow:0 0 0 1px rgba(37,99,235,.18);
        }
        .time {
          display:inline-flex; align-items:center; gap:4px;
          font-size:11px; font-weight:650; color:#2563eb;
          font-variant-numeric:tabular-nums; margin-bottom:6px;
        }
        .src { color:#6b7280; font-size:12px; margin-bottom:4px; line-height:1.45; word-break:break-word; }
        .dst { font-size:13px; color:#111827; line-height:1.45; word-break:break-word; font-weight:550; }
        .dst.pending { color:#9ca3af; font-weight:500; }
        .meta { display:flex; justify-content:flex-end; gap:8px; margin-top:8px; }
        .meta button {
          font-size:11px; border:1px solid #e5e7eb; border-radius:6px;
          background:#f8f9fb; color:#4b5563; padding:4px 8px; cursor:pointer;
        }
        .meta button:hover { border-color:#93c5fd; color:#1d4ed8; }
        .empty {
          display:none; margin:8px 4px 4px; padding:18px 14px; text-align:center;
          border:1px dashed #e5e7eb; border-radius:10px; background:#f8f9fb;
        }
        .empty.show { display:block; }
        .empty__title { margin:0 0 6px; font-size:13px; font-weight:650; color:#111827; }
        .empty__detail { margin:0; font-size:12px; color:#6b7280; line-height:1.5; }
        .toast {
          display:none; position:absolute; left:12px; right:12px; bottom:56px;
          padding:8px 10px; border-radius:8px; background:#111827; color:#fff;
          font-size:12px; text-align:center; box-shadow:0 6px 18px rgba(0,0,0,.25);
          z-index:2;
        }
        .toast.show { display:block; }
        .wrap { position:relative; display:flex; flex-direction:column; align-items:flex-end; }
      </style>
      <div class="wrap">
        <div class="panel">
          <div class="header">
            <h2>字幕面板</h2>
            <span class="count"></span>
          </div>
          <div class="status"></div>
          <div class="toolbar">
            <input class="search" type="search" placeholder="搜索原文 / 译文 / 时间" />
            <button data-act="srt" type="button">导出 SRT</button>
            <button data-act="txt" type="button">导出 TXT</button>
            <button data-act="copy" type="button">复制</button>
          </div>
          <div class="empty" aria-live="polite">
            <p class="empty__title"></p>
            <p class="empty__detail"></p>
          </div>
          <div class="list"></div>
          <div class="toast" role="status" aria-live="polite"></div>
        </div>
        <button class="fab" type="button">字幕面板</button>
      </div>
    `;
    this.listEl = this.root.querySelector('.list');
    this.searchEl = this.root.querySelector('.search');
    this.emptyEl = this.root.querySelector('.empty');
    this.statusEl = this.root.querySelector('.status');
    this.toastEl = this.root.querySelector('.toast');
    this.exportSrtBtn = this.root.querySelector('[data-act="srt"]');
    this.exportTxtBtn = this.root.querySelector('[data-act="txt"]');
    this.copyBtn = this.root.querySelector('[data-act="copy"]');
    this.countEl = this.root.querySelector('.count');
    const panel = this.root.querySelector('.panel') as HTMLDivElement;
    const fab = this.root.querySelector('.fab') as HTMLButtonElement;
    fab.addEventListener('click', () => {
      this.open = !this.open;
      panel.classList.toggle('open', this.open);
      if (this.open) {
        this.renderList();
        this.scrollActiveIntoView(true);
      }
    });
    this.searchEl?.addEventListener('input', () => {
      this.followPlayhead = !(this.searchEl?.value.trim());
      this.renderList();
    });
    this.listEl?.addEventListener('scroll', () => {
      // User scrolled away — pause follow until next seek/open or clear search.
      if (!this.followPlayhead) return;
      // Keep follow on programmatic scrolls only; wheel/touch will set this via pointer.
    });
    this.listEl?.addEventListener(
      'wheel',
      () => {
        this.followPlayhead = false;
      },
      { passive: true },
    );
    this.exportSrtBtn?.addEventListener('click', () => this.handleExport('srt'));
    this.exportTxtBtn?.addEventListener('click', () => this.handleExport('txt'));
    this.copyBtn?.addEventListener('click', () => this.handleCopy());
    parent.appendChild(this.host);
    this.syncActionButtons();
    this.renderStatus();
    this.renderList();
  }

  unmount(): void {
    if (this.toastTimer) {
      window.clearTimeout(this.toastTimer);
      this.toastTimer = 0;
    }
    this.host?.remove();
    this.host = null;
    this.root = null;
    this.listEl = null;
    this.searchEl = null;
    this.emptyEl = null;
    this.statusEl = null;
    this.toastEl = null;
    this.exportSrtBtn = null;
    this.exportTxtBtn = null;
    this.copyBtn = null;
    this.countEl = null;
  }

  setData(sentences: Sentence[], translations: Map<number, string>): void {
    this.sentences = sentences;
    this.translations = new Map(translations);
    const idx = findActiveSentenceIndex(this.sentences, this.playhead);
    this.activeSentenceId = idx >= 0 ? this.sentences[idx].id : null;
    this.syncActionButtons();
    this.renderList();
    this.scrollActiveIntoView(false);
  }

  setStatus(status: ExtensionStatus, detail = ''): void {
    this.status = status;
    this.statusDetail = detail;
    this.renderStatus();
    this.renderList();
  }

  setPlayhead(time: number): void {
    this.playhead = time;
    const idx = findActiveSentenceIndex(this.sentences, time);
    const nextId = idx >= 0 ? this.sentences[idx].id : null;
    if (nextId === this.activeSentenceId) return;
    this.activeSentenceId = nextId;
    this.updateActiveRow();
    this.scrollActiveIntoView(false);
  }

  buildTxt(): string {
    return this.sentences
      .map((s) => {
        const tr = this.translations.get(s.id);
        return tr ? `${s.text}\n${tr}` : s.text;
      })
      .join('\n\n');
  }

  buildSrt(displayCues?: DisplayCue[]): string {
    const cues =
      displayCues && displayCues.length > 0
        ? displayCues
        : this.sentences.map((s) => ({
            id: s.id,
            start: s.start,
            end: s.end,
            text: this.translations.get(s.id) ?? s.text,
          }));
    return cues
      .map((c, i) => {
        const body =
          'original' in c && (c as DisplayCue).original
            ? `${c.text}\n${(c as DisplayCue).original}`
            : c.text;
        return `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${body}\n`;
      })
      .join('\n');
  }

  private handleExport(kind: 'srt' | 'txt'): void {
    if (!canExportCaptions(this.sentences.length)) {
      this.showToast('暂无字幕可导出');
      return;
    }
    if (kind === 'srt') this.handlers?.onExportSrt();
    else this.handlers?.onExportTxt();
  }

  private handleCopy(): void {
    if (!canExportCaptions(this.sentences.length)) {
      this.showToast('暂无字幕可复制');
      return;
    }
    this.handlers?.onCopy(this.buildTxt());
    this.showToast('已复制到剪贴板');
  }

  private syncActionButtons(): void {
    const enabled = canExportCaptions(this.sentences.length);
    for (const btn of [this.exportSrtBtn, this.exportTxtBtn, this.copyBtn]) {
      if (!btn) continue;
      btn.disabled = !enabled;
      btn.title = enabled ? '' : '暂无字幕可导出';
    }
  }

  private renderStatus(): void {
    if (!this.statusEl) return;
    const notable =
      this.status === 'translating' ||
      this.status === 'reading_captions' ||
      this.status === 'detecting' ||
      this.status === 'downloading_model' ||
      this.status === 'no_captions' ||
      this.status === 'translate_failed' ||
      this.status === 'quota_exceeded' ||
      this.status === 'missing_api_key' ||
      this.status === 'need_model_download' ||
      this.status === 'translator_unavailable' ||
      this.status === 'unsupported_live' ||
      this.status === 'unsupported_shorts' ||
      this.status === 'degraded_dom';

    if (!notable) {
      this.statusEl.className = 'status';
      this.statusEl.textContent = '';
      return;
    }

    const warn =
      this.status === 'no_captions' ||
      this.status === 'degraded_dom' ||
      this.status === 'need_model_download' ||
      this.status === 'unsupported_live' ||
      this.status === 'unsupported_shorts';
    const error =
      this.status === 'translate_failed' ||
      this.status === 'quota_exceeded' ||
      this.status === 'missing_api_key' ||
      this.status === 'translator_unavailable';

    this.statusEl.className = `status show${error ? ' error' : warn ? ' warn' : ''}`;
    this.statusEl.textContent = this.statusDetail || this.status;
  }

  private renderList(): void {
    if (!this.listEl || !this.emptyEl) return;
    const q = this.searchEl?.value ?? '';
    const filtered = filterPanelSentences(this.sentences, this.translations, q);
    const empty = resolvePanelEmptyState({
      sentenceCount: this.sentences.length,
      filteredCount: filtered.length,
      status: this.status,
      hasQuery: q.trim().length > 0,
    });

    if (this.countEl) {
      if (this.sentences.length === 0) {
        this.countEl.textContent = '';
      } else if (filtered.length !== this.sentences.length) {
        this.countEl.textContent = `${filtered.length}/${this.sentences.length} 句`;
      } else {
        const done = [...this.translations.keys()].filter((id) =>
          this.sentences.some((s) => s.id === id),
        ).length;
        this.countEl.textContent = `${done}/${this.sentences.length} 已译`;
      }
    }

    this.listEl.innerHTML = '';
    if (empty) {
      this.emptyEl.classList.add('show');
      const title = this.emptyEl.querySelector('.empty__title');
      const detail = this.emptyEl.querySelector('.empty__detail');
      if (title) title.textContent = empty.title;
      if (detail) detail.textContent = empty.detail;
      return;
    }

    this.emptyEl.classList.remove('show');

    for (const s of filtered) {
      const tr = this.translations.get(s.id);
      const pending = tr == null || tr.trim() === '';
      const row = document.createElement('div');
      row.className = 'row';
      row.dataset.sentenceId = String(s.id);
      if (this.activeSentenceId === s.id) row.classList.add('active');
      row.innerHTML = `
        <div class="time"></div>
        <div class="src"></div>
        <div class="dst"></div>
        <div class="meta">
          <button type="button" data-re="1">重译</button>
        </div>
      `;
      (row.querySelector('.time') as HTMLElement).textContent =
        `${formatPanelTime(s.start)} → ${formatPanelTime(s.end)}`;
      (row.querySelector('.src') as HTMLElement).textContent = s.text;
      const dst = row.querySelector('.dst') as HTMLElement;
      if (pending) {
        dst.classList.add('pending');
        dst.textContent = '（翻译中…）';
      } else {
        dst.textContent = tr!;
      }
      row.addEventListener('click', (e) => {
        if ((e.target as HTMLElement).closest('[data-re]')) return;
        this.followPlayhead = true;
        this.handlers?.onSeek(seekTimeForSentence(s));
      });
      row.querySelector('[data-re]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.handlers?.onRetranslate(s.id);
      });
      this.listEl.appendChild(row);
    }
  }

  private updateActiveRow(): void {
    if (!this.listEl) return;
    for (const el of this.listEl.querySelectorAll('.row')) {
      const id = Number((el as HTMLElement).dataset.sentenceId);
      el.classList.toggle('active', id === this.activeSentenceId);
    }
  }

  private scrollActiveIntoView(force: boolean): void {
    if (!this.open || !this.listEl) return;
    if (!force && !this.followPlayhead) return;
    if (this.activeSentenceId == null) return;
    const row = this.listEl.querySelector(
      `.row[data-sentence-id="${this.activeSentenceId}"]`,
    ) as HTMLElement | null;
    row?.scrollIntoView({ block: 'nearest', behavior: force ? 'auto' : 'smooth' });
  }

  private showToast(message: string): void {
    if (!this.toastEl) return;
    this.toastEl.textContent = message;
    this.toastEl.classList.add('show');
    if (this.toastTimer) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toastEl?.classList.remove('show');
      this.toastTimer = 0;
    }, 2200);
  }
}

function srtTime(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  const ms = Math.floor((sec - Math.floor(sec)) * 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}
