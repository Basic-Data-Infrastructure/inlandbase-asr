/**
 * Shared client-side mirrors of backend validation caps (COMP-547), kept in one place so every screen that edits the
 * same field enforces the same limit instead of re-typing the literal.
 */

import { enteredValue } from './requiredFieldValidation'

/**
 * The backend `@Size(max = ...)` cap on `legalName` (`ViolationMessages.LEGAL_NAME_MAX_LENGTH`), mirrored client-side
 * for inline feedback before submit. Every screen that edits an organisation's legal name — the register form
 * (COMP-399) and the applicant/admin screens (COMP-546) — imports this constant rather than repeating the literal.
 */
export const LEGAL_NAME_MAX_LENGTH = 127
export const APPLICANT_NAME_MAX_LENGTH = 127
export const ADDRESS_FIELD_MAX_LENGTH = 127
export const HOUSE_NUMBER_MAX_LENGTH = 16
export const POSTAL_CODE_MAX_LENGTH = 16

/**
 * Mirrors the domain rule of the backend `ApplicantEmail` constraint, so the applicant hears about it before submit
 * rather than only from the server's 400. True for blank input; otherwise true only for an address of the form
 * `local@domain.tld`, so a missing `@` and a domain without a real top-level domain (`name@organisation`) both
 * return `false`. Blank is ACCEPTABLE here (returns `true`) — presence is a separate, `@NotBlank`-mirroring
 * check. What counts as blank is `enteredValue`, the tier's one statement of that rule, because a blur handler
 * reaches this function without going through `fieldVerdict`.
 */
export function emailDomainAcceptable(value: string): boolean {
  const entered = enteredValue(value)
  if (entered === undefined) return true
  return /^[^@\s]+@[^@\s]+\.[a-zA-Z]{2,}$/.test(entered)
}
