import type { ImportRowError } from '@/data'
import type { Translate } from '@/lib/evidenceVocabulary'

/**
 * Backend keys whose rule the portal already words in `common.errors`: the row shows that sentence rather than a
 * second translation of the same rule. Flat, so the dotted backend keys never read as vue-i18n paths. The size
 * sentences take their bound from the error's `max` parameter.
 */
const HOUSE_SENTENCES: Record<string, string> = {
  'onboarding.validation.legalName.notBlank': 'common.errors.fieldRequired',
  'onboarding.validation.legalName.size': 'common.errors.legalNameTooLong',
  'onboarding.validation.applicantName.notBlank': 'common.errors.applicantNameNotBlank',
  'onboarding.validation.applicantName.size': 'common.errors.applicantNameTooLong',
  'onboarding.validation.applicantEmail.notBlank': 'common.errors.fieldRequired',
  'onboarding.validation.applicantEmail.domain': 'common.errors.emailDomainMissing',
  'onboarding.validation.note.notBlank': 'common.errors.fieldRequired',
  'onboarding.validation.noteText.notBlank': 'common.errors.fieldRequired',
  'onboarding.validation.flagReason.notBlank': 'common.errors.fieldRequired',
  'onboarding.validation.overrideReason.notBlank': 'common.errors.fieldRequired',
  'onboarding.validation.reason.notBlank': 'common.errors.fieldRequired',
  'onboarding.validation.judgementRationale.notBlank': 'common.errors.fieldRequired',
  'onboarding.validation.address.street.size': 'common.errors.addressStreetTooLong',
  'onboarding.validation.address.houseNumber.size': 'common.errors.addressHouseNumberTooLong',
  'onboarding.validation.address.addition.size': 'common.errors.addressAdditionTooLong',
  'onboarding.validation.address.postalCode.size': 'common.errors.addressPostalCodeTooLong',
  'onboarding.validation.address.city.size': 'common.errors.addressCityTooLong',
  'onboarding.validation.website.size': 'common.errors.websiteTooLong',
}

/** Keys whose sentence names the identifier under its `{label}`: the register form's label for the row's sheet column. */
const LABELLED_KEYS = new Set([
  'onboarding.request.activeParticipantExists',
  'onboarding.request.duplicateInProgress',
  'onboarding.request.previouslyTerminated',
])

/**
 * The label naming each identifier column's value in the sentence: the register form's field label; for a Belgian
 * row the New request screen's, which names the number in the portal language as well as Dutch; and for a German row
 * the register entry, since its value is the court, register type and number together.
 */
const IDENTIFIER_LABELS: Record<string, string> = {
  KVK: 'public.register.fields.kvkNumber',
  KBO: 'newRequest.fields.enterpriseNumber',
  Registernummer: 'onboarding.request.registerEntry',
}

/** The sentence for a row error the catalog has no words for: a key the backend added later, or no key at all. */
export const UNWORDED_ERROR = 'bulk.unworded.error'

/** The same for a row warning. */
export const UNWORDED_WARNING = 'bulk.unworded.warning'

/**
 * The backend's translation key, rendered in the portal language with the error's parameters filled in. A key the
 * catalog does not know gets the caller's `unworded` sentence instead of the backend's English message, so the row
 * never reads in a language the admin did not choose. A labelled key whose column names no single identifier column
 * names it as "identifier". The single form passes the import template column of its country's identifier, so both
 * tabs word the error alike.
 */
export function rowErrorText(
  error: Omit<ImportRowError, 'row' | 'message' | 'column'> & { row?: number; message?: string; column?: string | null },
  t: Translate,
  te: (key: string) => boolean,
  unworded: string = UNWORDED_ERROR,
): string {
  const key = error.key && (HOUSE_SENTENCES[error.key] ?? error.key)
  if (!key || !te(key)) return t(unworded)
  if (!LABELLED_KEYS.has(key)) return t(key, { ...error.params })
  const labelKey = (error.column && IDENTIFIER_LABELS[error.column]) || 'bulk.unworded.identifier'
  return t(key, { ...error.params, label: t(labelKey) })
}
