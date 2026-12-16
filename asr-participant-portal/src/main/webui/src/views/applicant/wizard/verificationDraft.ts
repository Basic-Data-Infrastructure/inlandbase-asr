import type { Evidence } from '@/data'
import { IDENTITY_TYPE_ID } from '@/lib/documentTypes'
import type { SignatoryInvitation } from '@/lib/signatoryInvitation'

/** Mock-only answers shared by verification and review during this wizard visit. */
export interface VerificationDraft {
  tags: Record<string, string[]>
  removed: Set<string>
  signer: 'self' | 'other' | null
  invitation: SignatoryInvitation | null
  /** The verification path whose panel is open: eHerkenning (NL only), the NFC + selfie check, or document upload. */
  method: VerificationMethod
  /**
   * Which documents card a file was dropped on: Step 1's organisation card or Step 2's signatory card. Each card lists
   * only its own files, so the applicant sees the two questions apart. A file with no entry (seeded, or saved before
   * sending) belongs to Step 2.
   */
  scope: Record<string, DocumentScope>
  /** The card an upload in flight was dropped on; the new document takes this scope when it arrives. */
  uploadingScope: DocumentScope | null
  /**
   * Whether the register (KvK, KBO) confirmed the organisation on Step 1. It then also shows who may sign, so Step 2
   * asks no documents. False when it was down or there is none (Germany): Step 2 asks for the register extract.
   */
  registerVouched: boolean
}

/** The three ways to verify the signatory, as on the onboarding flowchart. */
export type VerificationMethod = 'eherkenning' | 'nfc' | 'document'

/** Step 1 asks only that the organisation exists; Step 2 asks who signs and that they may. */
export type DocumentScope = 'organisation' | 'signatory'

/** A document's card: the one it was dropped on, else Step 2's. */
export function documentScope(draft: VerificationDraft | undefined, key: string): DocumentScope {
  return draft?.scope[key] ?? 'signatory'
}

/** A mock-toolbar state's Step 2 answers, taken by the next wizard that opens. */
let pendingSeed: Partial<VerificationDraft> | null = null

export function createVerificationDraft(): VerificationDraft {
  const seed = pendingSeed
  pendingSeed = null
  return {
    tags: {},
    removed: new Set<string>(),
    signer: null,
    invitation: null,
    method: 'eherkenning',
    scope: {},
    uploadingScope: null,
    registerVouched: false,
    ...seed,
  }
}

/** MOCK: opens the wizard with Step 2 already answered, so a Step 3 state shows the upload path. */
export function seedMockVerificationDraft(seed: Partial<VerificationDraft>): void {
  pendingSeed = seed
}

/**
 * A document's tags: the ones picked in this visit, else the kind saved with it before sending (a sent-back request).
 * A saved kind counts only when it is one of `typeIds`, the types this country offers.
 */
export function documentTags(
  draft: VerificationDraft | undefined,
  key: string,
  document: Evidence,
  typeIds: readonly string[],
): string[] {
  const picked = draft?.tags[key]
  if (picked) return picked
  const kind = (document.details as { documentKind?: string } | undefined)?.documentKind
  return kind && typeIds.includes(kind) ? [kind] : []
}

/** A document row's stable key: the evidence id, else its stored document id. */
export function documentKey(document: Evidence): string {
  return document.id ?? (document.details as { documentId?: string } | undefined)?.documentId ?? ''
}

/** Whether the signer's ID copy is on Step 2's card: a document there, not taken out, tagged as an ID copy. */
export function hasIdentityDocument(draft: VerificationDraft, documents: readonly Evidence[]): boolean {
  return documents.some((document) => {
    const key = documentKey(document)
    return (
      !draft.removed.has(key) &&
      documentScope(draft, key) === 'signatory' &&
      documentTags(draft, key, document, [IDENTITY_TYPE_ID]).includes(IDENTITY_TYPE_ID)
    )
  })
}
