import type { OnboardingActivity } from '@/data'

/**
 * One recorded event kind's own i18n key and feed dot (COMP-424, shared with
 * COMP-431's dashboard recent-activity panel) — every kind the activity seams
 * can return ({@link import('@/data').OnboardingDataSource.listActivity}'s doc
 * comment names the full set). A kind this map doesn't recognise (future
 * backend vocabulary) still renders, under a generic fallback key.
 *
 * `withReason` marks a kind whose event's reason is shown after its label
 * (through the shared `details.activity.withReason` message), and only when
 * the reason is not blank: a legacy reminder with no type, or a status change
 * with no note, reads "Reminder sent" or "Approved", never "Approved: ".
 */
export const ACTIVITY_KIND: Record<string, { key: string; dot: string; withReason?: true }> = {
  created: { key: 'details.activity.kind.created', dot: 'bg-accent' },
  'in-progress': { key: 'details.activity.kind.inProgress', dot: 'bg-accent' },
  'needs-review': { key: 'details.activity.kind.needsReview', dot: 'bg-accent' },
  'sent-back': { key: 'details.activity.kind.sentBack', dot: 'bg-status-sentback', withReason: true },
  approved: { key: 'details.activity.kind.approved', dot: 'bg-status-approved', withReason: true },
  declined: { key: 'details.activity.kind.declined', dot: 'bg-status-rejected', withReason: true },
  cancelled: { key: 'details.activity.kind.cancelled', dot: 'bg-line-strong' },
  flagged: { key: 'details.activity.kind.flagged', dot: 'bg-status-rejected', withReason: true },
  unflagged: { key: 'details.activity.kind.unflagged', dot: 'bg-line-strong', withReason: true },
  archived: { key: 'details.activity.kind.archived', dot: 'bg-line-strong' },
  unarchived: { key: 'details.activity.kind.unarchived', dot: 'bg-line-strong' },
  deleted: { key: 'details.activity.kind.deleted', dot: 'bg-status-rejected' },
  'reminder-sent': { key: 'details.activity.kind.reminderSent', dot: 'bg-ink-secondary', withReason: true },
  'note-added': { key: 'details.activity.kind.noteAdded', dot: 'bg-ink-faint', withReason: true },
  'decision-verified': {
    key: 'details.activity.kind.decisionVerified',
    dot: 'bg-status-approved',
    withReason: true,
  },
  'decision-rejected': {
    key: 'details.activity.kind.decisionRejected',
    dot: 'bg-status-rejected',
    withReason: true,
  },
  // Accept clicked again on a done step: its answer is taken back and the step is open again.
  'decision-reopened': { key: 'details.activity.kind.decisionReopened', dot: 'bg-ink-secondary' },
  // COMP-524: one evidence item's own verdict — distinct from `approved`/`declined` above, which name the
  // REQUEST's own status, never a single evidence row's.
  'evidence-approved': { key: 'details.activity.kind.evidenceApproved', dot: 'bg-status-approved' },
  'evidence-rejected': { key: 'details.activity.kind.evidenceRejected', dot: 'bg-status-rejected' },
  'evidence-expired': { key: 'details.activity.kind.evidenceExpired', dot: 'bg-ink-secondary' },
  // An applicant's document upload: a first one, or a replacement of rejected/expired evidence.
  'evidence-uploaded': { key: 'details.activity.kind.evidenceUploaded', dot: 'bg-accent' },
  'evidence-replaced': { key: 'details.activity.kind.evidenceReplaced', dot: 'bg-accent' },
  // A completed eHerkenning step-up: the KvK number matched, or it did not.
  'eherkenning-verified': { key: 'details.activity.kind.eherkenningVerified', dot: 'bg-status-approved' },
  'eherkenning-mismatch': { key: 'details.activity.kind.eherkenningMismatch', dot: 'bg-status-rejected' },
  // An admin's verdict on one identifier; its reason carries the scheme and value (e.g. `KvK 68750110`).
  'identifier-verified': {
    key: 'details.activity.kind.identifierVerified',
    dot: 'bg-status-approved',
    withReason: true,
  },
  'identifier-rejected': {
    key: 'details.activity.kind.identifierRejected',
    dot: 'bg-status-rejected',
    withReason: true,
  },
  // A payload the backend could not classify; neutral, like the generic fallback.
  unknown: { key: 'details.activity.kind.unknown', dot: 'bg-line-strong' },
  // A participant's reassessment: its run, a source that did not answer, the information asked and answered, its close.
  'reassessment-started': { key: 'details.activity.kind.reassessmentStarted', dot: 'bg-accent' },
  'reassessment-interrupted': { key: 'details.activity.kind.reassessmentInterrupted', dot: 'bg-status-review' },
  'reassessment-resumed': { key: 'details.activity.kind.reassessmentResumed', dot: 'bg-accent' },
  'source-unreachable': { key: 'details.activity.kind.sourceUnreachable', dot: 'bg-status-rejected', withReason: true },
  'information-requested': { key: 'details.activity.kind.informationRequested', dot: 'bg-status-sentback', withReason: true },
  'information-received': { key: 'details.activity.kind.informationReceived', dot: 'bg-accent', withReason: true },
  'reassessment-refetched': { key: 'details.activity.kind.reassessmentRefetched', dot: 'bg-accent' },
  'reassessment-no-action': { key: 'assessment.outcome.NoAction', dot: 'bg-status-approved', withReason: true },
  'reassessment-suspended': { key: 'assessment.outcome.Suspended', dot: 'bg-status-review', withReason: true },
  'reassessment-reactivated': { key: 'assessment.outcome.Reactivated', dot: 'bg-status-approved', withReason: true },
  'reassessment-terminated': { key: 'assessment.outcome.Terminated', dot: 'bg-status-rejected', withReason: true },
  // A reader's reads of one stored document on one calendar day, grouped by the backend.
  'document-viewed': { key: 'details.activity.kind.documentViewed', dot: 'bg-ink-faint' },
}

