import { describe, expect, it } from 'vitest';
import {
  friendlyDownloadError,
  isIncompleteTranslationStatus,
  isModelDownloadError,
  pageModelStatusFromAvailability,
  shouldClearDownloadUi,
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
    expect(
      isModelDownloadError(
        'other',
        'Unable to create translator for the given source and target language.',
      ),
    ).toBe(true);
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

  it('maps raw Chrome errors to short Chinese copy', () => {
    const zh = friendlyDownloadError(
      new Error(
        'Unable to create translator for the given source and target language.',
      ),
    );
    expect(zh).toMatch(/中文|模型|重试|忽略/);
    expect(zh).not.toMatch(/Unable to create/);
    const quota = friendlyDownloadError(
      new Error('The translation service count exceeded the limitation.'),
    );
    expect(quota).toMatch(/上限/);
    expect(quota).not.toMatch(/limitation/);
  });

  it('clears download UI when availability or live translations say ready', () => {
    expect(
      shouldClearDownloadUi({
        availability: 'available',
        translatedCount: 0,
        staleNeedFlag: true,
      }),
    ).toBe(true);
    expect(
      shouldClearDownloadUi({
        availability: 'downloadable',
        translatedCount: 12,
        staleNeedFlag: true,
      }),
    ).toBe(true);
    expect(
      shouldClearDownloadUi({
        availability: 'downloadable',
        translatedCount: 0,
        staleNeedFlag: true,
      }),
    ).toBe(false);
  });

  it('marks pending / need_download / error as incomplete', () => {
    expect(isIncompleteTranslationStatus('pending')).toBe(true);
    expect(isIncompleteTranslationStatus('need_download')).toBe(true);
    expect(isIncompleteTranslationStatus('error')).toBe(true);
    expect(isIncompleteTranslationStatus('done')).toBe(false);
  });
});
