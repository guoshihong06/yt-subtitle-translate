import { MESSAGE_SOURCE, PHASE_LABEL } from './constants';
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
): InjectBridgeEnvelope<T> {
  return {
    source: MESSAGE_SOURCE,
    type,
    payload,
  };
}

export function isRuntimeMessage(value: unknown): value is RuntimeMessage {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return typeof v.type === 'string';
}

export function createPong(): PongMessage {
  return { type: 'PONG', phase: PHASE_LABEL };
}
