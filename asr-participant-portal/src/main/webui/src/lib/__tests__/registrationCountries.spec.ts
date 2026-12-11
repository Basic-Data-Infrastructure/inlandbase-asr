import { describe, expect, it } from 'vitest'

import {
  countryConfigForRouteParam,
  DE_REGISTER_TYPES,
  enteredIdentifierDisplay,
  idFieldFormatError,
  REGISTRATION_COUNTRIES,
  REGISTRATION_COUNTRY_CODES,
  registerIdField,
  type RegistrationIdFieldName,
} from '@/lib/registrationCountries'
import { REGISTRATION_INTAKE_ENDPOINTS } from '@/lib/registrationIntakeEndpoints'

/**
 * The identifier field names this module promises, written out independently of
 * the data table so the two can disagree. Typed as an exhaustive map of the
 * exported union, so it is checked twice over: adding an id field to
 * {@link REGISTRATION_COUNTRIES} widens the derived union and leaves this map
 * missing a key (a `vue-tsc` error), and the assertion below catches the same
 * drift at runtime for anyone who only runs the tests. `RegistrationIdFieldName`
 * is derived from the table's own `name` literals, so a typo in one of them
 * moves the type rather than breaking it — the compiler stays silent, and this
 * runtime check is what actually catches a table entry drifting from the name
 * this file independently wrote down.
 */
const PROMISED_ID_FIELD_NAMES: Record<RegistrationIdFieldName, true> = {
  kvkNumber: true,
  registerCourt: true,
  registerType: true,
  registerNumber: true,
  enterpriseNumber: true,
}

/**
 * Pins the hardcoded country config that drives the public registration form:
 * the three countries that have an anonymous intake provider — NL, DE and BE,
 * France deliberately absent — and their id-field shapes. France must never
 * leak in.
 */
describe('registrationCountries', () => {
  it('offers exactly NL, DE and BE — France is absent', () => {
    expect([...REGISTRATION_COUNTRY_CODES]).toEqual(['NL', 'DE', 'BE'])
    expect(Object.keys(REGISTRATION_COUNTRIES).sort()).toEqual(['BE', 'DE', 'NL'])
    expect(REGISTRATION_COUNTRIES).not.toHaveProperty('FR')
  })

  it('keeps the CTN intake endpoints in an exhaustive application-owned map', () => {
    expect(REGISTRATION_INTAKE_ENDPOINTS).toEqual({
      NL: '/api/v1/onboarding/ctn-nl',
      DE: '/api/v1/onboarding/ctn-de',
      BE: '/api/v1/onboarding/ctn-be',
    })
    expect(REGISTRATION_COUNTRIES.NL).not.toHaveProperty('endpoint')
    expect(REGISTRATION_COUNTRIES.DE).not.toHaveProperty('endpoint')
    expect(REGISTRATION_COUNTRIES.BE).not.toHaveProperty('endpoint')
  })

  // COMP-880: the union is derived from the table rather than hand-maintained
  // beside it, so a new id field cannot reach a control under a name no caller
  // is allowed to pass.
  it('names exactly the id fields the country table produces', () => {
    const fromTable = REGISTRATION_COUNTRY_CODES.flatMap((code) =>
      REGISTRATION_COUNTRIES[code].idFields.map((field) => field.name),
    )

    expect([...new Set(fromTable)].sort()).toEqual(Object.keys(PROMISED_ID_FIELD_NAMES).sort())
  })

  it('gives NL a single KvK identifier field', () => {
    const nl = REGISTRATION_COUNTRIES.NL
    expect(nl.idFields.map((f) => f.name)).toEqual(['kvkNumber'])
  })

  it('gives BE a single Ondernemingsnummer field', () => {
    const be = REGISTRATION_COUNTRIES.BE
    expect(be.idFields.map((f) => f.name)).toEqual(['enterpriseNumber'])
  })

  it('gives DE exactly the three register fields with a typed register-type choice', () => {
    const de = REGISTRATION_COUNTRIES.DE
    expect(de.idFields.map((f) => f.name)).toEqual([
      'registerCourt',
      'registerType',
      'registerNumber',
    ])
    const registerType = de.idFields.find((f) => f.name === 'registerType')
    expect(registerType?.options).toEqual([...DE_REGISTER_TYPES])
  })


  it('resolves the lowercase route param to its country config, else undefined', () => {
    expect(countryConfigForRouteParam('nl')?.code).toBe('NL')
    expect(countryConfigForRouteParam('de')?.code).toBe('DE')
    expect(countryConfigForRouteParam('be')?.code).toBe('BE')
    expect(countryConfigForRouteParam('fr')).toBeUndefined()
  })

  describe('idFieldFormatError', () => {
    it('validates NL KvK number shape only, never a check digit', () => {
      const field = REGISTRATION_COUNTRIES.NL.idFields[0]
      expect(idFieldFormatError(field, '')).toBeUndefined()
      expect(idFieldFormatError(field, '123')).toBe('public.register.errors.kvkNumber')
      expect(idFieldFormatError(field, '   ')).toBeUndefined()
      expect(idFieldFormatError(field, '  70145679 ')).toBeUndefined()
      expect(idFieldFormatError(field, '70145679')).toBeUndefined()
      expect(idFieldFormatError(field, '68750110')).toBeUndefined()

      // Real pre-2008 dossiernummers, all of which the mod-11 elfproef rejected: it only
      // ever held for post-2008 nationally issued numbers. The KvK register, not the form,
      // decides whether a number is real.
      expect(idFieldFormatError(field, '30046259')).toBeUndefined() // Rabobank
      expect(idFieldFormatError(field, '33031431')).toBeUndefined() // ING
      expect(idFieldFormatError(field, '34334259')).toBeUndefined() // ABN AMRO
      expect(idFieldFormatError(field, '30179544')).toBeUndefined() // First8
    })

    it('validates BE Enterprise Number shape and checksum (modulo 97)', () => {
      const field = REGISTRATION_COUNTRIES.BE.idFields[0]
      expect(idFieldFormatError(field, '')).toBeUndefined()
      expect(idFieldFormatError(field, '123')).toBe('public.register.errors.enterpriseNumber')
      expect(idFieldFormatError(field, '0123456789')).toBe(
        'public.register.errors.enterpriseNumberChecksum',
      )
      expect(idFieldFormatError(field, '0721456702')).toBeUndefined()
      expect(idFieldFormatError(field, '0721.456.702')).toBeUndefined()
      expect(idFieldFormatError(field, '0721456780')).toBe(
        'public.register.errors.enterpriseNumberChecksum',
      )
    })
  })
})

