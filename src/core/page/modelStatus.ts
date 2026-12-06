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
  return /需要先下载|下载浏览器翻译模型|downloadable|need_download|模型下载中/i.test(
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
