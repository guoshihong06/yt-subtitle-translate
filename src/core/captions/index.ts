export { parseJson3, parseTimedtextXml, parseCaptionPayload } from './parse';
export {
  trackKey,
  isAutoTranslatedTrack,
  isSimplifiedChinese,
  selectPreferredTrack,
  normalizeTrackFromPlayer,
} from './tracks';
export {
  dedupeRollingCaptions,
  mergeIntoSentences,
  preprocessCaptions,
} from './clean';
export type { CleanOptions } from './clean';
