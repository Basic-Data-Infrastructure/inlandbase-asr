import type { FieldOption, Identifier, IntakeCountry } from '@/data'
import type { OnboardingEdit } from '@/data/ctnOnboarding'
import {
  DE_REGISTER_TYPES,
  idFieldFormatError,
  type IdFieldConfig,
} from '@/lib/registrationCountries'
import {
  ADDRESS_FIELD_MAX_LENGTH,
  APPLICANT_NAME_MAX_LENGTH,
  HOUSE_NUMBER_MAX_LENGTH,
  LEGAL_NAME_MAX_LENGTH,
  POSTAL_CODE_MAX_LENGTH,
} from '@/lib/validationLimits'

/**
 * The wizard's local edit buffer (COMP-260, rewired COMP-289). The
 * {@link WizardForm.identifier} map holds the register identifier in national
 * format, keyed by the country's idField name(s) (kvkNumber / enterpriseNumber
 * / registerCourt+registerType+registerNumber).
 */
export interface WizardForm {
  legalName: string
  /** The registered address, entered as five discrete fields (COMP-425). `addition` is optional. */
  street: string
  houseNumber: string
  addition: string
  postalCode: string
  city: string
  representativeName: string
  /** The representative's role/function at the organisation, optional (COMP-525). */
  representativeRole: string
  /** The representative's phone number, optional (COMP-525). */
  representativePhone: string
  /** The applicant's organisation website (COMP-988), optional; empty while unanswered. */
  website: string
  /**
   * The register identifier, keyed by the country's idField name(s), seeded
   * from the stored one (see {@link storedIdentifierFields}). Mandatory, and
   * editable only while the request is Created or InProgress.
   */
  identifier: Record<string, string>
}

/**
 * The internal username Keycloak mints for an applicant account created at
 * anonymous intake (`create()` in `KeycloakApplicantAccountProvisioner`) — never
 * a real name, so it must never be offered as one.
 */
const APPLICANT_USERNAME_PATTERN =
  /^applicant-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Filters a candidate name coming from the authenticated identity: the BFF's
 * `/api/me` falls back to the bare Keycloak principal name when no name claim
 * is available, which for an applicant account is either its login email or
 * its internal `applicant-<uuid>` username — neither reads as a name, so both
 * are rejected here rather than pre-filled. Returns '' when `name` is absent,
 * blank, an email address, or the internal applicant username.
 */
export function usableIdentityName(name: string | null | undefined): string {
  const trimmed = (name ?? '').trim()
  if (trimmed === '') return ''
  if (trimmed.includes('@')) return ''
  if (APPLICANT_USERNAME_PATTERN.test(trimmed)) return ''
  return trimmed
}

/** The German EUID value `DE<court code>.<register type><register number>`, e.g. `DED2601V.HRB12345`. */
const EUID_PATTERN = new RegExp(`^DE([^.]+)\\.(${DE_REGISTER_TYPES.join('|')})(\\d+)$`)

/**
 * Reads a stored identifier back into the country's national-format field
 * values, so the wizard can show it in the same input the applicant edits it
 * in. A German EUID names its court only by BRIS code; `courtOptions` (the
 * intake descriptor's `registerCourt` set) turns the code back into the court
 * name the field takes, and without them the court is left empty. An
 * identifier of an unexpected scheme yields no values at all.
 */
export function storedIdentifierFields(
  identifierUri: Identifier['identifierUri'] | undefined,
  country: IntakeCountry,
  courtOptions: readonly FieldOption[] = [],
): Record<string, string> {
  const scheme = identifierUri?.scheme?.value
  const value = identifierUri?.value ?? ''
  if (country === 'NL' && scheme === 'urn:iso6523:0106') return { kvkNumber: value }
  if (country === 'BE' && scheme === 'urn:iso6523:0208') return { enterpriseNumber: value }
  const euid = country === 'DE' && scheme === 'urn:bdi:legal-id:euid' ? EUID_PATTERN.exec(value) : null
  if (!euid) return {}
  const [, courtCode, registerType, registerNumber] = euid
  const court = courtOptions.find((option) => option.code === courtCode)
  return { registerCourt: court?.value ?? '', registerType, registerNumber }
}

/** A trimmed identifier value, or undefined when blank. */
function idValue(identifier: Readonly<Record<string, string>>, name: string): string | undefined {
  const value = (identifier[name] ?? '').trim()
  return value === '' ? undefined : value
}

