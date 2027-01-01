import type { Evidence, OnboardingRequest } from '@/data'
import { documentFileName } from '@/lib/documentName'
import { isUploadedDocument } from '@/lib/wizardVerification'

/** The wizard step an applicant fixes an item on. */
export type RejectedItemStep = 2 | 3

/**
 * One thing the review rejected that the applicant can answer in the wizard:
 * the terms & conditions (answered by signing again on step 3) or an uploaded
 * document (answered by uploading a replacement on step 2).
 */
export type RejectedItem =
  | { readonly kind: 'terms'; readonly step: 3 }
  | {
      readonly kind: 'document'
      readonly step: 2
      readonly evidenceId: string | undefined
      /** The file's own name; undefined when none was stored. */
      readonly label: string | undefined
    }

/** Rejected and not replaced. Expired is a different flag and is not counted here. */
const isRejected = (evidence: Evidence): boolean =>
  evidence.validationStatus === 'Rejected' && !evidence.supersededAt

/**
 * The rejected items to list under the reviewer's note, derived only from what
 * the applicant's own request response carries: the terms & conditions answer
 * and its signature evidences, and the uploaded documents on the identifiers
 * (mandate, register extract and tagged `Document` uploads).
 * A decision, check or rollup the applicant response does not expose produces
 * no line — nothing here reads beyond {@link OnboardingRequest}.
 *
 * The terms line comes first and appears once, whether the answer, its
 * signature evidence or both are rejected.
 */
export function rejectedItems(request: OnboardingRequest): RejectedItem[] {
  const items: RejectedItem[] = []

  const terms = request.termsAndConditionsSigned
  if (terms?.validationStatus === 'Rejected' || (terms?.evidences ?? []).some(isRejected)) {
    items.push({ kind: 'terms', step: 3 })
  }

  for (const identifier of request.identifiers ?? []) {
    for (const evidence of identifier.evidences ?? []) {
      const isDocument = isUploadedDocument(evidence) || evidence.type === 'Document'
      if (!isDocument || !isRejected(evidence)) continue
      items.push({
        kind: 'document',
        step: 2,
        evidenceId: evidence.id,
        label: documentFileName(evidence),
      })
    }
  }

  return items
}
