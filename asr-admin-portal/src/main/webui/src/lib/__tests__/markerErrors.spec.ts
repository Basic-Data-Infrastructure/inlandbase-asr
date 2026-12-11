import { beforeEach, describe, expect, it } from 'vitest'

import { i18n } from '@/i18n'
import { ApiError, ConflictError } from '@/data'
import { isMarkerAlreadyApplied, markerErrorMessage } from '@basic-data-infrastructure/admin-portal/lib/markerErrors.ts'

/**
 * Pins the three-rung fallback against the real i18n catalog, like
 * `evidenceVocabulary.spec.ts` — a missing key fails here, not only in the
 * localeKeyParity gate, and this is what actually exercises the fallback order.
 */
describe('markerErrorMessage', () => {
  beforeEach(() => {
    i18n.global.locale.value = 'en-GB'
  })

  const { t, te } = i18n.global

  it('resolves the verb-specific message when both rungs exist', () => {
    const error = new ConflictError('backend message', [], 'marker-already-applied')

    expect(markerErrorMessage(t, te, error, 'flag')).toBe('This request is already flagged.')
  })

  /// Archive is not a marker verb, so it has no per-verb keys. A codeless 409
  /// is what a refused soft reject looks like, and it must land on the generic
  /// rung rather than on a phrasing that says "not yet terminal".
  it('gives archive the generic message, its marker-verb keys being gone', () => {
    expect(te('errors.marker-already-applied.archive')).toBe(false)
    expect(te('errors.marker-not-applicable.archive')).toBe(false)

    const error = new ConflictError('Illegal transition: Approved -> Archived', [])

    expect(markerErrorMessage(t, te, error, 'archive')).toBe(t('details.actionFailed'))
  })

  it('falls back to the code-level default when no verb-specific key exists', () => {
    // 'unflag' has no per-verb key under marker-not-applicable.
    const error = new ConflictError('backend message', [], 'marker-not-applicable')

    expect(markerErrorMessage(t, te, error, 'unflag')).toBe('This action cannot be applied right now.')
  })

  it('falls back to details.actionFailed when the error carries no problem code', () => {
    const error = new ApiError(500, 'boom')

    expect(markerErrorMessage(t, te, error, 'archive')).toBe(t('details.actionFailed'))
  })

  it('falls back to details.actionFailed for a plain, non-ApiError failure', () => {
    expect(markerErrorMessage(t, te, new Error('network down'), 'flag')).toBe(t('details.actionFailed'))
  })
})

describe('isMarkerAlreadyApplied', () => {
  it('is true for a ConflictError carrying the already-applied code', () => {
    expect(isMarkerAlreadyApplied(new ConflictError('msg', [], 'marker-already-applied'))).toBe(true)
  })

  it('is false for a ConflictError carrying the not-applicable code', () => {
    expect(isMarkerAlreadyApplied(new ConflictError('msg', [], 'marker-not-applicable'))).toBe(false)
  })

  it('is false for a non-ApiError failure', () => {
    expect(isMarkerAlreadyApplied(new Error('boom'))).toBe(false)
  })
})
