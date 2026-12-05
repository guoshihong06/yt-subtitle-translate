import {
  EXTENSION_VERSION,
  MESSAGE_SOURCE,
  PHASE_LABEL,
} from './constants';
import type {
  InjectBridgeEnvelope,
  InjectBridgeType,
  PongMessage,
  RuntimeMessage,
} from './types';
import { isInjectBridgeEnvelope } from './types';

export { isInjectBridgeEnvelope };

export function createInjectMessage<T>(
  type: InjectBridgeType,
  payload?: T,
  requestId?: string,
): InjectBridgeEnvelope<T> {
  return {
    source: MESSAGE_SOURCE,
    type,
    payload,
    requestId,
  };
}

export function isRuntimeMessage(value: unknown): value is RuntimeMessage {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return typeof v.type === 'string';
}

export function createPong(): PongMessage {
  return {
    type: 'PONG',
    phase: PHASE_LABEL,
    version: EXTENSION_VERSION,
  };
}

export function postToPage<T>(
  type: InjectBridgeType,
  payload?: T,
  requestId?: string,
): void {
  window.postMessage(
    createInjectMessage(type, payload, requestId),
    window.location.origin,
  );
}
