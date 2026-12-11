import { describe, expect, it } from 'vitest'

import { i18n } from '@/i18n'

/**
 * The holder notice and the holder modal say the same "confirmation no longer needed" sentence. The notice joins
 * its parts with ". " and adds the closing full stop itself, so `alreadyAnswered` carries the sentence without it;
 * the modal shows `noLongerNeeded` as is, with it. A translator editing one key alone would make the two disagree.
 */
describe('holder confirmation copy', () => {
  it.each(['en-GB', 'nl-NL', 'de-DE'] as const)(
    'says the same sentence in the notice and the modal in %s',
    (locale) => {
      const t = (key: string) => i18n.global.t(key, {}, { locale })
      expect(t('applicant.holderConfirmation.noLongerNeeded')).toBe(
        `${t('applicant.holderConfirmation.alreadyAnswered')}.`,
      )
    },
  )
})
