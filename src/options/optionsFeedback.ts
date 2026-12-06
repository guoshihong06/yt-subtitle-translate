import { apiHostOriginPattern } from '@/core/translate';
import { sanitizeOverlayError } from '@/shared/userFacing';

export { sanitizeOverlayError };

export type OptionsStatusKind = 'info' | 'success' | 'error';

export interface OptionsStatus {
  kind: OptionsStatusKind;
  text: string;
}

/** Build chrome.permissions.request args without any async pre-check. */
export function buildApiOriginPermission(
  apiBaseUrl: string,
):
  | { ok: true; origins: [string] }
  | { ok: false; error: string } {
  const origin = apiHostOriginPattern(apiBaseUrl);
  if (!origin) {
    return {
      ok: false,
      error: 'API Base URL 无效，请填写 https://你的域名/v1',
    };
  }
  return { ok: true, origins: [origin] };
}

export function optionsStatusRole(
  kind: OptionsStatusKind,
): 'alert' | 'status' {
  return kind === 'error' ? 'alert' : 'status';
}

export function optionsStatusClassName(kind: OptionsStatusKind): string {
  return `ytst-status ytst-status--${kind}`;
}

