import { EXTENSION_NAME, PHASE_LABEL } from '@/shared/constants';
import { createPong, isRuntimeMessage } from '@/shared/messages';

console.info(`[${EXTENSION_NAME}] service worker loaded — ${PHASE_LABEL}`);

chrome.runtime.onInstalled.addListener((details) => {
  console.info(`[${EXTENSION_NAME}] onInstalled:`, details.reason);
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!isRuntimeMessage(message)) {
    return false;
  }

  if (message.type === 'PING') {
    sendResponse(createPong());
    return false;
  }

  // Phase 3+: TRANSLATE_BATCH, GET_SETTINGS, etc.
  return false;
});
