import { describe, expect, it } from 'vitest';
import {
  isModelDownloadError,
  pageModelStatusFromAvailability,
  shouldRetryPageHosts,
} from '@/core/page';

describe('page model status', () => {
  it('maps Translator availability', () => {
    expect(pageModelStatusFromAvailability('available')).toBe('ready');
    expect(pageModelStatusFromAvailability('downloadable')).toBe(
      'need_download',
    );
    expect(pageModelStatusFromAvailability('downloading')).toBe('downloading');
    expect(pageModelStatusFromAvailability('unavailable')).toBe('unavailable');
  });

  it('detects model-download errors from code or message', () => {
    expect(isModelDownloadError('need_download', '')).toBe(true);
    expect(isModelDownloadError('other', '需要先下载浏览器翻译模型')).toBe(
      true,
    );
    expect(isModelDownloadError('network', 'timeout')).toBe(false);
  });

  it('retries failed hosts only when model is ready', () => {
    expect(
      shouldRetryPageHosts({ modelStatus: 'ready', hasFailedHosts: true }),
    ).toBe(true);
    expect(
      shouldRetryPageHosts({
        modelStatus: 'need_download',
        hasFailedHosts: true,
      }),
    ).toBe(false);
    expect(
      shouldRetryPageHosts({ modelStatus: 'ready', hasFailedHosts: false }),
    ).toBe(false);
  });
});
