/**
 * Hardcoded, client-side country config for the public registration form
 * (COMP-256, D5). Keyed by the three countries that have an anonymous intake
 * provider — NL, DE and BE; France is deliberately absent. The intake is a
 * single POST, but it creates the request in Draft (COMP-252), not Submitted;
 * the applicant completes and submits it later via the wizard.
 *
 * Each entry drives, from one lookup, the per-country identifier fields and
 * their labels. Association-specific no-token BFF endpoints belong to the
 * consuming application, not this shared country metadata.
 *
 * Payload property names (kvkNumber, enterpriseNumber, registerCourt/Type/
 * Number, legalName, applicantEmail) match the intake contract
 * (AnonymousXxIntakeReq).
 */

import { enteredValue, type RequiredFieldSpec } from './requiredFieldValidation'
import { emailDomainAcceptable, LEGAL_NAME_MAX_LENGTH } from './validationLimits'
import type { FieldOption } from '../data'

/** Uppercase country discriminator; the route param is its lowercase form. */
export type RegistrationCountryCode = 'NL' | 'DE' | 'BE'

/** The three registrable countries, in display order. France is dropped (D5). */
export const REGISTRATION_COUNTRY_CODES = ['NL', 'DE', 'BE'] as const

/** The German register types offered by the intake (join-de.html). */
export const DE_REGISTER_TYPES = ['HRA', 'HRB', 'GnR', 'PR', 'VR', 'GsR'] as const

/**
 * The identifier payload property names, across all three countries. Read off
 * {@link COUNTRY_TABLE} rather than listed here, because that table is the only
 * producer of them: an id field added there widens this union in the same edit,
 * and a name that is not in the table cannot reach a control or a field spec.
 * The trade-off: a typo in a table entry's own `name` no longer fails the
 * compiler here, because whatever the table happens to contain becomes the
 * type. `registrationCountries.spec.ts`'s exhaustive PROMISED_ID_FIELD_NAMES
 * check now carries the whole burden of catching that drift at runtime.
 */
export type RegistrationIdFieldName =
  (typeof COUNTRY_TABLE)[RegistrationCountryCode]['idFields'][number]['name']

/**
 * Every field name the register form can address — the two country-independent
 * fields plus the country's identifier(s) (COMP-868). Callers that take a field
 * name take this rather than `string`, so a typo at a call site is a compile
 * error and no lookup can silently miss.
 */
export type RegistrationFieldName = 'legalName' | 'applicantEmail' | RegistrationIdFieldName

/** One country-specific identifier control. */
export interface IdFieldConfig {
  /** Payload property name, sent verbatim to the intake endpoint. */
  readonly name: RegistrationIdFieldName
  /** i18n message key (under public.register.fields) for the field label. */
  readonly labelKey: string
  /** Present only for a closed choice (DE registerType); renders a <select>. */
  readonly options?: readonly string[]
  /**
   * A closed choice whose label decorates the submitted value rather than
   * equalling it (DE registerCourt, COMP-809/810: `{"value": "München",
   * "label": "Amtsgericht München"}`) — renders a filterable `Select`, never a
   * plain `<select>`, because the real table runs to 116 entries. Populated at
   * runtime from the intake descriptor (COMP-810): never hardcoded in this
   * table, and absent (or empty) until that load resolves — a caller must not
   * assume it is in hand.
   */
  readonly richOptions?: readonly FieldOption[]
  /**
   * Entry-time national-format check, mirroring the backend `@Pattern` on the
   * matching intake/edit DTO field (COMP-289 D8). Absent for closed-choice or
   * server-resolved fields (DE registerType/registerCourt). Applied client-side
   * as the applicant leaves the field, so a malformed identifier surfaces before
   * submit — not only as a backend 400 at the final save.
   */
  readonly format?: RegExp
  /** i18n message key (under public.register.errors) shown when {@link format} fails. */
  readonly formatErrorKey?: string
  /**
   * Functional check digit validation (COMP-451). Applied only when the shape
   * matches {@link format} (if present).
   */
  readonly validate?: (value: string) => string | undefined
}

