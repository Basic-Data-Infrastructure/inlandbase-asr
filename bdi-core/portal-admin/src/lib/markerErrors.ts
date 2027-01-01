import { ApiError } from '@/data'

import type { Translate } from '@/lib/evidenceVocabulary'

/**
 * A localized-error contract for the marker verbs (COMP-479): each of
 * flag/unflag/delete/remind refuses with a typed 409 whose
 * problem `code` is either `marker-already-applied` or `marker-not-applicable`
 * (see asr-service's `MarkerAlreadyAppliedException` /
 * `MarkerNotApplicableException`, mapped by `GlobalExceptionMapper`). The two
 * admin screens (RequestsListView's row menu, RequestDetailsView's action bar)
 * resolve one message from this shared helper instead of each inventing its
 * own fallback, mirroring the `status.*` / `evidence.status.*` unknown-value
 * idiom in {@link evidenceVocabulary.ts}.
 *
 * `remind` (COMP-415) belongs here for the same reason as the other five: it
 * stamps a marker orthogonal to `status` and refuses the same typed way, so a
 * reminder to a no-longer-live request is a `marker-not-applicable`.
 */
/**
 * `archive` is listed but is no longer a marker verb: since COMP-572 it is a
 * real status transition, so it refuses with a plain 409 carrying no problem
 * `code` and resolves to the generic `details.actionFailed` rung. It stays in
 * this union because the two admin screens route every action's failure through
 * {@link markerErrorMessage}, and the graceful-fallback ladder is exactly what a
 * codeless refusal needs. `unarchive` is gone entirely — there is no such verb.
 */
export type MarkerVerb = 'flag' | 'unflag' | 'archive' | 'delete' | 'remind'

/**
 * Resolves the message for a marker-verb failure, three rungs deep, each
 * `te()`-guarded so an unmapped locale key never throws or renders a raw i18n
 * path:
 *
 * 1. `errors.${code}.${verb}` — a verb-specific phrasing for this problem code
 * 2. `errors.${code}.default` — a code-level phrasing shared by every verb
 *    without its own override (JSON cannot make `errors.${code}` itself both a
 *    string and a namespace of per-verb children, so the code-level rung lives
 *    at its own child key rather than the namespace key)
 * 3. `details.actionFailed` — the generic fallback, used whenever the error
 *    carries no problem `code` at all (a plain `Error`, or an `ApiError` whose
 *    `type` was `about:blank` or missing)
 */
export function markerErrorMessage(
  t: Translate,
  te: (key: string) => boolean,
  error: unknown,
  verb: MarkerVerb,
): string {
  const code = error instanceof ApiError ? error.code : undefined
  if (code) {
    const verbKey = `errors.${code}.${verb}`
    if (te(verbKey)) return t(verbKey)
    const defaultKey = `errors.${code}.default`
    if (te(defaultKey)) return t(defaultKey)
  }
  return t('details.actionFailed')
}

/**
 * Whether a marker-verb failure was "already applied" — nothing changed on the
 * server, but a concurrent admin may have already applied it, so the row and
 * queue are worth refreshing. A "not applicable" refusal changed nothing to
 * refresh for.
 */
export function isMarkerAlreadyApplied(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'marker-already-applied'
}
