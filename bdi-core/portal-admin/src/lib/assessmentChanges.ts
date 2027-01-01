import type { ChangedNoteProps } from '@/components/ChangedNote.vue'
import type { DataCardRow } from '@/components/DataCard.vue'
import type { AssessmentChange, AssessmentOverride, AssessmentState, CheckResult, Evaluation } from '@/data'
import { checkTone, toneLabelKey } from '@/lib/reviewSteps'

/**
 * What a reassessment found against its baseline: which of it needs a look, and how each row of the register's two
 * cards shows it. Each changed fact marks the row it shows on, with what it was, where that came from and when on
 * hover. The cards are the checks the admin sees, so no change is listed elsewhere.
 */

type Translate = (key: string, named?: Record<string, unknown>) => string

/** The label key of the row a changed fact shows on: a register-extract field, or an identifier. */
const FIELD_LABEL: Readonly<Record<string, string>> = {
  statutoryName: 'details.review.field.statutoryName',
  legalForm: 'details.review.field.legalForm',
  registrationStatus: 'details.review.field.registrationStatus',
  establishmentNumber: 'details.review.field.establishmentNumber',
  address: 'details.review.field.address',
  kbo: 'details.review.minor.kbo',
  euid: 'details.review.minor.euid',
  lei: 'details.review.minor.lei',
  vat: 'details.review.minor.vat',
}
const IDENTIFIER_FIELDS: readonly string[] = ['kbo', 'euid', 'lei', 'vat']

/** The fact a check is about, for a change that names the check alone: its row then carries the mark. */
const CHECK_FIELD: Readonly<Record<string, string>> = {
  'register.active': 'registrationStatus',
  'identifier.kbo.verified': 'kbo',
  'identifier.euid.verified': 'euid',
  'identifier.lei.verified': 'lei',
  'identifier.vat-valid': 'vat',
}

const fieldOf = (change: AssessmentChange) => change.field ?? CHECK_FIELD[change.checkId]

/** The check a change belongs to, as this reassessment found it. */
const checkOf = (evaluation: Evaluation | undefined, checkId: string) =>
  [...(evaluation?.attributeRequirements ?? []).flatMap((requirement) => requirement.checks ?? []), ...(evaluation?.checks ?? [])].find(
    (check) => check.checkId === checkId,
  )

/** The baseline had this check and it no longer applies: nothing of it shows. */
export const isDropped = (evaluation: Evaluation | undefined, changes: readonly AssessmentChange[], checkId: string) => {
  const outcome = checkOf(evaluation, checkId)?.outcome
  return changes.some((change) => change.checkId === checkId && !!change.beforeOutcome) && (!outcome || outcome === 'NOT_APPLICABLE')
}

/** What a finding asks of the admin: its check fails, its document expired or is missing, a value moved, or it got better. */
export type FindingKind = 'failed' | 'expired' | 'missing' | 'changed' | 'improved'

export interface Finding {
  readonly kind: FindingKind
  readonly change: AssessmentChange
}

/**
 * What a change amounts to now. None for a check that no longer applies, one that did not run yet (it has nothing to
 * compare), and one that is new and holds. A list of assessments has no evaluation: the change then says what its check
 * found, and without that only the baseline is known.
 */
function kindOf(change: AssessmentChange, evaluation?: Evaluation): FindingKind | undefined {
  if (change.evidence) return change.evidence.state === 'Expired' ? 'expired' : 'missing'
  const wasGood = change.beforeOutcome !== 'FAILED' && change.beforeOutcome !== 'MISSING'
  const outcome = evaluation ? checkOf(evaluation, change.checkId)?.outcome : change.afterOutcome
  if (evaluation || outcome !== undefined) {
    if (!outcome || outcome === 'NOT_APPLICABLE' || outcome === 'MISSING' || outcome === 'PENDING') return undefined
    // A moved address is not what a struck-off company fails on: only the fact the check is about turns red.
    if (outcome === 'FAILED' && fieldOf(change) === (CHECK_FIELD[change.checkId] ?? change.field)) return 'failed'
  }
  if (change.added) return undefined
  if (!wasGood) return 'improved'
  return 'changed'
}

/** The findings, one per fact: a check's own outcome change says the same as the change on its row. */
export function findingsOf(changes: readonly AssessmentChange[], evaluation?: Evaluation): Finding[] {
  const named = new Set(changes.filter((change) => change.field).map((change) => change.field))
  return changes.flatMap((change) => {
    if (!change.field && !change.evidence && named.has(CHECK_FIELD[change.checkId])) return []
    const kind = kindOf(change, evaluation)
    return kind ? [{ kind, change }] : []
  })
}

/**
 * The checks that fail now and failed at the baseline too: no change, but the admin still has to see them. Not one an
 * admin overrode, nor the register's checks when its extract expired or is missing, which is a finding of its own.
 */