/**
 * Runs the entry-time national-format check for a field. Returns the i18n error
 * key when the entered value violates the field's format, else undefined — a
 * value that is not there yet is "not yet entered", not "invalid" (required-ness
 * is `requiredFieldProblems` in `requiredFieldValidation`). What counts as
 * entered is `enteredValue`, the tier's one statement of that rule, because a
 * blur handler reaches this function without going through `fieldVerdict`.
 * Never reconstructs or normalises the value beyond that trim; the backend
 * remains the authority on duplicates and canonicalisation.
 */
export function idFieldFormatError(field: IdFieldConfig, value: string): string | undefined {
  const entered = enteredValue(value)
  if (entered === undefined) return undefined
  if (field.format && !field.format.test(entered)) return field.formatErrorKey
  if (field.validate) return field.validate(entered)
  return undefined
}

/** Everything the form needs to render and submit one country's registration. */
export interface RegistrationCountryConfig {
  readonly code: RegistrationCountryCode
  /** i18n message key (under public.country) for the country's display name. */
  readonly nameKey: string
  /** Identifier fields: NL/BE a single one, DE the register triple. */
  readonly idFields: readonly IdFieldConfig[]
  /**
   * The `name` of the identifier field that carries the register number itself — the one an
   * admin screen labels the register-identifier row after. Named directly rather than inferred
   * from position, so reordering `idFields` cannot silently relabel it.
   */
  readonly registerIdFieldKey: RegistrationIdFieldName
}

/** The field {@link RegistrationCountryConfig.registerIdFieldKey} names, or undefined if it is not in `idFields`. */
export function registerIdField(config: RegistrationCountryConfig): IdFieldConfig | undefined {
  return config.idFields.find((field) => field.name === config.registerIdFieldKey)
}

/**
 * The country data itself, held `as const` so the identifier names survive as
 * literals for {@link RegistrationIdFieldName} to be read off. Private: callers
 * take {@link REGISTRATION_COUNTRIES}, the same table under the shared
 * interfaces, so nobody depends on the literal shape of one country's entry.
 */
const COUNTRY_TABLE = {
  NL: {
    code: 'NL',
    nameKey: 'public.country.nl',
    registerIdFieldKey: 'kvkNumber',
    idFields: [
      {
        name: 'kvkNumber',
        labelKey: 'public.register.fields.kvkNumber',
        // Shape only, matching the backend @Pattern("\\d{8}"). There is deliberately no
        // check-digit test: the mod-11 elfproef holds only for numbers the national
        // Handelsregister issued from 2008 on, and rejects the pre-2008 regional
        // dossiernummers that identify most established Dutch companies (Rabobank
        // 30046259, ING 33031431, ABN AMRO 34334259). Whether a number is real is the
        // KvK register's call, via NlKvkEnricher.
        format: /^\d{8}$/,
        formatErrorKey: 'public.register.errors.kvkNumber',
      },
    ],
  },
  DE: {
    code: 'DE',
    nameKey: 'public.country.de',
    registerIdFieldKey: 'registerNumber',
    idFields: [
      { name: 'registerCourt', labelKey: 'public.register.fields.registerCourt' },
      {
        name: 'registerType',
        labelKey: 'public.register.fields.registerType',
        options: DE_REGISTER_TYPES,
      },
      {
        name: 'registerNumber',
        labelKey: 'public.register.fields.registerNumber',
        // Backend EditDeOnboardingReq/CreateDeOnboardingReq @Pattern("\\d+").
        format: /^\d+$/,
        formatErrorKey: 'public.register.errors.registerNumber',
      },
    ],
  },
  BE: {
    code: 'BE',
    nameKey: 'public.country.be',
    registerIdFieldKey: 'enterpriseNumber',
    idFields: [
      {
        name: 'enterpriseNumber',
        labelKey: 'public.register.fields.enterpriseNumber',
        // Backend EditBeOnboardingReq/CreateBeOnboardingReq: 10 digits, dots optional.
        format: /^(\d{10}|\d{4}\.\d{3}\.\d{3})$/,
        formatErrorKey: 'public.register.errors.enterpriseNumber',
        validate: (value: string) => {
          const normalized = value.replace(/\./g, '')
          const body = parseInt(normalized.substring(0, 8), 10)
          const checkDigits = parseInt(normalized.substring(8), 10)
          return checkDigits === 97 - (body % 97)
            ? undefined
            : 'public.register.errors.enterpriseNumberChecksum'
        },
      },
    ],
  },
} as const

