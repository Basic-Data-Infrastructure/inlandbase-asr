import type { Evidence, OnboardingRequest } from '../data'

/**
 * The terms & conditions version the applicant signed, as the request's own
 * signature evidence records it, or undefined when it records none. This is the
 * version already accepted, not the current one: a newer version going current
 * after signing does not change what was signed. Of several signatures, the
 * latest one not replaced by another wins.
 */
export function signedTermsVersion(
  request: Pick<OnboardingRequest, 'termsAndConditionsSigned'>,
): string | undefined {
  const latest = currentTermsSignatures(request)[0]
  return latest ? termsSignatureVersion(latest) : undefined
}

/**
 * What a request's terms & conditions acceptance amounts to, for a screen that
 * names it in one word, and the signature that word is about. The attribute's
 * own status says Pending both before anyone signed and after signing, so a
 * Pending attribute reads by its newest current signature: `Signed` unless the
 * review turned that signature down, then `SignatureRejected` /
 * `SignatureExpired`. A Pending one with no current signature reads Pending.
 *
 * A Verified or Rejected attribute reads as its status, with the newest current
 * signature carrying that same verdict (Approved, resp. Rejected) — after a
 * re-sign the newest signature may still await review while the verdict is about
 * an older one. When none carries it, the newest current signature is returned:
 * approving a request settles the acceptance without a verdict on any signature,
 * and the signature it was approved with is then the newest one, still Pending.
 * Undefined when the request carries no acceptance status.
 */
export function termsAcceptance(
  request: Pick<OnboardingRequest, 'termsAndConditionsSigned'>,
): { state: TermsAcceptanceState; signature?: Evidence } | undefined {
  const status = request.termsAndConditionsSigned?.validationStatus
  if (!status) return undefined
  const signatures = currentTermsSignatures(request)
  if (status !== 'Pending') {
    const verdict = status === 'Verified' ? 'Approved' : 'Rejected'
    const judged = signatures.find((signature) => signature.validationStatus === verdict)
    return { state: status, signature: judged ?? signatures[0] }
  }
  const signature = signatures[0]
  if (!signature) return { state: status }
  if (signature.validationStatus === 'Rejected') return { state: 'SignatureRejected', signature }
  if (signature.validationStatus === 'Expired') return { state: 'SignatureExpired', signature }
  return { state: 'Signed', signature }
}

/** The one-word readings {@link termsAcceptance} gives a terms & conditions acceptance. */
export type TermsAcceptanceState =
  | NonNullable<NonNullable<OnboardingRequest['termsAndConditionsSigned']>['validationStatus']>
  | 'Signed'
  | 'SignatureRejected'
  | 'SignatureExpired'

/**
 * The request's terms & conditions signatures that no later one replaced, newest
 * first. A rejected or expired one is still current here: it is what the
 * applicant signed, and the review's verdict on it is a separate fact. Ordered by
 * the instant, not the text, of `createdAt`: the backend writes fractions of a
 * second at varying length, so two stamps within one second do not sort as text.
 * A signature without one sorts oldest.
 */
export function currentTermsSignatures(
  request: Pick<OnboardingRequest, 'termsAndConditionsSigned'>,
): Evidence[] {
  return (request.termsAndConditionsSigned?.evidences ?? [])
    .filter((evidence) => evidence.type === 'TermsAndConditionsSignature' && !evidence.supersededAt)
    .sort((a, b) => createdInstant(b) - createdInstant(a))
}

function createdInstant(evidence: Evidence): number {
  const instant = Date.parse(evidence.createdAt ?? '')
  return Number.isNaN(instant) ? Number.NEGATIVE_INFINITY : instant
}

/**
 * The version one terms & conditions signature records, or undefined when the
 * evidence is no such signature or records no non-empty version.
 */
export function termsSignatureVersion(evidence: Evidence): string | undefined {
  if (evidence.type !== 'TermsAndConditionsSignature') return undefined
  const version = (evidence.details as { version?: unknown } | undefined)?.version
  return typeof version === 'string' && version !== '' ? version : undefined
}
