/** Strip accidental key material and truncate for on-video / UI notices. */
export function sanitizeOverlayError(message: string, maxLen = 120): string {
  const cleaned = message
    .replace(/\bsk-[A-Za-z0-9_-]{8,}\b/g,
      '[key]')
    .replace(/\bBearer\s+\S+/gi, 'Bearer [key]')
    .trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, Math.max(0, maxLen - 1))}…`;
}
