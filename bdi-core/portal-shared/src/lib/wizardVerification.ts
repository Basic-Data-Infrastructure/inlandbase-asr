import type { Evidence, OnboardingRequest } from '../data'

/**
 * The onboarding wizard's verification facts.
 *
 * {@link hasVerificationOnFile} gates progression to Step 3: a request reports
 * the verification step satisfied once a matched eHerkenning verification or an
 * unflagged verification document is on file. The Step 2 screen and the status
 * page share the flagged-evidence predicate here so the two surfaces can never
 * disagree about what is on file.
 */

/** The three application steps, in order: details, verification, complete. */
export type WizardStepKey = 'yourDetails' | 'verification' | 'complete'

/**
 * A verification is on file when EITHER of Step 2's two paths has produced one:
 * an eHerkenning/step-up match (the request's evidenceDetails is present and
 * matched), or an uploaded verification document (the volmacht/manual-review
 * branch). Neither is set by merely visiting the screen, so opening Step 2 never
 * unlocks Step 3 on its own. An omitted evidenceDetails means no step-up has
 * happened yet, so it is not a match.
 *
 * Only unflagged `Document` evidences count for the upload branch: an identifier also
 * carries the evidences enrichment writes on its own (`RegisterExtract`,
 * `KvkCheck`, …), so counting every evidence would report verification complete
 * for every registry-enriched request, with nothing uploaded. Furthermore, a
 * document flagged as Rejected or Expired by an admin review does not count, and
 * neither does one a newer upload replaced: only the replacement can, by the
 * same rule ({@link hasUploadOnFile}).
 */
export function hasVerificationOnFile(request: OnboardingRequest | undefined): boolean {
  return hasMatchedStepUp(request) || hasUploadOnFile(request)
}

/**
 * Whether the step-up branch of Step 2 produced a verification: the request's
 * control evidence is present and matched. An omitted evidenceDetails means no
 * step-up has happened yet; a step-up still awaiting or refused its match, or
 * one that expired, is not one.
 */
export function hasMatchedStepUp(request: OnboardingRequest | undefined): boolean {
  return Boolean(request?.evidenceDetails?.matched)
}

/**
 * Whether the upload branch of Step 2 has a document on file: an uploaded
 * verification document that no later upload replaced and the review has not
 * flagged. A replaced one never counts, whatever its verdict — once a rejected
 * upload is replaced, the replacement is what is on file, and if the review
 * rejects that too, nothing is.
 */
export function hasUploadOnFile(request: OnboardingRequest | undefined): boolean {
  return uploadedDocuments(request).some((doc) => !doc.supersededAt && !isFlaggedEvidence(doc))
}

/**
 * The verification documents the applicant uploaded against the request's
 * identifiers — the `Document` evidences, in upload order.
 */
export function uploadedDocuments(request: OnboardingRequest | undefined) {
  return (request?.identifiers ?? []).flatMap((identifier) =>
    (identifier.evidences ?? []).filter((evidence) => evidence.type === MANDATE_EVIDENCE_TYPE),
  )
}

/**
 * An evidence the review flagged (rejected or expired) and not yet replaced.
 * A superseded predecessor stays on file for the admin to see but must not
 * read as still-flagged once a replacement cleared it — the wizard's Step 2
 * and the status page (MyRequestDetailsView) both key their "Needs
 * replacing" presentation off this single predicate so the two surfaces can
 * never disagree on what counts as flagged.
 */
export function isFlaggedEvidence(evidence: Evidence): boolean {
  return (
    (evidence.validationStatus === 'Rejected' || evidence.validationStatus === 'Expired') &&
    !evidence.supersededAt
  )
}

/** The evidence type an applicant's uploaded mandate document is recorded under. */
export const MANDATE_EVIDENCE_TYPE = 'Mandate'

/** The evidence type an applicant's uploaded register extract is recorded under. */
export const REGISTER_EXTRACT_DOCUMENT = 'RegisterExtractDocument'

/**
 * Whether `evidence` is a document the applicant uploaded: a mandate or a
 * register extract. Only these can be replaced by a new upload; an automatic
 * register lookup records a fact that no upload supersedes.
 */
export function isUploadedDocument(evidence: Evidence): boolean {
  return evidence.type === MANDATE_EVIDENCE_TYPE || evidence.type === REGISTER_EXTRACT_DOCUMENT
}

/** The KBO number's identifier scheme, the one identifier a BE register extract is uploaded on. */
const KBO_SCHEME = 'urn:iso6523:0208'

/**
 * The identifier a register-extract upload targets: the KBO number of a BE
 * request, whichever position it holds. Undefined for an NL or DE request, and
 * for a BE request with no KBO number, so no upload is offered there.
 */
export function registerExtractIdentifierId(
  request: OnboardingRequest | undefined,
): string | undefined {
  if (request?.intakeCountry !== 'BE') return undefined
  return (request.identifiers ?? []).find(
    (identifier) => identifier.identifierUri?.scheme?.value === KBO_SCHEME,
  )?.id
}

/**
 * The register extracts the applicant uploaded, in upload order. They are not
 * verification documents: {@link uploadedDocuments} leaves them out, so an
 * extract never marks Step 2's verification as on file.
 */
export function uploadedRegisterExtracts(request: OnboardingRequest | undefined) {
  return (request?.identifiers ?? []).flatMap((identifier) =>
    (identifier.evidences ?? []).filter((evidence) => evidence.type === REGISTER_EXTRACT_DOCUMENT),
  )
}