/**
 * `event`'s i18n label, through a caller-supplied `t` (each view keeps its own `useI18n()`). A decision
 * answered against its advice carries the admin's `overrideReason`, which the label appends.
 */
export function activityLabel(
  t: (key: string, params?: Record<string, unknown>) => string,
  event: Pick<OnboardingActivity, 'kind' | 'reason'> &
    Partial<Pick<OnboardingActivity, 'overrideReason' | 'fileName' | 'readCount'>>,
): string {
  const presentation = event.kind ? ACTIVITY_KIND[event.kind] : undefined
  let reason = event.reason ?? ''

  // COMP-649: Translate specific reminder types and decision identifiers (reasons) so the
  // audit log remains human-readable (e.g. "Decision verified: Terms & conditions signed").
  if (event.kind?.startsWith('decision-') && reason) {
    const key = `onboarding.evaluation.decision.${reason}`
    const translated = t(key)
    if (translated !== key) {
      reason = translated
    }
  } else if (event.kind === 'reminder-sent' && reason) {
    const key = `details.activity.reminderType.${reason}`
    const translated = t(key)
    if (translated !== key) {
      reason = translated
    }
  }

  const params =
    event.kind === 'document-viewed'
      ? { fileName: event.fileName ?? '', count: event.readCount ?? 0 }
      : event.fileName
        ? { fileName: event.fileName }
        : undefined
  const kindLabel = t(presentation?.key ?? 'details.activity.kind.unknown', params)
  const label =
    presentation?.withReason && reason.trim()
      ? t('details.activity.withReason', { label: kindLabel, reason })
      : kindLabel
  return event.overrideReason
    ? t('details.activity.overridden', { label, overrideReason: event.overrideReason })
    : label
}

/** `event`'s feed-dot class, falling back to the neutral dot for an unrecognised kind. */
export function activityDot(event: Pick<OnboardingActivity, 'kind'>): string {
  return (event.kind ? ACTIVITY_KIND[event.kind]?.dot : undefined) ?? 'bg-line-strong'
}

/**
 * The reason the admin gave with an assessment (verify, reject, approve, expire), shown under its event; undefined
 * when none, or when it is the override reason the event's label already states.
 */
export function activityVerdictReason(
  t: (key: string, params?: Record<string, unknown>) => string,
  event: Pick<OnboardingActivity, 'verdictReason' | 'overrideReason'>,
): string | undefined {
  if (event.verdictReason === event.overrideReason) return undefined
  return event.verdictReason ? t('details.activity.verdictReason', { reason: event.verdictReason }) : undefined
}
