import type { Evidence } from '@/data'
import { actorLabel } from '@/lib/actorLabel'
import { evidenceDetailActor, type Translate } from '@/lib/evidenceVocabulary'
import { formatDate } from '@/lib/format'

/** The evidence type of an administrator's recorded judgement on a check. */
export const ADMIN_JUDGEMENT_TYPE = 'AdminJudgement'

/**
 * A recorded judgement as one line reads it — "{verdict} by {author} on {timestamp} — {rationale}"
 * (`details.evidenceModal.judgement.recorded`).
 */
export interface RecordedJudgement {
  [namedValue: string]: string
  verdict: string
  author: string
  timestamp: string
  rationale: string
}

/**
 * Reads a judgement recorded earlier — by another administrator, or before the page loaded again — off its
 * `AdminJudgement` evidence row, whose `details` the backend's `AdminJudgementEvidenceDetailsProvider` fills with
 * `judgedBy`, `judgedAt` and `rationale`. The row comes from the request read's `judgements`.
 *
 * Undefined when the row is missing or says nothing about who judged, when or why: nothing may be invented about a
 * judgement, so the caller then falls back to the bare "already decided" line.
 */
export function readRecordedJudgement(
  t: Translate,
  locale: string,
  evidence: Evidence | undefined,
): RecordedJudgement | undefined {
  const details = evidence?.details
  if (!evidence || !details) return undefined
  const { judgedBy, judgedAt, rationale } = details as Record<string, unknown>
  const judge = actorLabel(t, evidenceDetailActor(judgedBy) ?? {})
  if (judge == null && judgedAt == null && rationale == null) return undefined
  return {
    verdict: evidence.validationStatus ? t(`evidence.status.${evidence.validationStatus}`) : '',
    author: judge ?? '',
    timestamp: typeof judgedAt === 'string' && judgedAt ? formatDate(judgedAt, locale) : '',
    rationale: rationale == null ? '' : String(rationale),
  }
}
