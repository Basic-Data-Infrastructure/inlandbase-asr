import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'

import { followLocaleInDocument, i18n } from '@/i18n'

/**
 * index.html is static and keeps `lang="en"` and an English title only as the pre-JS fallback. Once the app runs,
 * the document's language and title follow whichever locale is active, however it was set (the selector or the
 * signed-in user's stored choice), so the hook watches the global locale rather than any selector.
 */
describe('followLocaleInDocument', () => {
  let stop: () => void

  beforeEach(() => {
    i18n.global.locale.value = 'en-GB'
    stop = followLocaleInDocument('documentTitle.participant')
  })

  afterEach(() => {
    stop()
    i18n.global.locale.value = 'en-GB'
  })

  it('applies the active locale immediately', () => {
    expect(document.documentElement.lang).toBe('en-GB')
    expect(document.title).toBe('ASR Portal')
  })

  it.each([
    ['nl-NL', 'ASR-portaal'],
    ['de-DE', 'ASR-Portal'],
  ])('follows a switch to %s', async (locale, title) => {
    i18n.global.locale.value = locale as 'nl-NL'
    await nextTick()

    expect(document.documentElement.lang).toBe(locale)
    expect(document.title).toBe(title)
  })

  it('stops following once stopped', async () => {
    const titleBefore = document.title
    stop()

    i18n.global.locale.value = 'nl-NL'
    await nextTick()

    expect(document.documentElement.lang).toBe('en-GB')
    expect(document.title).toBe(titleBefore)
  })
})
