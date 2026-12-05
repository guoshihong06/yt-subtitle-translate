import { createInjectMessage } from '@/shared/messages';
import type { InjectBridgeEnvelope, InjectBridgeType } from '@/shared/types';
import { isInjectBridgeEnvelope } from '@/shared/types';

type Handler = (payload: unknown, requestId?: string) => void;

export class InjectBridge {
  private handlers = new Map<InjectBridgeType, Set<Handler>>();
  private pending = new Map<
    string,
    { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: number }
  >();
  private seq = 0;

  start(): void {
    window.addEventListener('message', this.onMessage);
    this.send('CONTENT_READY', { at: Date.now() });
  }

  stop(): void {
    window.removeEventListener('message', this.onMessage);
    for (const [, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(new Error('bridge stopped'));
    }
    this.pending.clear();
  }

  on(type: InjectBridgeType, handler: Handler): () => void {
    let set = this.handlers.get(type);
    if (!set) {
      set = new Set();
      this.handlers.set(type, set);
    }
    set.add(handler);
    return () => set!.delete(handler);
  }

  send<T>(type: InjectBridgeType, payload?: T, requestId?: string): void {
    window.postMessage(
      createInjectMessage(type, payload, requestId),
      window.location.origin,
    );
  }

  command<T = unknown>(
    action: string,
    extra?: Record<string, unknown>,
    timeoutMs = 5000,
  ): Promise<T> {
    const requestId = `cmd_${Date.now()}_${this.seq++}`;
    return new Promise<T>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.pending.delete(requestId);
        reject(new Error('inject command timeout'));
      }, timeoutMs);
      this.pending.set(requestId, {
        resolve: (v) => resolve(v as T),
        reject,
        timer,
      });
      this.send('COMMAND', { action, ...extra }, requestId);
    });
  }

  private onMessage = (event: MessageEvent): void => {
    if (event.source !== window) return;
    if (event.origin !== window.location.origin) return;
    if (!isInjectBridgeEnvelope(event.data)) return;
    const env = event.data as InjectBridgeEnvelope;
    if (env.type === 'COMMAND_RESULT' && env.requestId) {
      const pending = this.pending.get(env.requestId);
      if (pending) {
        clearTimeout(pending.timer);
        this.pending.delete(env.requestId);
        pending.resolve(env.payload);
      }
    }
    const set = this.handlers.get(env.type);
    if (set) {
      for (const h of set) h(env.payload, env.requestId);
    }
  };
}
