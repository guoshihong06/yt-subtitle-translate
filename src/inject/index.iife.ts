/**
 * MAIN-world inject script.
 * Later: intercept player caption fetch/XHR and call player APIs.
 * Phase 0: announce readiness via postMessage only.
 */
import { createInjectMessage } from '@/shared/messages';

(() => {
  const ready = createInjectMessage('INJECT_READY', {
    href: location.href,
    phase: '阶段 0 骨架',
  });
  window.postMessage(ready, window.location.origin);
  // Intentionally no player hooks or fake captions in Phase 0.
})();
