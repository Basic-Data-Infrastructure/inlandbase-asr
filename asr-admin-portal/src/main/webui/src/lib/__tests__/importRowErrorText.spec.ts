import { beforeEach, describe, expect, it } from 'vitest'

import { i18n } from '@/i18n'
import { rowErrorText, UNWORDED_ERROR } from '@/lib/importRowErrorText'

const text = (key: string | undefined, message = 'English backend message') =>
  rowErrorText({ key, message }, i18n.global.t, i18n.global.te)

describe('rowErrorText in nl-NL', () => {
  beforeEach(() => {
    i18n.global.locale.value = 'nl-NL'
  })

  it('words a key the catalog does not know as the translated generic sentence, never the backend message', () => {
    expect(text('onboarding.validation.brandNew')).toBe(i18n.global.t(UNWORDED_ERROR))
    expect(text('onboarding.validation.brandNew')).not.toContain('English backend message')
  })

  it('words a row error with no key the same way', () => {
    expect(text(undefined)).toBe(i18n.global.t(UNWORDED_ERROR))
  })
})
