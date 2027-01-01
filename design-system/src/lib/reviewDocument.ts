import type { Evidence } from '../data'
import { evidenceTypeLabel, type Translate } from './evidenceVocabulary'
import { formatDate } from './format'

/**
 * A document's name and meta line as the review shows them, shared by its card in the Documents column, its notes and
 * the approve dialog's evidence choice, so the three never name one document differently.
 */

/**
 * The review's own name for a document (a mandate is a mandate, not "uploaded document"). An unmapped type falls back
 * to the shared vocabulary's register voice, which shows the raw type: an administrator needs to see which one it was.
 */
export function reviewDocumentLabel(t: Translate, te: (key: string) => boolean, evidence: Evidence): string {
  const own = `details.review.documents.type.${evidence.type}`
  return te(own) ? t(own) : evidenceTypeLabel(t, te, evidence.type, 'register')
}

/**
 * Who supplied a document and on which day ("Anneke de Vries · 4 nov 2026"). Automatic evidence names its source
 * instead of a person.
 */
export function reviewDocumentMeta(t: Translate, locale: string, evidence: Evidence, company?: string | null): string {
  const name = evidence.createdBy?.name ?? (evidence.source ? t(`evidence.source.${evidence.source}`) : '')
  // The applicant's upload names her company too ("Rotterdam Trade: Arda Anya"); an administrator's names only her.
  const who = company && evidence.source === 'ByParticipant' && evidence.createdBy?.name ? `${company}: ${name}` : name
  return [who, evidence.createdAt ? formatDate(evidence.createdAt, locale) : ''].filter((part) => part !== '').join(' · ')
}

/**
 * A document someone uploaded to the request, by the applicant or an administrator: a stored file that is not the
 * signed terms. The terms come from the register's own database, the same text for everyone who signed that version,
 * so they are not evidence; the automatic register extract has no file of its own.
 */
export function isUploadedDocument(evidence: Evidence): boolean {
  const documentId = (evidence.details as { documentId?: string } | undefined)?.documentId
  return !!documentId && evidence.type !== 'TermsAndConditionsSignature'
}
