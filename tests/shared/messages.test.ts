import { describe, expect, it } from 'vitest';
import {
  createInjectMessage,
  createPong,
  isInjectBridgeEnvelope,
  isRuntimeMessage,
} from '@/shared/messages';
import {
  EXTENSION_VERSION,
  MESSAGE_SOURCE,
} from '@/shared/constants';

describe('message guards', () => {
  it('accepts a valid inject bridge envelope', () => {
    const msg = createInjectMessage('INJECT_READY', { ok: true });
    expect(msg.source).toBe(MESSAGE_SOURCE);
    expect(isInjectBridgeEnvelope(msg)).toBe(true);
  });

  it('rejects forged or incomplete postMessage payloads', () => {
    expect(isInjectBridgeEnvelope(null)).toBe(false);
    expect(isInjectBridgeEnvelope({ type: 'INJECT_READY' })).toBe(false);
    expect(
      isInjectBridgeEnvelope({ source: 'other', type: 'INJECT_READY' }),
    ).toBe(false);
  });

  it('creates a PONG with version and no phase badge', () => {
    const pong = createPong();
    expect(isRuntimeMessage(pong)).toBe(true);
    expect(pong).toEqual({
      type: 'PONG',
      version: EXTENSION_VERSION,
    });
    expect('phase' in pong).toBe(false);
  });
});