/**
 * Each country's `registerIdFieldKey` must be one of that country's own `idFields` names. The
 * interface can only say "some identifier name" (the cross-country union), so this mapped type
 * over the table is what makes NL naming `registerNumber` a compile error.
 */
type OwnRegisterIdFieldKeys<T extends Record<string, { readonly idFields: readonly { readonly name: string }[] }>> = {
  readonly [K in keyof T]: { readonly registerIdFieldKey: T[K]['idFields'][number]['name'] }
}

/**
 * Shared form metadata per country. Widening {@link COUNTRY_TABLE} to the
 * shared interfaces makes `idFields` one uniform array type across the three
 * countries, so a caller can map over it without knowing which country it holds.
 */
export const REGISTRATION_COUNTRIES: Record<RegistrationCountryCode, RegistrationCountryConfig> =
  COUNTRY_TABLE satisfies OwnRegisterIdFieldKeys<typeof COUNTRY_TABLE>

/** The values the register form holds, as one argument to {@link registrationFieldSpecs}. */
export interface RegistrationFormValues {
  readonly legalName: string
  readonly applicantEmail: string
  /** Country-specific identifier values, keyed by payload property name. */
  readonly idValues: Readonly<Record<string, string>>
}

/**
 * The register form's mandatory set, in render order: organisation name, the
 * country's identifier field(s), contact email (COMP-790). Every entry carries
 * the client-side mirror of the backend constraint it can check itself — the
 * `@Pattern` on an identifier, the `@Size` cap on the name, the domain shape on
 * the email — so a locally detectable error blocks the POST instead of being
 * sent for the server to reject. Duplicates and registration facts are not here:
 * the backend stays the authority on those.
 */
export function registrationFieldSpecs(
  config: RegistrationCountryConfig,
  values: RegistrationFormValues,
): RequiredFieldSpec[] {
  return [
    {
      name: 'legalName',
      labelKey: 'public.register.fields.legalName',
      value: values.legalName,
      formatError: (value) =>
        value.length > LEGAL_NAME_MAX_LENGTH
          ? { key: 'common.errors.legalNameTooLong', params: { max: LEGAL_NAME_MAX_LENGTH } }
          : undefined,
    },
    ...config.idFields.map((idField) => ({
      name: idField.name,
      labelKey: idField.labelKey,
      value: values.idValues[idField.name] ?? '',
      formatError: (value: string) => {
        const key = idFieldFormatError(idField, value)
        return key ? { key } : undefined
      },
    })),
    {
      name: 'applicantEmail',
      labelKey: 'public.register.fields.contactEmail',
      value: values.applicantEmail,
      formatError: (value) =>
        emailDomainAcceptable(value) ? undefined : { key: 'common.errors.emailDomainMissing' },
    },
  ]
}

/**
 * The identifier as the applicant entered it, for a sentence that names it back to them:
 * the register-number field's value as typed (BE dots kept, never normalised), and for DE
 * `"<register type> <register number> (<court label>)"`. The court is shown by the display
 * label of the option the applicant picked — the caller passes it, because the options are
 * loaded at runtime. Without a label it falls back to the court value: the form's court
 * picker offers only loaded options, so a picked value always has a label there, and the
 * fallback names the court rather than dropping it for a caller that has no options.
 */
export function enteredIdentifierDisplay(
  config: RegistrationCountryConfig,
  idValues: Readonly<Record<string, string>>,
  courtLabel?: string,
): string {
  const entered = (name: RegistrationIdFieldName) => (idValues[name] ?? '').trim()
  const registerNumber = entered(config.registerIdFieldKey)
  if (config.code !== 'DE') return registerNumber
  const court = courtLabel ?? entered('registerCourt')
  return `${entered('registerType')} ${registerNumber} (${court})`
}

/** The lowercase route param (nl|de|be) mapped to its config, or undefined. */
export function countryConfigForRouteParam(param: string): RegistrationCountryConfig | undefined {
  const code = param.toUpperCase() as RegistrationCountryCode
  return REGISTRATION_COUNTRIES[code]
}