describe('registerIdFieldKey', () => {
  it('names the register-number field of each country explicitly', () => {
    expect(REGISTRATION_COUNTRIES.NL.registerIdFieldKey).toBe('kvkNumber')
    expect(REGISTRATION_COUNTRIES.BE.registerIdFieldKey).toBe('enterpriseNumber')
    expect(REGISTRATION_COUNTRIES.DE.registerIdFieldKey).toBe('registerNumber')
  })

  it('resolves the field by name, so reordering idFields does not move it', () => {
    const de = REGISTRATION_COUNTRIES.DE
    const reordered = { ...de, idFields: [...de.idFields].reverse() }

    expect(reordered.idFields[reordered.idFields.length - 1]!.name).not.toBe('registerNumber')
    expect(registerIdField(reordered)?.name).toBe('registerNumber')
    expect(registerIdField(reordered)?.labelKey).toBe('public.register.fields.registerNumber')
  })
})

describe('enteredIdentifierDisplay', () => {
  it('gives the NL KvK number as entered', () => {
    expect(enteredIdentifierDisplay(REGISTRATION_COUNTRIES.NL, { kvkNumber: '49158372' })).toBe(
      '49158372',
    )
  })

  it('gives the BE enterprise number exactly as typed, with or without dots', () => {
    const be = REGISTRATION_COUNTRIES.BE
    expect(enteredIdentifierDisplay(be, { enterpriseNumber: '0314.595.348' })).toBe('0314.595.348')
    expect(enteredIdentifierDisplay(be, { enterpriseNumber: '0314595348' })).toBe('0314595348')
  })

  it('gives DE as register type, register number and the court display label, never the court value', () => {
    const display = enteredIdentifierDisplay(
      REGISTRATION_COUNTRIES.DE,
      { registerCourt: 'München', registerType: 'HRB', registerNumber: '12345' },
      'Amtsgericht München',
    )

    expect(display).toBe('HRB 12345 (Amtsgericht München)')
  })

  it('falls back to the DE court value when no court label is passed', () => {
    const display = enteredIdentifierDisplay(REGISTRATION_COUNTRIES.DE, {
      registerCourt: 'MUC-01',
      registerType: 'HRB',
      registerNumber: '12345',
    })

    expect(display).toBe('HRB 12345 (MUC-01)')
  })
})
