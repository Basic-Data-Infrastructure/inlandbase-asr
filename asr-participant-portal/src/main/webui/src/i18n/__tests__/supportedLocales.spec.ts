import { describe, expect, it } from 'vitest'

import { i18n, LOCALE_OPTIONS, SUPPORTED_LOCALES } from '@/i18n'
import supportedLocales from '@/i18n/supported-locales.json'

/**
 * The supported locales have one source, supported-locales.json, which
 * asr-service also bundles to validate a locale: the portals read it rather
 * than keep a second list, and every locale it names has a catalog and a
 * selector option, so a locale the backend accepts is one the portals show.
 */
describe('SUPPORTED_LOCALES', () => {
  it('is the shared supported-locales.json, in its order', () => {
    expect(SUPPORTED_LOCALES).toEqual(supportedLocales)
  })

  it('names exactly the locales that have a catalog', () => {
    expect([...SUPPORTED_LOCALES].sort()).toEqual(Object.keys(i18n.global.messages.value).sort())
  })

  it('names exactly the locales the selector offers', () => {
    expect([...SUPPORTED_LOCALES].sort()).toEqual(LOCALE_OPTIONS.map((option) => option.locale).sort())
  })
})
