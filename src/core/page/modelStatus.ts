/**
 * Pure helpers for webpage-bilingual Translator model lifecycle.
 * Keeps popup / content script behavior testable without Chrome.
 */

export type PageModelStatus =
  | 'ready'
  | 'need_download'
  | 'downloading'
  | 'unavailable';

export function pageModelStatusFromAvailability(
  availability: string | undefined | null,
): PageModelStatus {
  switch (availability) {
    case 'available':
      return 'ready';
    case 'downloadable':
      return 'need_download';
    case 'downloading':
      return 'downloading';
    case 'unavailable':
      return 'unavailable';
    default:
      return 'unavailable';
  }
}

export function isModelDownloadError(
  errorCode?: string | null,
  message?: string | null,
): boolean {
  if (errorCode === 'need_download' || errorCode === 'downloading') return true;
  const msg = message ?? '';
  return /需要先下载|下载浏览器翻译模型|downloadable|need_download|模型下载中|Unable to create translator|create translator/i.test(
    msg,
  );
}

/** After model becomes ready, error/pending hosts should be retried. */
export function shouldRetryPageHosts(opts: {
  modelStatus: PageModelStatus;
  hasFailedHosts: boolean;
}): boolean {
  return opts.modelStatus === 'ready' && opts.hasFailedHosts;
}

/**
 * Map raw Chrome / Translator errors to a short Chinese line for the popup.
 * Never surface long English exception text to the user.
 */
export function friendlyDownloadError(raw: unknown): string {
  const msg = raw instanceof Error ? raw.message : String(raw ?? '');
  if (/translation service count exceeded|exceeded the limitation|翻译实例已达/i.test(msg)) {
    return '浏览器翻译实例已达上限，请稍后再试，或关闭其他正在翻译的标签页';
  }
  if (/Unable to create translator|create translator|given source and target/i.test(msg)) {
    return '暂时无法创建翻译模型，请稍后再试；若页面已出现中文可忽略此提示';
  }
  if (/NotAllowedError|user activation|gesture|手势/i.test(msg)) {
    return '需要再次点击下载按钮以完成模型安装';
  }
  if (/unavailable|不支持|138/i.test(msg)) {
    return '当前浏览器翻译不可用（需 Chrome 桌面版 138+），或改用高级设置';
  }
  if (/downloadable|需要先下载|need_download/i.test(msg)) {
    return '还需要下载浏览器翻译模型，请再试一次';
  }
  if (/network|Failed to fetch|超时|timeout/i.test(msg)) {
    return '下载失败，请检查网络后重试';
  }
  // Keep a short Chinese fallback — do not echo raw English.
  return '模型下载未完成，请稍后重试；若页面已开始显示译文，可忽略';
}

/**
 * Whether the popup should clear the failed/need-download download UI.
 * Prefer reality (availability / live translations) over a stale failure flag.
 */
export function shouldClearDownloadUi(opts: {
  availability?: string | null;
  translatedCount?: number;
  staleNeedFlag?: boolean;
}): boolean {
  if ((opts.translatedCount ?? 0) > 0) return true;
  if (opts.availability === 'available') return true;
  return false;
}

/** data-status values that still need a translation attempt */
export function isIncompleteTranslationStatus(
  status: string | null | undefined,
): boolean {
  return (
    status === 'pending' ||
    status === 'need_download' ||
    status === 'error' ||
    status == null ||
    status === ''
  );
}
