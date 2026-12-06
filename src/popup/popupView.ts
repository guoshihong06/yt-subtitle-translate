import {
  isHttpPageUrl,
  shouldDisablePageBilingualOnUrl,
} from '@/core/page';

export type PopupTabKind = 'youtube' | 'webpage' | 'other';

export function classifyPopupTab(url?: string | null): PopupTabKind {
  if (!url) return 'other';
  if (shouldDisablePageBilingualOnUrl(url)) return 'youtube';
  if (isHttpPageUrl(url)) return 'webpage';
  return 'other';
}

export interface PageBilingualStatusInput {
  enabled: boolean;
  needModel: boolean;
  modelBlocked?: boolean;
  translatedCount: number;
  failedCount?: number;
}

export interface PopupStatusView {
  text: string;
  tone: 'ok' | 'warn';
  meta?: string;
}

/** Status copy for a normal (non-YouTube) webpage. */
export function pageBilingualStatusView(
  input: PageBilingualStatusInput,
): PopupStatusView {
  if (!input.enabled) {
    return { text: '已关闭网页双语对照', tone: 'ok' };
  }
  if (input.needModel || input.modelBlocked) {
    return {
      text: '需要下载浏览器翻译模型',
      tone: 'warn',
      meta: input.translatedCount > 0 ? `已译 ${input.translatedCount} 段` : undefined,
    };
  }
  if (input.translatedCount > 0) {
    const pending = (input.failedCount ?? 0) > 0;
    return {
      text: pending ? '正在翻译网页…' : '已开启网页双语对照',
      tone: 'ok',
      meta: `已译 ${input.translatedCount} 段`,
    };
  }
  return { text: '已开启网页双语对照', tone: 'ok' };
}

export function otherTabStatusView(): PopupStatusView {
  return {
    text: '打开一个网页以使用双语对照，或打开 YouTube 以翻译字幕',
    tone: 'ok',
  };
}

/** Enable-success hint. Never mention the download button unless it is shown. */
export function enablePageBilingualMessage(needDownloadButton: boolean): string {
  if (needDownloadButton) {
    return '已启用：当前网站将在原文下方显示译文。请点击下方按钮下载翻译模型。';
  }
  return '已启用：当前网站将在原文下方显示译文';
}

/** Drop stale “click download below” lines when the button is not visible. */
export function sanitizePageHint(
  message: string,
  downloadButtonVisible: boolean,
): string {
  if (!message) return message;
  if (
    !downloadButtonVisible &&
    /请点下方下载|请点击下方/.test(message)
  ) {
    return enablePageBilingualMessage(false);
  }
  return message;
}

/**
 * Hide “授权全部网站并开启” once all-http hosts are granted,
 * or the current site is already usable.
 */
export function shouldShowGrantAllSitesButton(opts: {
  hasAllHttpHosts: boolean;
  currentOriginGranted: boolean;
}): boolean {
  if (opts.hasAllHttpHosts) return false;
  if (opts.currentOriginGranted) return false;
  return true;
}