/** An enterprise number compares without its optional dots: `0724.456.772` is `0724456772`. */
const comparable = (name: string, value: string | undefined): string | undefined =>
  name === 'enterpriseNumber' ? value?.replace(/\./g, '') : value

/**
 * The identifier fields the edit PUT carries: all of the country's parts when
 * every one is filled in and at least one differs from the stored identifier,
 * otherwise none. Re-sending an unchanged identifier is not harmless — the
 * server re-mints it and drops the evidence the old one carried — and an
 * incomplete one is never sent: it is a required-field error the wizard shows
 * and Submit refuses.
 */
function changedIdentifier(
  form: WizardForm,
  names: readonly string[],
  stored: Readonly<Record<string, string>>,
): Record<string, string> {
  const entered = names.map((name) => [name, idValue(form.identifier, name)] as const)
  const complete = entered.every(([, value]) => value !== undefined)
  const changed = entered.some(
    ([name, value]) => comparable(name, value) !== comparable(name, idValue(stored, name)),
  )
  return complete && changed ? Object.fromEntries(entered as [string, string][]) : {}
}

/** What {@link toEditRequest} needs besides the form and country. */
export interface EditRequestOptions {
  /** The T&C acceptance, sent only on the Step 3 submit. */
  signedTermsAndConditions?: boolean
  /** The stored identifier as {@link storedIdentifierFields} reads it; an identifier equal to it is not sent. */
  storedIdentifier?: Readonly<Record<string, string>>
}

/** The identifier field names of each country's edit contract. */
const IDENTIFIER_FIELDS: Record<IntakeCountry, readonly string[]> = {
  NL: ['kvkNumber'],
  BE: ['enterpriseNumber'],
  DE: ['registerCourt', 'registerType', 'registerNumber'],
}

/**
 * Projects the form onto the country's edit contract (Edit{Nl,De,Be}OnboardingReq,
 * D3/COMP-287), returning the discriminated {@link OnboardingEdit} the seam
 * dispatches to PUT /v1/onboarding/ctn-{cc}/{requestId}. The five address fields
 * (COMP-425) go through as entered; `countryCode` is explicitly nulled so no stale
 * value lingers from intake. Role and phone (COMP-525) go through as entered too,
 * blank collapsing to `undefined` rather than an empty string. The register
 * identifier rides along only when the applicant changed it (see
 * {@link changedIdentifier}). When `signedTermsAndConditions` is passed it
 * rides along (Step 3 submit).
 *
 * The contract's generated type declares the address fields as optional strings;
 * sending an explicit null is the deliberate "clear this" signal the edit accepts,
 * so the cast at the seam is intentional, not a shortcut.
 */
export function toEditRequest(
  form: WizardForm,
  country: IntakeCountry,
  { signedTermsAndConditions, storedIdentifier = {} }: EditRequestOptions = {},
): OnboardingEdit {
  const common = {
    legalName: form.legalName,
    applicantName: form.representativeName,
    street: form.street.trim() ? form.street.trim() : null,
    houseNumber: form.houseNumber.trim() ? form.houseNumber.trim() : null,
    addition: form.addition.trim() ? form.addition.trim() : null,
    postalCode: form.postalCode.trim() ? form.postalCode.trim() : null,
    city: form.city.trim() ? form.city.trim() : null,
    countryCode: null,
    representativeRole: form.representativeRole.trim() || undefined,
    representativePhone: form.representativePhone.trim() || undefined,
    website: form.website.trim() || undefined,
    ...(signedTermsAndConditions === undefined ? {} : { signedTermsAndConditions }),
  }

  /**
   * Normalizes the postal code before sending to the stricter backend (COMP-1163):
   * NL: "1234AB" or "1234  ab" -> "1234 AB"
   * BE/DE: "10 00" -> "1000" (spaces stripped)
   * Others: trimmed
   */
  const normalizePostalCode = (val: string) => {
    const trimmed = val.trim()
    if (country === 'NL') {
      return trimmed
        .replace(/\s+/g, '')
        .replace(/^(\d{4})([a-z]{2})$/i, '$1 $2')
        .toUpperCase()
    }
    if (country === 'BE' || country === 'DE') {
      return trimmed.replace(/\s+/g, '')
    }
    return trimmed
  }

  const request = {
    ...common,
    postalCode: form.postalCode.trim() ? normalizePostalCode(form.postalCode) : null,
    // Germany's identifier is a triple the backend takes only as a whole, so
    // every country's parts go as a group or not at all.
    ...changedIdentifier(form, IDENTIFIER_FIELDS[country], storedIdentifier),
  }

  return { country, request } as unknown as OnboardingEdit
}

