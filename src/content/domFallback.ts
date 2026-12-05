/**
 * Degraded fallback: observe currently visible caption DOM only.
 * Cannot pre-translate; clearly marked as degraded by caller.
 */
export function observeDomCaptions(
  onText: (text: string) => void,
): MutationObserver {
  const target =
    document.querySelector('.ytp-caption-window-container') ??
    document.body;
  let last = '';
  const read = () => {
    const nodes = document.querySelectorAll(
      '.caption-window .ytp-caption-segment, .captions-text .ytp-caption-segment',
    );
    const text = [...nodes]
      .map((n) => n.textContent?.trim() ?? '')
      .filter(Boolean)
      .join(' ')
      .trim();
    if (text && text !== last) {
      last = text;
      onText(text);
    }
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
