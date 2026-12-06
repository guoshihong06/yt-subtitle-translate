import { describe, expect, it } from 'vitest';
import {
  buildApiOriginPermission,
  optionsStatusClassName,
  optionsStatusRole,
  sanitizeOverlayError,
} from '@/options/optionsFeedback';

describe('optionsFeedback', () => {
  it('builds permission origins without needing contains()', () => {
    expect(buildApiOriginPermission('https://api.example.com/v1')).toEqual({
      ok: true,
      origins: ['https://api.example.com/*'],
    });
    expect(buildApiOriginPermission('not-a-url').ok).toBe(false);
  });

  it('maps status kind to role and class', () => {
    expect(optionsStatusRole('error')).toBe('alert');
    expect(optionsStatusRole('success')).toBe('status');
    expect(optionsStatusClassName('error')).toBe('ytst-status ytst-status--error');
    expect(optionsStatusClassName('success')).toBe(
      'ytst-status ytst-status--success',
    );
  });

  it('redacts keys and truncates overlay errors', () => {
    expect(sanitizeOverlayError('fail sk-abcdefghijklmnopqrstuvwxyz auth')).toBe(
      'fail [key] auth',
    );
    expect(sanitizeOverlayError('Bearer secret-token-value here')).toBe(
      'Bearer [key] here',
    );
    const long = 'x'.repeat(200);
    expect(sanitizeOverlayError(long, 40).endsWith('…')).toBe(true);
    expect(sanitizeOverlayError(long, 40).length).toBe(40);
  });
});
