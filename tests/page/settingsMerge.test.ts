import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, mergeSettings } from '@/core/storage/settings';

describe('mergeSettings page bilingual', () => {
  it('defaults page bilingual off', () => {
    const s = mergeSettings(null);
    expect(s.pageBilingualEnabled).toBe(false);
    expect(DEFAULT_SETTINGS.pageBilingualEnabled).toBe(false);
  });

  it('preserves pageBilingualEnabled when patching other fields', () => {
    const s = mergeSettings({
      ...DEFAULT_SETTINGS,
      pageBilingualEnabled: true,
      fontSize: 22,
    });
    expect(s.pageBilingualEnabled).toBe(true);
    expect(s.fontSize).toBe(22);
  });

  it('can turn page bilingual off explicitly', () => {
    const s = mergeSettings({
      ...DEFAULT_SETTINGS,
      pageBilingualEnabled: false,
    });
    expect(s.pageBilingualEnabled).toBe(false);
  });

  it('coerces truthy values', () => {
    const s = mergeSettings({
      pageBilingualEnabled: 1 as unknown as boolean,
    });
    expect(s.pageBilingualEnabled).toBe(true);
  });
});
