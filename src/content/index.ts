/**
 * Content script (ISOLATED world).
 * Later: caption pipeline, Shadow DOM overlay, playback sync, translate scheduling.
 * Phase 0: listen for inject bridge stubs and log init — no overlay, no fake subtitles.
 */
import { EXTENSION_NAME, PHASE_LABEL } from '@/shared/constants';
import {
  createInjectMessage,
  isInjectBridgeEnvelope,
} from '@/shared/messages';

console.info(`[${EXTENSION_NAME}] content script — ${PHASE_LABEL}`);

window.postMessage(
  createInjectMessage('CONTENT_READY', { phase: PHASE_LABEL }),
  window.location.origin,
);

window.addEventListener('message', (event: MessageEvent) => {
  if (event.source !== window) return;
  if (event.origin !== window.location.origin) return;
  if (!isInjectBridgeEnvelope(event.data)) return;

  if (event.data.type === 'INJECT_READY') {
    console.info(
      `[${EXTENSION_NAME}] inject bridge ready`,
      event.data.payload,
    );
  }
});

// Soft ping to service worker (dev smoke); ignore failures offline.
void chrome.runtime
  .sendMessage({ type: 'PING' })
  .then((res) => {
    console.info(`[${EXTENSION_NAME}] background pong:`, res);
  })
  .catch(() => {
    /* service worker may be inactive briefly */
  });
