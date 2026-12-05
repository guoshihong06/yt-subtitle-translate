import type { DisplayCue, Sentence } from '@/shared/types';

export interface PanelHandlers {
  onSeek: (time: number) => void;
  onCopy: (text: string) => void;
  onExportSrt: () => void;
  onExportTxt: () => void;
  onRetranslate: (sentenceId: number) => void;
}

/**
 * In-page subtitle panel (Shadow DOM). Not React — stays out of YouTube CSS.
 */
export class SubtitlePanel {
  private host: HTMLDivElement | null = null;
  private root: ShadowRoot | null = null;
  private listEl: HTMLDivElement | null = null;
  private searchEl: HTMLInputElement | null = null;
  private sentences: Sentence[] = [];
  private translations = new Map<number, string>();
  private handlers: PanelHandlers | null = null;
  private open = false;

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
        :host { all: initial; font-family: system-ui, "Noto Sans SC", sans-serif; }
        .fab {
          border:0; border-radius:999px; padding:10px 14px; background:#2b5cff;
          color:#fff; font-weight:700; cursor:pointer; box-shadow:0 6px 20px rgba(0,0,0,.35);
        }
        .panel {
          display:none; width:min(420px,92vw); max-height:min(70vh,640px);
          background:#12151b; color:#e8eaed; border:1px solid #2a2f3a; border-radius:12px;
          margin-bottom:10px; overflow:hidden; flex-direction:column;
        }
        .panel.open { display:flex; }
        .toolbar { display:flex; gap:6px; padding:8px; border-bottom:1px solid #2a2f3a; flex-wrap:wrap; }
        .toolbar input {
          flex:1; min-width:120px; border-radius:8px; border:1px solid #3a4150;
          background:#0f1115; color:#e8eaed; padding:6px 8px;
        }
        .toolbar button {
          border:0; border-radius:8px; padding:6px 8px; background:#243044; color:#fff; cursor:pointer;
        }
        .list { overflow:auto; padding:8px; display:flex; flex-direction:column; gap:8px; }
        .row {
          text-align:left; border:1px solid #2a2f3a; border-radius:8px; padding:8px;
          background:#1a1d24; cursor:pointer;
        }
        .row:hover { border-color:#4c8bf5; }
        .src { color:#9aa0a6; font-size:12px; margin-bottom:4px; }
        .dst { font-size:13px; }
        .meta { display:flex; justify-content:space-between; gap:8px; margin-top:6px; }
        .meta button { font-size:11px; }
      </style>
      <div class="panel">
        <div class="toolbar">
          <input class="search" placeholder="搜索原文/译文" />
          <button data-act="srt">导出 SRT</button>
          <button data-act="txt">导出 TXT</button>
          <button data-act="copy">复制</button>
        </div>
        <div class="list"></div>
      </div>
      <button class="fab" type="button">字幕面板</button>
    `;
    this.listEl = this.root.querySelector('.list');
    this.searchEl = this.root.querySelector('.search');
    const panel = this.root.querySelector('.panel') as HTMLDivElement;
    const fab = this.root.querySelector('.fab') as HTMLButtonElement;
    fab.addEventListener('click', () => {
      this.open = !this.open;
      panel.classList.toggle('open', this.open);
    });
    this.searchEl?.addEventListener('input', () => this.renderList());
    this.root.querySelector('[data-act="srt"]')?.addEventListener('click', () => {
      this.handlers?.onExportSrt();
    });
    this.root.querySelector('[data-act="txt"]')?.addEventListener('click', () => {
      this.handlers?.onExportTxt();
    });
    this.root.querySelector('[data-act="copy"]')?.addEventListener('click', () => {
      this.handlers?.onCopy(this.buildTxt());
    });
    parent.appendChild(this.host);
  }

  unmount(): void {
    this.host?.remove();
    this.host = null;
    this.root = null;
    this.listEl = null;
    this.searchEl = null;
  }

  setData(sentences: Sentence[], translations: Map<number, string>): void {
    this.sentences = sentences;
    this.translations = new Map(translations);
    this.renderList();
  }

  private renderList(): void {
    if (!this.listEl) return;
    const q = (this.searchEl?.value ?? '').trim().toLowerCase();
    this.listEl.innerHTML = '';
    for (const s of this.sentences) {
      const tr = this.translations.get(s.id) ?? '';
      if (
        q &&
        !s.text.toLowerCase().includes(q) &&
        !tr.toLowerCase().includes(q)
      ) {
        continue;
      }
      const row = document.createElement('div');
      row.className = 'row';
      row.innerHTML = `
        <div class="src"></div>
        <div class="dst"></div>
        <div class="meta">
          <span></span>
          <button type="button" data-re="1">重译</button>
        </div>
      `;
      (row.querySelector('.src') as HTMLElement).textContent = s.text;
      (row.querySelector('.dst') as HTMLElement).textContent =
        tr || '（尚未翻译，显示原文）';
      (row.querySelector('.meta span') as HTMLElement).textContent =
        `${fmtTime(s.start)} → ${fmtTime(s.end)}`;
      row.addEventListener('click', (e) => {
        if ((e.target as HTMLElement).dataset.re) return;
        this.handlers?.onSeek(s.start);
      });
      row.querySelector('[data-re]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.handlers?.onRetranslate(s.id);
      });
      this.listEl.appendChild(row);
    }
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
}

function fmtTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function srtTime(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  const ms = Math.floor((sec - Math.floor(sec)) * 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}
