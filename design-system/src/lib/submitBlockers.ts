import type { SubmitBlocker } from '@/data'

/**
 * How to render one named submit-blocking check (COMP-347, consuming
 * COMP-346's `errors[]`). `translationKey` is present only for blockers this
 * build recognises; an unrecognised one carries `fallbackMessage` instead —
 * the server's own default message — so a check added on the backend before
 * the frontend catches up still renders a real sentence, never a blank line or
 * a raw i18n key. `step` names the wizard step (1-based) that owns the
 * offending field, for the checks the wizard can deep-link to; every other
 * check is just listed. `field` names the form field whose answer the refusal
 * was about, so the message can go once that field changes; a blocker about
 * something other than a form field has none.
 */
export type BlockerField = 'legalName' | 'representativeName' | 'website' | 'address' | 'identifier' | 'termsAccepted'

export interface SubmitBlockerPresentation {
  translationKey?: string
  fallbackMessage?: string
  step?: 1 | 2 | 3
  field?: BlockerField
}

const ADDRESS_LINE1: SubmitBlockerPresentation = {
  field: 'address',
  translationKey: 'applicant.apply.blockers.checks.addressLine1Present',
  step: 1,
}
const IDENTIFIER: SubmitBlockerPresentation = {
  field: 'identifier',
  translationKey: 'applicant.apply.blockers.checks.identifierPresent',
}
/**
 * One sentence for both ways the check fails — no identifier of the country's
 * scheme, or several — since the refusal names the check, not its outcome.
 */
const ALIAS_SCHEME: SubmitBlockerPresentation = {
  field: 'identifier',
  translationKey: 'applicant.apply.blockers.checks.aliasScheme',
}
const LEGAL_NAME: SubmitBlockerPresentation = {
  field: 'legalName',
  translationKey: 'applicant.apply.blockers.checks.legalName',
  step: 1,
}
const LEGAL_NAME_TOO_LONG: SubmitBlockerPresentation = {
  field: 'legalName',
  translationKey: 'applicant.apply.blockers.checks.legalNameTooLong',
  step: 1,
}
const APPLICANT_NAME: SubmitBlockerPresentation = {
  field: 'representativeName',
  translationKey: 'applicant.apply.blockers.checks.applicantName',
  step: 1,
}
const WEBSITE_URL: SubmitBlockerPresentation = {
  field: 'website',
  translationKey: 'applicant.apply.blockers.checks.websiteUrl',
  step: 1,
}
const TERMS_SIGNED: SubmitBlockerPresentation = {
  field: 'termsAccepted',
  translationKey: 'applicant.apply.blockers.checks.termsSigned',
  step: 3,
}
const VERIFICATION_ON_FILE: SubmitBlockerPresentation = {
  translationKey: 'applicant.apply.blockers.checks.verificationOnFile',
  step: 2,
}

/**
 * Blocker identifier -> presentation, reachable by either identifier the
 * backend sends. Flat, not nested, so dotted ids never collide with vue-i18n's
 * own dot-path key syntax.
 *
 * `errors[].key` (here `messageKey`) is the precise one — it names the field
 * *and* the constraint it failed, so `legalName.notBlank` and `legalName.size`
 * can say different things. `errors[].field` (here `checkId`) only names the
 * field, so it is the coarser fallback: it still resolves a validation 400
 * whose constraint this build has no sentence for, and it is the only
 * identifier a submit refusal's checks are matched on.
 */
export const KNOWN_BLOCKERS: Record<string, SubmitBlockerPresentation> = {
  // By messageKey — asr-service's ViolationMessages namespace.
  'onboarding.validation.legalName.notBlank': LEGAL_NAME,
  'onboarding.validation.legalName.size': LEGAL_NAME_TOO_LONG,
  'onboarding.validation.applicantName.notBlank': APPLICANT_NAME,
  'onboarding.validation.website.url': WEBSITE_URL,

  // By checkId — dotted ids from the submit guard, bare property names from a
  // validation 400 on the edit PUT.
  'address.line1-present': ADDRESS_LINE1,
  'identifier.present': IDENTIFIER,
  'identifier.alias-scheme': ALIAS_SCHEME,
  'terms.signed': TERMS_SIGNED,
  'verification.on-file': VERIFICATION_ON_FILE,
  legalName: LEGAL_NAME,
  applicantName: APPLICANT_NAME,
  addressLine1: ADDRESS_LINE1,
}

/** Resolves one submit blocker to how the wizard should render it. */
export function submitBlockerPresentation(
  blocker: Pick<SubmitBlocker, 'checkId' | 'messageKey' | 'message'>,
): SubmitBlockerPresentation {
  const known =
    (blocker.messageKey ? KNOWN_BLOCKERS[blocker.messageKey] : undefined) ?? KNOWN_BLOCKERS[blocker.checkId]

  return known ?? { fallbackMessage: blocker.message }
}

/**
 * The blockers worth showing an applicant: `identifier.alias-scheme` is dropped
 * while `identifier.present` is also named, because a request with no
 * identifier at all fails both for one cause and needs one sentence, not two.
 */
export function withoutRedundantBlockers<T extends Pick<SubmitBlocker, 'checkId'>>(blockers: readonly T[]): T[] {
  const identifierMissing = blockers.some((blocker) => blocker.checkId === 'identifier.present')
  return blockers.filter((blocker) => !(identifierMissing && blocker.checkId === 'identifier.alias-scheme'))
}
