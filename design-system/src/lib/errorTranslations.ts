import { ApiError, NamedProblemError } from '../data'
import { checkLabel } from './checkLabel'
import type { Translate } from './evidenceVocabulary'

/**
 * Resolves the message for any API failure (RFC 9457), leveraging the problem
 * `code` (derived from the URN) for generic i18n lookup (TDR-CORE-0045):
 *
 * 1. `errors.${code}.default` — a generic phrasing for this problem code
 * 2. `fallbackKey` (default `details.actionFailed`) — the generic fallback in
 *    the active locale
 *
 * The backend's English `detail` is never shown: a code the catalog does not
 * word reads as the translated fallback, not as a sentence in the wrong
 * language. A catalog coverage test keeps every emitted code worded.
 *
 * When the error is a {@link NamedProblemError}, the `{blockers}` parameter
 * is populated by translating each individual failing check.
 */
export function errorMessage(
  t: Translate,
  te: (key: string) => boolean,
  error: unknown,
  fallbackKey: string = 'details.actionFailed',
): string {
  if (error instanceof ApiError) {
    if (error.code) {
      const genericKey = `errors.${error.code}.default`
      if (te(genericKey)) {
        const params: Record<string, unknown> = {}
        if (error instanceof NamedProblemError && error.blockers.length > 0) {
          params.blockers = error.blockers
            .map((b) => checkLabel(t, te, { ...b, defaultMessage: b.message }))
            .join(', ')
        }
        return t(genericKey, params)
      }
    }
  }
  return t(fallbackKey)
}