export const REQUIRED_STEP1_FIELDS = [
  'legalName',
  'street',
  'houseNumber',
  'postalCode',
  'city',
  'representativeName',
  'representativePhone',
] as const

export type RequiredStep1Field = (typeof REQUIRED_STEP1_FIELDS)[number]

export interface FieldCapConfig {
  max: number
  errorKey: string
}

export const STEP1_FIELD_CAPS = {
  legalName: { max: LEGAL_NAME_MAX_LENGTH, errorKey: 'common.errors.legalNameTooLong' },
  representativeName: {
    max: APPLICANT_NAME_MAX_LENGTH,
    errorKey: 'common.errors.applicantNameTooLong',
  },
  street: { max: ADDRESS_FIELD_MAX_LENGTH, errorKey: 'common.errors.addressStreetTooLong' },
  houseNumber: { max: HOUSE_NUMBER_MAX_LENGTH, errorKey: 'common.errors.addressHouseNumberTooLong' },
  addition: { max: HOUSE_NUMBER_MAX_LENGTH, errorKey: 'common.errors.addressAdditionTooLong' },
  postalCode: { max: POSTAL_CODE_MAX_LENGTH, errorKey: 'common.errors.addressPostalCodeTooLong' },
  city: { max: ADDRESS_FIELD_MAX_LENGTH, errorKey: 'common.errors.addressCityTooLong' },
} as const

export type Step1FieldWithCap = keyof typeof STEP1_FIELD_CAPS

export function getFieldLengthCapError(
  field: Step1FieldWithCap,
  value: string,
): FieldCapConfig | null {
  const cap = STEP1_FIELD_CAPS[field]
  if (value.trim().length > cap.max) {
    return cap
  }
  return null
}

export function anyStep1FieldExceedsCap(form: WizardForm): boolean {
  for (const [field, cap] of Object.entries(STEP1_FIELD_CAPS) as [
    Step1FieldWithCap,
    FieldCapConfig,
  ][]) {
    if (form[field].trim().length > cap.max) {
      return true
    }
  }
  return false
}

export interface PostalCodeValidationResult {
  valid: boolean
  example?: string
}

/** Validates national postal code format and length limits for supported countries. */
export function validatePostalCode(
  postalCode: string,
  countryCode: string,
): PostalCodeValidationResult {
  const value = postalCode.trim()
  if (value === '' || value.length > POSTAL_CODE_MAX_LENGTH) {
    return { valid: false }
  }
  if (countryCode === 'NL') {
    const valid = /^[1-9][0-9]{3}\s*[A-Z]{2}$/i.test(value)
    return { valid, example: '1234 AB' }
  }
  if (countryCode === 'BE') {
    const valid = /^\d{4}$/.test(value.replace(/\s+/g, ''))
    return { valid, example: '1000' }
  }
  if (countryCode === 'DE') {
    const valid = /^\d{5}$/.test(value.replace(/\s+/g, ''))
    return { valid, example: '20095' }
  }
  return { valid: true }
}

export function isPostalCodeValid(postalCode: string, countryCode: string): boolean {
  return validatePostalCode(postalCode, countryCode).valid
}

/**
 * Checks whether Step 1 form data is fully completed and valid:
 * - All required fields present and non-empty after trimming
 * - No fields exceed maximum storage limits
 * - Postal code conforms to national pattern
 * - Every identifier field in `idFields` is filled in and satisfies its national
 *   format check (`idFields` is empty once the identifier is frozen)
 */
export function isWizardStep1Valid(
  form: WizardForm,
  countryCode: string,
  idFields: readonly IdFieldConfig[] = [],
): boolean {
  for (const field of REQUIRED_STEP1_FIELDS) {
    if (form[field].trim() === '') {
      return false
    }
  }
  if (anyStep1FieldExceedsCap(form)) {
    return false
  }
  if (!isPostalCodeValid(form.postalCode, countryCode)) {
    return false
  }
  for (const field of idFields) {
    const val = (form.identifier[field.name] ?? '').trim()
    if (val === '' || idFieldFormatError(field, val)) {
      return false
    }
  }
  return true
}