export function standingFailures(
  changes: readonly AssessmentChange[],
  overrides: readonly AssessmentOverride[],
  evaluation?: Evaluation,
): Finding[] {
  const noExtract = changes.some((change) => change.evidence)
  return (evaluation?.attributeRequirements ?? [])
    .flatMap((requirement) => requirement.checks ?? [])
    .filter(({ checkId, outcome }) =>
      !!checkId && outcome === 'FAILED'
      && !changes.some((change) => change.checkId === checkId)
      && !overrides.some((override) => override.checkId === checkId)
      && !(noExtract && checkId.startsWith('register.')))
    .map(({ checkId }) => ({ kind: 'failed', change: { checkId: checkId!, source: '', fetchedAt: '' } }))
}

/** The label key of an undecided reassessment's state: an answered question says so, as the admin's turn has come. */
export const assessmentStateKey = (state: AssessmentState, answered: boolean) =>
  `assessment.state.${state === 'InfoRequested' && answered ? 'InfoAnswered' : state}`

/** The findings the admin has to look at: all but what got better. */
export const needsLook = (findings: readonly Finding[]) => findings.filter((finding) => finding.kind !== 'improved')

/** How many changes a reassessment reports: what needs a look, or, when nothing does, what got better. */
export function changeCount(changes: readonly AssessmentChange[], evaluation?: Evaluation): number {
  const findings = findingsOf(changes, evaluation)
  return needsLook(findings).length || findings.length
}

/** The findings by name, inside a sentence: "adres en LEI". German keeps its capitals; an abbreviation always does. */
export function findingNames(
  t: Translate,
  locale: string,
  findings: readonly Finding[],
  checkName: (checkId: string) => string,
): string {
  const names = findings.map(({ change }) => {
    const field = fieldOf(change)
    const label = change.evidence
      ? t(`evidence.type.${change.evidence.type}`)
      : field && FIELD_LABEL[field]
        ? t(FIELD_LABEL[field])
        : checkName(change.checkId)
    return locale.startsWith('de') || !/^\p{Lu}\p{Ll}/u.test(label) ? label : label.charAt(0).toLocaleLowerCase(locale) + label.slice(1)
  })
  return new Intl.ListFormat(locale, { type: 'conjunction' }).format(new Set(names))
}

/** What a change was before, worded as its row words it now: the old value, or the identifier's old pill. */
function previousOf(t: Translate, change: AssessmentChange): string {
  if (change.before) return change.before
  const tone = checkTone({ outcome: change.beforeOutcome ?? undefined } as CheckResult)
  if (IDENTIFIER_FIELDS.includes(fieldOf(change) ?? '')) {
    const state = tone === 'good' ? 'verified' : tone === 'rejected' ? 'invalid' : 'pending'
    return t(`details.review.identifier.state.${state}`)
  }
  return t(toneLabelKey(tone))
}

/** The mark of a finding on its value; none for a check that is new, which has nothing it was. */
export function changeNote(t: Translate, date: (iso: string) => string, { kind, change }: Finding): ChangedNoteProps | undefined {
  if (change.added) return undefined
  return {
    previous: previousOf(t, change),
    source: change.source,
    date: date(change.fetchedAt),
    tone: kind === 'failed' ? 'rejected' : kind === 'improved' ? 'improved' : undefined,
  }
}

/** Who overrode a check earlier, and why, for the hover of its value. */
export const overrideLine = (t: Translate, override: AssessmentOverride) =>
  t('assessment.override', { by: override.by, reason: override.reason })

/** Rows with what the reassessment has to say on them: the change on the value, "New" on a new check, a standing override. */
export function withChanges<T>(
  t: Translate,
  date: (iso: string) => string,
  rows: DataCardRow<T>[],
  { changes, overrides }: { changes: readonly AssessmentChange[]; overrides: readonly AssessmentOverride[] },
  evaluation?: Evaluation,
): DataCardRow<T>[] {
  const labelOf = (field: string | null | undefined) => (field && FIELD_LABEL[field] ? t(FIELD_LABEL[field]) : undefined)
  const findings = findingsOf(changes, evaluation).filter(({ change }) => !change.evidence)
  return rows.map((row) => {
    const finding = findings.find(({ change }) => labelOf(fieldOf(change)) === row.label)
    const added = changes.some((change) => change.added && labelOf(fieldOf(change)) === row.label)
    const override = overrides.find((candidate) => labelOf(CHECK_FIELD[candidate.checkId]) === row.label)
    const changed = finding && changeNote(t, date, finding)
    const change = changed || override ? { ...changed, ...(override ? { override: overrideLine(t, override) } : {}) } : undefined
    if (!change && !added) return row
    return {
      ...row,
      ...(change ? { change } : {}),
      ...(added ? { tag: t('assessment.new') } : {}),
    }
  })
}
