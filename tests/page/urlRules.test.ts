import { describe, expect, it } from 'vitest';
import {
  isHttpPageUrl,
  originPermissionPattern,
  pageBilingualApplyAction,
  shouldDisablePageBilingualOnUrl,
  shouldNotifyPageTab,
} from '@/core/page';

describe('shouldDisablePageBilingualOnUrl', () => {
  it('disables on YouTube watch / shorts / studio / youtu.be', () => {
    expect(
      shouldDisablePageBilingualOnUrl(
        'https://www.youtube.com/watch?v=abc123',
      ),
    ).toBe(true);
    expect(
      shouldDisablePageBilingualOnUrl('https://m.youtube.com/shorts/xyz'),
    ).toBe(true);
    expect(
      shouldDisablePageBilingualOnUrl('https://studio.youtube.com/'),
    ).toBe(true);
    expect(shouldDisablePageBilingualOnUrl('https://youtu.be/abc123')).toBe(
      true,
    );
    expect(
      shouldDisablePageBilingualOnUrl('https://www.youtube.com/'),
    ).toBe(true);
  });

  it('allows ordinary websites', () => {
    expect(
      shouldDisablePageBilingualOnUrl('https://developer.mozilla.org/en-US/docs'),
    ).toBe(false);
    expect(shouldDisablePageBilingualOnUrl('https://example.com/blog/1')).toBe(
      false,
    );
  });

  it('handles bad input', () => {
    expect(shouldDisablePageBilingualOnUrl(null)).toBe(false);
    expect(shouldDisablePageBilingualOnUrl('not-a-url')).toBe(false);
  });
});

describe('originPermissionPattern / isHttpPageUrl', () => {
  it('builds origin patterns', () => {
    expect(originPermissionPattern('https://example.com/path?q=1')).toBe(
      'https://example.com/*',
    );
    expect(originPermissionPattern('http://localhost:3000/')).toBe(
      'http://localhost:3000/*',
    );
    expect(originPermissionPattern('chrome://extensions')).toBeNull();
  });

  it('detects http(s) pages', () => {
    expect(isHttpPageUrl('https://a.com')).toBe(true);
    expect(isHttpPageUrl('file:///tmp/x')).toBe(false);
  });
});

describe('shouldNotifyPageTab', () => {
  it('notifies ordinary sites and missing urls (background tabs)', () => {
    expect(shouldNotifyPageTab('https://en.wikipedia.org/wiki/Tea')).toBe(true);
    expect(
      shouldNotifyPageTab(
        'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Introduction',
      ),
    ).toBe(true);
    expect(shouldNotifyPageTab(null)).toBe(true);
    expect(shouldNotifyPageTab(undefined)).toBe(true);
    expect(shouldNotifyPageTab('')).toBe(true);
  });

  it('does not notify YouTube or non-http pages when url is known', () => {
    expect(
      shouldNotifyPageTab('https://www.youtube.com/watch?v=jNQXAC9IVRw'),
    ).toBe(false);
    expect(shouldNotifyPageTab('https://youtu.be/jNQXAC9IVRw')).toBe(false);
    expect(shouldNotifyPageTab('chrome://extensions')).toBe(false);
    expect(shouldNotifyPageTab('file:///tmp/x')).toBe(false);
  });
});

describe('pageBilingualApplyAction', () => {
  it('stops and would clear inserts when the global setting turns off', () => {
    expect(pageBilingualApplyAction(true, false)).toBe('stop');
  });

  it('starts when turning on, rescans when already on, noops when already off', () => {
    expect(pageBilingualApplyAction(false, true)).toBe('start');
    expect(pageBilingualApplyAction(true, true)).toBe('rescan');
    expect(pageBilingualApplyAction(false, false)).toBe('noop');
  });
});
