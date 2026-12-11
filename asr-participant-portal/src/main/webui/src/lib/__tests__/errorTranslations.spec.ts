import { beforeEach, describe, expect, it } from 'vitest'

import { ApiError, ConflictError } from '@/data'
import { i18n } from '@/i18n'
import { errorMessage } from '@/lib/errorTranslations'

const message = (error: unknown, fallbackKey?: string) =>
  errorMessage(i18n.global.t, i18n.global.te, error, fallbackKey)

describe('errorMessage in nl-NL', () => {
  beforeEach(() => {
    i18n.global.locale.value = 'nl-NL'
  })

  it('words a known code from the catalog, filling in the blockers', () => {
    const error = new ConflictError('English detail', [{ checkId: 'x', message: 'Fallback blocker' }], 'approval-blocked')
    const text = message(error)
    expect(text).toContain('U kunt deze aanvraag niet goedkeuren')
    expect(text).not.toContain('English detail')
  })

  it('answers an unknown code with the translated fallback, never the backend detail', () => {
    expect(message(new ApiError(409, 'English detail', 'brand-new-code'))).toBe(i18n.global.t('details.actionFailed'))
  })

  it('answers a problem with no code with the translated fallback', () => {
    expect(message(new ApiError(500, 'English detail'))).toBe(i18n.global.t('details.actionFailed'))
  })

  it('uses the caller-supplied fallback key for an unknown code', () => {
    expect(message(new ApiError(409, 'English detail', 'brand-new-code'), 'public.register.errorFallback')).toBe(
      i18n.global.t('public.register.errorFallback'),
    )
  })

  it('answers a non-API error with the translated fallback', () => {
    expect(message(new Error('boom'))).toBe(i18n.global.t('details.actionFailed'))
  })
})
