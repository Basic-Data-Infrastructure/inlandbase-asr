import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import { i18n } from '@/i18n'
import { rowErrorText } from '@/lib/importRowErrorText'

/**
 * Every backend key a bulk-import row can come back with has a catalog sentence in every language. The key set is
 * derived from the backend's own `ValidationMessages.properties`, so a key added there without a sentence fails here
 * rather than reaching an admin as English.
 *
 * Vitest runs from the webui directory, four levels below the repository root.
 */
const PROPERTIES = resolve(process.cwd(), '../../../../asr-service/src/main/resources/ValidationMessages.properties')

const VALIDATION_PREFIX = 'onboarding.validation.'

/** Keys whose rendered message names a value the properties file does not show, because the service supplies it as a param. */
const SERVICE_KEYS: Record<string, string[]> = {
  'onboarding.request.activeParticipantExists': ['identifier'],
  'onboarding.request.duplicateInProgress': ['identifier'],
  'onboarding.validation.enterpriseNumber.checksum': ['enterpriseNumber'],
  'onboarding.validation.kvkNumber.patternValue': ['kvkNumber'],
  'onboarding.validation.registerNumber.patternValue': ['registerNumber'],
}

/** The sheet column a key's row error comes with, where its sentence names the column. */
const COLUMN_OF: Record<string, string> = {
  'onboarding.request.activeParticipantExists': 'KVK',
  'onboarding.request.duplicateInProgress': 'KVK',
}

function backendMessages(): Map<string, string> {
  const messages = new Map<string, string>()
  for (const line of readFileSync(PROPERTIES, 'utf8').split('\n')) {
    const match = /^([\w.]+)=(.*)$/.exec(line.trim())
    if (match && match[1].startsWith(VALIDATION_PREFIX)) messages.set(match[1], match[2])
  }
  return messages
}

const messages = backendMessages()
const placeholdersOf = (message: string) => [...message.matchAll(/\{(\w+)\}/g)].map((m) => m[1])

const cases = [
  ...[...messages].map(([key, message]) => [key, placeholdersOf(message)] as const),
  ['onboarding.request.activeParticipantExists', SERVICE_KEYS['onboarding.request.activeParticipantExists']] as const,
  ['onboarding.request.duplicateInProgress', SERVICE_KEYS['onboarding.request.duplicateInProgress']] as const,
]

describe('every backend row-error key has a catalog sentence', () => {
  it('derives a non-trivial key set from the backend properties', () => {
    expect(messages.size).toBeGreaterThan(20)
  })

  describe.each(['en-GB', 'nl-NL', 'de-DE'] as const)('%s', (locale) => {
    it.each(cases)('%s', (key, bound) => {
      i18n.global.locale.value = locale
      const params = Object.fromEntries([...bound, ...(SERVICE_KEYS[key] ?? [])].map((name) => [name, `<${name}>`]))

      const text = rowErrorText(
        { row: 2, key, column: COLUMN_OF[key], message: 'BACKEND-MESSAGE', params },
        i18n.global.t as never,
        i18n.global.te,
      )

      expect(text, `${locale} has no catalog sentence for ${key}`).not.toBe('BACKEND-MESSAGE')
      for (const value of Object.values(params)) expect(text).toContain(value)
    })
  })
})

/**
 * The participant-exists row names the identifier as the admin typed it, under the register form's label for the
 * sheet column it came from. Swept over every locale the catalogue carries, not a fixed list, so a locale added later
 * with a lower-case or URN-shaped sentence fails here.
 */
describe('the participant-exists row error', () => {
  const KEY = 'onboarding.request.activeParticipantExists'
  const rows = [
    { column: 'KVK', identifier: '49158372', label: 'public.register.fields.kvkNumber' },
    { column: 'KBO', identifier: '0200.065.765', label: 'newRequest.fields.enterpriseNumber' },
    { column: 'Registernummer', identifier: 'München HRB 98765', label: 'onboarding.request.registerEntry' },
  ]
  const render = (locale: string, column: string, identifier: string) => {
    i18n.global.locale.value = locale as never
    return rowErrorText(
      { row: 2, key: KEY, column, message: 'BACKEND-MESSAGE', params: { identifier } },
      i18n.global.t as never,
      i18n.global.te,
    )
  }

  it('is a capitalised English sentence naming the KvK number as entered', () => {
    expect(render('en-GB', 'KVK', '49158372')).toBe('A participant with KvK number 49158372 already exists.')
  })

  it('names the identifier generically when its column names no single identifier column', () => {
    expect(render('en-GB', 'KVK/KBO/Registernummer', '49158372')).toBe('A participant with identifier 49158372 already exists.')
  })

  it('sweeps more than one locale', () => {
    expect(i18n.global.availableLocales.length).toBeGreaterThan(1)
  })

  describe.each(i18n.global.availableLocales)('%s', (locale) => {
    it.each(rows)('names the $column cell under its register-form label, capitalised, with no URN', (row) => {
      const text = render(locale, row.column, row.identifier)
      i18n.global.locale.value = locale as never
      const label = i18n.global.t(row.label)

      expect(text).not.toBe('BACKEND-MESSAGE')
      expect(text).toMatch(/^\p{Lu}/u)
      expect(text).toContain(`${label} ${row.identifier}`)
      expect(text).not.toContain('urn:')
    })
  })
})

/** The duplicate-open-request warning names only the identifier as the admin typed it, never an organisation. */
describe('the duplicate-open-request warning', () => {
  const KEY = 'onboarding.request.duplicateInProgress'
  const render = (locale: string, column: string, identifier: string) => {
    i18n.global.locale.value = locale as never
    return rowErrorText(
      { row: 3, key: KEY, column, message: 'BACKEND-MESSAGE', params: { identifier, legalName: 'Echo B.V.' } },
      i18n.global.t as never,
      i18n.global.te,
    )
  }

  it('is an English sentence naming only the KvK number as entered', () => {
    expect(render('en-GB', 'KVK', '55555555')).toBe(
      'An onboarding request with KvK number 55555555 is already in progress.',
    )
  })

  it.each(['nl-NL', 'de-DE'])('names the German register entry under its label in %s', (locale) => {
    const text = render(locale, 'Registernummer', 'München HRB 12345')
    i18n.global.locale.value = locale as never

    expect(text).not.toContain('Echo B.V.')
    expect(text).toContain(`${i18n.global.t('onboarding.request.registerEntry')} München HRB 12345`)
  })
})

describe('the duplicate-open-request catalog sentence', () => {
  it.each(['en-GB', 'nl-NL', 'de-DE'] as const)('has no legalName placeholder in %s', (locale) => {
    i18n.global.locale.value = locale
    const raw = i18n.global.getLocaleMessage(locale) as { onboarding: { request: { duplicateInProgress: string } } }
    expect(raw.onboarding.request.duplicateInProgress).not.toContain('{legalName}')
  })
})
