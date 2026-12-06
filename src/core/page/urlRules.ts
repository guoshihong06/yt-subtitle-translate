/**
 * Decide whether page bilingual should stay off for a given page URL.
 * YouTube watch / Shorts / live / Studio use the dedicated caption mode instead.
 */
export function shouldDisablePageBilingualOnUrl(
  href: string | undefined | null,
): boolean {
  if (!href) return false;
  let u: URL;
  try {
    u = new URL(href);
  } catch {
    return false;
  }

  const host = u.hostname.toLowerCase();
  if (host === 'youtu.be') return true;
  if (host === 'studio.youtube.com') return true;
  if (!(host === 'youtube.com' || host.endsWith('.youtube.com'))) {
    return false;
  }

  // All youtube.com surfaces: avoid fighting captions / player chrome.
  // Homepage / search also skipped — caption extension owns YouTube.
  return true;
}

export function isHttpPageUrl(href: string | undefined | null): boolean {
  if (!href) return false;
  try {
    const u = new URL(href);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

/** Origin match pattern for chrome.permissions, e.g. https://example.com/* */
export function originPermissionPattern(
  href: string | undefined | null,
): string | null {
  if (!href) return null;
  try {
    const u = new URL(href);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (u.protocol === 'http:' && u.hostname !== 'localhost' && u.hostname !== '127.0.0.1') {
      // Prefer https sites; still allow localhost http for local docs.
      return `${u.protocol}//${u.host}/*`;
    }
    return `${u.protocol}//${u.host}/*`;
  } catch {
    return null;
  }
}

/**
 * Whether the background should attempt tabs.sendMessage for page bilingual.
 * Unknown / missing URLs are included: skipping them dropped background tabs
 * when chrome.tabs.query omitted tab.url (no "tabs" permission).
 * YouTube is excluded — caption mode owns those pages.
 */
export function shouldNotifyPageTab(url?: string | null): boolean {
  if (!url) return true;
  if (shouldDisablePageBilingualOnUrl(url)) return false;
  if (isHttpPageUrl(url)) return true;
  return false;
}

export type PageBilingualApplyAction = 'start' | 'stop' | 'rescan' | 'noop';

/** Map current running state + desired setting to a controller action. */
export function pageBilingualApplyAction(
  currentlyRunning: boolean,
  wantEnabled: boolean,
): PageBilingualApplyAction {
  if (wantEnabled && !currentlyRunning) return 'start';
  if (!wantEnabled && currentlyRunning) return 'stop';
  if (wantEnabled && currentlyRunning) return 'rescan';
  return 'noop';
}
