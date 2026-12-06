import { describe, expect, it } from 'vitest';
import {
  classifyPopupTab,
  enablePageBilingualMessage,
  pageBilingualStatusView,
  sanitizePageHint,
  shouldShowGrantAllSitesButton,
} from '@/popup/popupView';

describe('classifyPopupTab', () => {
  it('treats YouTube as caption status, not page bilingual', () => {
    expect(
      classifyPopupTab('https://www.youtube.com/watch?v=jNQXAC9IVRw'),
    ).toBe('youtube');
    expect(classifyPopupTab('https://youtu.be/jNQXAC9IVRw')).toBe('youtube');
  });

  it('treats Wikipedia / MDN as webpage', () => {
    expect(classifyPopupTab('https://en.wikipedia.org/wiki/Tea')).toBe(
      'webpage',
    );
    expect(
      classifyPopupTab(
        'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Introduction',
      ),
    ).toBe('webpage');
  });

  it('treats chrome pages as other', () => {
    expect(classifyPopupTab('chrome://extensions')).toBe('other');
    expect(classifyPopupTab('')).toBe('other');
  });
});

describe('pageBilingualStatusView', () => {
  it('shows off / on / translating / need-model for the current page', () => {
    expect(
      pageBilingualStatusView({
        enabled: false,
        needModel: false,
        translatedCount: 56,
      }).text,
    ).toBe('已关闭网页双语对照');

    const done = pageBilingualStatusView({
      enabled: true,
      needModel: false,
      translatedCount: 56,
    });
    expect(done.text).toBe('已开启网页双语对照');
    expect(done.meta).toBe('已译 56 段');
    expect(done.tone).toBe('ok');

    const mid = pageBilingualStatusView({
      enabled: true,
      needModel: false,
      translatedCount: 12,
      failedCount: 3,
    });
    expect(mid.text).toBe('正在翻译网页…');

    const need = pageBilingualStatusView({
      enabled: true,
      needModel: true,
      translatedCount: 0,
    });
    expect(need.text).toBe('需要下载浏览器翻译模型');
    expect(need.tone).toBe('warn');
  });
});

describe('grant-all button and download hints', () => {
  it('hides grant-all when all hosts or the current site are already granted', () => {
    expect(
      shouldShowGrantAllSitesButton({
        hasAllHttpHosts: true,
        currentOriginGranted: false,
      }),
    ).toBe(false);
    expect(
      shouldShowGrantAllSitesButton({
        hasAllHttpHosts: false,
        currentOriginGranted: true,
      }),
    ).toBe(false);
    expect(
      shouldShowGrantAllSitesButton({
        hasAllHttpHosts: false,
        currentOriginGranted: false,
      }),
    ).toBe(true);
  });

  it('never mentions the download button unless it is visible', () => {
    expect(enablePageBilingualMessage(false)).not.toMatch(/请点|下载按钮/);
    expect(enablePageBilingualMessage(true)).toMatch(/下方按钮/);
    expect(
      sanitizePageHint(
        '已启用：当前网站将在原文下方显示译文（若提示需下载模型，请点下方下载）',
        false,
      ),
    ).toBe('已启用：当前网站将在原文下方显示译文');
    expect(
      sanitizePageHint('已启用：请点击下方按钮下载翻译模型。', true),
    ).toMatch(/下方按钮/);
  });
});
