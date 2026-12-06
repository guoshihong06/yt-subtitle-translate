import { describe, expect, it } from 'vitest';
import {
  isHttpPageUrl,
  originPermissionPattern,
  shouldDisablePageBilingualOnUrl,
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
