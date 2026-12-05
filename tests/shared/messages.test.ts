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
  PHASE_LABEL,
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

  it('creates a PONG with phase and version', () => {
    const pong = createPong();
    expect(isRuntimeMessage(pong)).toBe(true);
    expect(pong).toEqual({
      type: 'PONG',
      phase: PHASE_LABEL,
      version: EXTENSION_VERSION,
    });
  });
});
