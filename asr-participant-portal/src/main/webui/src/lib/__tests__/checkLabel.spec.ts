import { beforeEach, describe, expect, it } from 'vitest'

import { i18n } from '@/i18n'
import { checkLabel } from '@/lib/checkLabel'

const label = (check: Parameters<typeof checkLabel>[2]) => checkLabel(i18n.global.t, i18n.global.te, check)

describe('checkLabel', () => {
  beforeEach(() => {
    i18n.global.locale.value = 'nl-NL'
  })

  it('uses the catalog text of a known messageKey', () => {
    expect(
      label({
        checkId: 'register.entry-present',
        messageKey: 'onboarding.evaluation.register.entry-present',
        defaultMessage: 'English',
      }),
    ).toBe('Bedrijf staat ingeschreven in het handelsregister')
  })

  it('falls back to onboarding.evaluation.<checkId> when the messageKey is unknown', () => {
    expect(
      label({ checkId: 'terms.signature-accepted', messageKey: 'checks.terms.signature-accepted', defaultMessage: 'English' }),
    ).toBe('Ondertekening van de algemene voorwaarden is geaccepteerd')
  })

  it('falls back to the trimmed defaultMessage when the catalog has neither', () => {
    expect(label({ checkId: 'future.unmapped-check', messageKey: 'nope.nope', defaultMessage: '  Future check  ' })).toBe(
      'Future check',
    )
  })

  it('falls back to the checkId when defaultMessage is blank', () => {
    expect(label({ checkId: 'future.unmapped-check', defaultMessage: '   ' })).toBe('future.unmapped-check')
    expect(label({ checkId: 'future.unmapped-check' })).toBe('future.unmapped-check')
  })
})
