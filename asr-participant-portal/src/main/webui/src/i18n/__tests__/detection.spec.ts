import { afterEach, describe, expect, it, vi } from 'vitest'

import { DEFAULT_LOCALE, detectLocale, resolveLocale } from '@/i18n/index'

describe('locale detection', () => {
  const originalLanguages = navigator.languages
  const originalLanguage = navigator.language

  afterEach(() => {
    vi.stubGlobal('navigator', {
      languages: originalLanguages,
      language: originalLanguage,
    })
  })

  it('matches an exact supported tag (nl-NL)', () => {
    vi.stubGlobal('navigator', { languages: ['nl-NL', 'en-US'] })
    expect(detectLocale()).toBe('nl-NL')
  })

  it('matches by base language fuzzy (nl-BE -> nl-NL)', () => {
    vi.stubGlobal('navigator', { languages: ['nl-BE', 'en-US'] })
    expect(detectLocale()).toBe('nl-NL')
  })

  it('matches by base language fuzzy (en-US -> en-GB)', () => {
    vi.stubGlobal('navigator', { languages: ['en-US', 'nl-NL'] })
    expect(detectLocale()).toBe('en-GB')
  })

  it('matches by base language fuzzy (de-AT -> de-DE)', () => {
    vi.stubGlobal('navigator', { languages: ['de-AT', 'en-GB'] })
    expect(detectLocale()).toBe('de-DE')
  })

  it('skips unsupported languages and finds the next match', () => {
    vi.stubGlobal('navigator', { languages: ['fr-FR', 'nl-NL'] })
    expect(detectLocale()).toBe('nl-NL')
  })

  it('falls back to DEFAULT_LOCALE if no match is found', () => {
    vi.stubGlobal('navigator', { languages: ['fr-FR', 'es-ES'] })
    expect(detectLocale()).toBe(DEFAULT_LOCALE)
  })

  it('handles empty navigator.languages by falling back to navigator.language', () => {
    vi.stubGlobal('navigator', {
      languages: undefined,
      language: 'nl-BE',
    })
    expect(detectLocale()).toBe('nl-NL')
  })
})

/**
 * The one resolver every entry point uses. Three arms, in order: what the user
 * chose before (carried on the token), what their browser asks for, and
 * English. The first arm matters most: a signed-in user's stored choice is
 * resolved here, never applied ad hoc after the app has picked a browser
 * locale.
 */
describe('locale resolution', () => {
  const originalLanguages = navigator.languages
  const originalLanguage = navigator.language

  afterEach(() => {
    vi.stubGlobal('navigator', {
      languages: originalLanguages,
      language: originalLanguage,
    })
  })

  it('prefers the locale carried on the token over the browser preference', () => {
    vi.stubGlobal('navigator', { languages: ['nl-NL'] })
    expect(resolveLocale('de-DE')).toBe('de-DE')
  })

  it('falls through to the browser preference when the token carries no locale', () => {
    vi.stubGlobal('navigator', { languages: ['nl-BE', 'en-US'] })
    expect(resolveLocale(null)).toBe('nl-NL')
    expect(resolveLocale(undefined)).toBe('nl-NL')
  })

  it('falls through when the token carries a locale nothing supports', () => {
    // A stale or hand-edited Keycloak attribute must not strand the user on a
    // locale with no catalog behind it.
    vi.stubGlobal('navigator', { languages: ['de-AT'] })
    expect(resolveLocale('fr-FR')).toBe('de-DE')
  })

  it('matches a token locale by base language too (nl -> nl-NL)', () => {
    vi.stubGlobal('navigator', { languages: ['en-GB'] })
    expect(resolveLocale('nl')).toBe('nl-NL')
  })

  it('ends at English when neither the token nor the browser matches', () => {
    vi.stubGlobal('navigator', { languages: ['fr-FR', 'es-ES'] })
    expect(resolveLocale('fr-FR')).toBe(DEFAULT_LOCALE)
  })
})
