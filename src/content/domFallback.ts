/**
 * Degraded fallback: observe currently visible caption DOM only.
 * Cannot pre-translate; clearly marked as degraded by caller.
 *
 * Empty string means the native caption cleared — callers must drop the
 * overlay so the previous line does not linger.
 */
export function observeDomCaptions(
  onText: (text: string) => void,
): MutationObserver {
  const target =
    document.querySelector('.ytp-caption-window-container') ??
    document.body;
  let last: string | null = null;
  const read = () => {
    const text = readDomCaptionText(document);
    if (text === last) return;
    last = text;
    onText(text);
  };
  const obs = new MutationObserver(read);
  obs.observe(target, {
    childList: true,
    subtree: true,
    characterData: true,
  });
  read();
  return obs;
}

/** Pure join of caption segment strings (empty → ''). */
export function joinCaptionSegments(
  parts: Array<string | null | undefined>,
): string {
  return parts
    .map((p) => (p ?? '').trim())
    .filter(Boolean)
    .join(' ')
    .trim();
}

/** Join visible caption segments; '' when YouTube has no active caption line. */
export function readDomCaptionText(doc: Document = document): string {
  const nodes = doc.querySelectorAll(
    '.caption-window .ytp-caption-segment, .captions-text .ytp-caption-segment',
  );
  return joinCaptionSegments([...nodes].map((n) => n.textContent));
}
