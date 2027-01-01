import type { DocumentTypeIcon, DocumentTypeTone } from '../components/DocumentTypeTags.vue'
import type { IntakeCountry } from '../data'

/**
 * What a document can prove: the review steps the administrator checks (the backend's Attributes; in milestone 1.1
 * each Attestation is one of these: Organisation, Identity, Signing authority). On the wizard's upload path the signer
 * proves who they are with an uploaded ID copy, tagged like any other document.
 */
export type ProofKind = 'organisation' | 'identity' | 'signingAuthority'

export const PROOF_KINDS: readonly ProofKind[] = ['organisation', 'identity', 'signingAuthority']

/** The review step a proof kind counts for, in the administrator's review. */
export const PROOF_STEP: Readonly<Record<ProofKind, 1 | 2 | 3>> = {
  organisation: 1,
  identity: 2,
  signingAuthority: 3,
}

/**
 * A document type a document is tagged with: what the file IS, never which review step it is for. The proofs follow
 * from the type, so whoever tags answers one question per file. The applicant tags in the wizard; the administrator
 * sees and changes the same tags in the review.
 *
 * The PO's proposed list (Jira, 14 Dec 2026; the lead dev to confirm it for NL, BE and DE). It covers only what the
 * applicant or the administrator uploads; automatic checks and identifier evidence are outside it. MOCK DESIGN: the
 * real list comes from the backend's document-category catalogue.
 */
export interface DocumentType {
  readonly id: string
  /** i18n key under `applicant.apply.verification.document.tagging.types`. */
  readonly key: string
  readonly proves: readonly ProofKind[]
  /** The tag's colour, the same in both portals. */
  readonly tone: DocumentTypeTone
  /** The tag's icon, so a type reads without its colour. */
  readonly icon: DocumentTypeIcon
}

const REGISTER_EXTRACT_KEY: Record<IntakeCountry, string> = {
  NL: 'registerExtractNl',
  BE: 'registerExtractBe',
  DE: 'registerExtractDe',
}

/** The type that marks a document that proves who someone is (an ID copy). */
export const IDENTITY_TYPE_ID = 'identity'

export function documentTypes(country: IntakeCountry): readonly DocumentType[] {
  return [
    {
      id: 'register-extract',
      key: REGISTER_EXTRACT_KEY[country] ?? 'registerExtractNl',
      proves: ['organisation', 'signingAuthority'],
      tone: 'sky',
      icon: 'building-2',
    },
    { id: 'shareholder-register', key: 'shareholderRegister', proves: ['organisation'], tone: 'brown', icon: 'users' },
    { id: 'articles', key: 'articles', proves: ['organisation', 'signingAuthority'], tone: 'teal', icon: 'book-open' },
    { id: IDENTITY_TYPE_ID, key: 'identity', proves: ['identity'], tone: 'indigo', icon: 'id-card' },
    { id: 'signing-authority', key: 'signingAuthority', proves: ['signingAuthority'], tone: 'plum', icon: 'gavel' },
    { id: 'other', key: 'other', proves: [], tone: 'slate', icon: 'file' },
  ]
}

/** The types the applicant tags with: every type except "Other", which only the administrator uses. */
export function applicantDocumentTypes(country: IntakeCountry): readonly DocumentType[] {
  return documentTypes(country).filter((type) => type.id !== 'other')
}

/** The types the administrator sorts with: the same as the applicant's, ID copy included. */
export function reviewDocumentTypes(country: IntakeCountry): readonly DocumentType[] {
  return documentTypes(country)
}
