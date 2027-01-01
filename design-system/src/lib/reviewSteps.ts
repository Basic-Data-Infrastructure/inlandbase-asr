import type { AttributeRequirement, CheckResult, Evaluation } from '@/data'

/**
 * The three-step review on Request details: the evaluation's acceptance decisions, read as Organisation → Contact
 * person's identity → Signing authority, each with one status from a single vocabulary that the steps and the
 * documents share. The header's chip is the request's own status, not a summary of the steps: a declined step does
 * not decline the request until the administrator decides it in the bar. Pure, so the rules below can be pinned without mounting the screen.
 *
 * Steps 2 and 3 stay locked until step 1 is good: without an active, registered company the rest has no value.
 */

/** Good · To review · Waiting for applicant · Locked · Rejected — the one status set of the review. */
import type { ReviewTone } from '@/lib/reviewTone'
export { toneLabelKey, type ReviewTone } from '@/lib/reviewTone'

export type StepNumber = 1 | 2 | 3

/** An administrator's answer on a step or a check, as its box shows it. */
export type Verdict = 'accepted' | 'rejected'

/**
 * The organisation's decision. A country with an evaluator of its own asks for a valid registered company; every other
 * country falls back to the service's default evaluator, whose one decision is that the registration is confirmed.
 */
export const COMPANY_DECISION_IDS: readonly string[] = ['valid-registered-company', 'registration-confirmed']
export const CONTACT_DECISION_ID = 'contact-person-identity'
export const SIGNING_DECISION_ID = 'terms-and-conditions-accepted'

/** Each step's decisions, in step order. A decision the response adds beyond these is not a step of this review. */
const STEP_DECISIONS: readonly (readonly [StepNumber, readonly string[]])[] = [
  [1, COMPANY_DECISION_IDS],
  [2, [CONTACT_DECISION_ID]],
  [3, [SIGNING_DECISION_ID]],
]

/** Checks the register settles in passing: shown on one small line under step 1, not as rows of their own. */
export const MINOR_CHECK_IDS: readonly string[] = [
  'identifier.kbo.verified',
  'identifier.euid.verified',
  'identifier.lei.verified',
  'identifier.vat-valid',
  'register.no-blocked-writes',
]

/**
 * Checks folded into the "Active in the business register" row while they hold: the register checks, and the checks
 * that already blocked submit, so they always hold by the time a request is reviewed. One that does not hold gets a
 * row of its own, so a problem is never hidden inside a green row.
 */
const FOLDED_WHEN_GOOD: readonly string[] = [
  'register.entry-present',
  'identifier.present',
  'identifier.alias-scheme',
  'address.line1-present',
]

/**
 * The service's name comparison, which the review never shows: the legal name comes from the register and cannot be
 * changed, and the trading name is free text, so there is nothing to compare.
 */
export const NAME_CHECK_ID = 'register.name-match'

/**
 * Checks the review does not show: the name comparison, the signing sub-checks the composed `terms.signatory-authorized` already answers
 * for, and the signature under the terms. The applicant scrolls, ticks and signs; there is nothing for an
 * administrator to judge on the signature, and "Terms signed" already shows who signed which version, when.
 */
const HIDDEN_CHECK_IDS: readonly string[] = [
  NAME_CHECK_ID,
  // Shown on its own card above the steps, never a row of step 1: it warns and holds nothing back (see participantCheck).
  'identifier.available',
  'terms.signatory-authorized.eherkenning',
  'terms.signatory-authorized.mandate',
  'terms.signature-accepted',
]

/**
 * Checks an administrator answers with Accept / Reject on the row itself, by judgement. The default evaluator's
 * register question is one: no register can be queried for its countries, so the administrator answers it.
 */
export const JUDGED_CHECK_IDS: readonly string[] = ['terms.signatory-authorized', 'register.manual-judgement', 'identity.signatory-verified']

/**
 * A company check the review shows under the contact person's step, where it belongs to the reader: whether a matched
 * eHerkenning or a mandate is on file. The service groups it under the company decision and the contact-person
 * decision has no checks, as the administrator answers that step as a whole.
 */
const SHOWN_UNDER_CONTACT: readonly string[] = ['verification.on-file']

/** The check answered by a verdict on the signature evidence rather than by a judgement. */
export const SIGNATURE_CHECK_ID = 'terms.signature-accepted'

/**
 * The check answered by a verdict on the identifier itself. Where no register can be queried (Germany) the EUID's
 * verification blocks approval, so it is a row of step 1 rather than a line under it.
 */
export const IDENTIFIER_CHECK_ID = 'identifier.euid.verified'

/**
 * The review's own title for a check, wherever the check is named: its row in a step, and the approve dialog's list of
 * what is approved past. A title names what should hold, also when it does not (coding standards §9.2): the mark says
 * it failed. A check with no title here is named by its message.
 */
export const CHECK_TITLE_KEY: Readonly<Record<string, string>> = {
  'register.active': 'details.review.check.registerActive.title',
  'register.manual-judgement': 'details.review.check.registerManual.title',
  [IDENTIFIER_CHECK_ID]: 'details.review.check.registerManual.title',
  'identifier.available': 'details.review.check.notYetParticipant.title',
  'contact.email-confirmed': 'details.review.check.emailConfirmed.title',
  'verification.on-file': 'details.review.check.contactIdentity.title',
  'identity.signatory-verified': 'details.review.check.signatoryIdentity.title',
  'terms.signed': 'details.review.check.termsSigned.title',
  [SIGNATURE_CHECK_ID]: 'details.review.check.signatureAccepted.title',
  'terms.signatory-authorized': 'details.review.check.signatoryAuthorised.title',
}

/** Whether a check stops approval: a supplementary one that does is a row of its own, never a minor line. */
const blocksApproval = (check: CheckResult) => check.acceptObs === 'BLOCKS' || check.acceptObs === 'BLOCKS_TECHNICAL'

/**
 * A failed check that only warns: the system's own finding (not an administrator's answer) on a check the approval
 * rules mark ADVISORY. The reviewer weighs it rather than the screen
 * refusing it. An administrator's own rejection, of a judged check, the signature or an identifier, stays a rejection.
 */
function warnsOnly(check: CheckResult): boolean {
  const id = check.checkId ?? ''
  const answeredByAdmin =
    JUDGED_CHECK_IDS.includes(id) || id === SIGNATURE_CHECK_ID || /^identifier\..+\.verified$/.test(id)
  // A deregistered company cannot join, whatever the service's severity says: the register's own answer rejects
  // step 1 and holds its Accept back, rather than asking the administrator.
  const deregistered = id === 'register.active'
  return check.acceptObs === 'ADVISORY' && !answeredByAdmin && !deregistered
}

export function checkTone(check: CheckResult): ReviewTone {
  switch (check.outcome) {
    case 'SATISFIED':
    case 'NOT_APPLICABLE':
      return 'good'
    case 'MISSING':
      return 'waiting'
    case 'FAILED':
      return warnsOnly(check) ? 'toReview' : 'rejected'
    default:
      return 'toReview'
  }
}

/** Whether the administrator answers this check on its own row, rather than the register or the applicant. */
export function isAnsweredOnRow(check: CheckResult): boolean {
  return (
    check.checkId === SIGNATURE_CHECK_ID ||
    JUDGED_CHECK_IDS.includes(check.checkId ?? '') ||
    (check.checkId === IDENTIFIER_CHECK_ID && blocksApproval(check))
  )
}

export interface ReviewStep {
  /** Which of the three steps this is: it names the step. */
  readonly number: StepNumber
  /** Where it stands on screen: a country without a contact-person step shows 1, 2 for organisation and signing. */
  readonly position: number
  readonly decision: AttributeRequirement
  readonly tone: ReviewTone
  /** The rows of the step, in the order the design reads them. */
  readonly checks: readonly CheckResult[]
  /** Step 1 only: the identifiers the register settles in passing. */
  readonly minor: readonly CheckResult[]
  /** Every check of the step holds, so the step can be marked good without an override. */
  readonly allChecksGood: boolean
  /** Every check holds or only warns, so an administrator may accept the step after weighing the warnings. */
  readonly acceptable: boolean
  /** The step is good although not every check holds: an administrator set it good by hand. */
  readonly overridden: boolean
}

export interface ReviewProgress {
  readonly steps: readonly ReviewStep[]
  readonly complete: boolean
}

/** Step 1 reads the register first. */
const STEP1_ORDER: readonly string[] = [
  'register.active',
  'identifier.euid.verified',
  'register.entry-present',
]

function stepChecks(number: StepNumber, checks: readonly CheckResult[]): { rows: CheckResult[]; minor: CheckResult[] } {
  const shown = checks.filter((check) => !HIDDEN_CHECK_IDS.includes(check.checkId ?? ''))
  if (number !== 1) return { rows: shown, minor: [] }
  const isMinor = (check: CheckResult) => MINOR_CHECK_IDS.includes(check.checkId ?? '') && !blocksApproval(check)
  const minor = shown.filter(isMinor)
  const rows = shown
    .filter((check) => !isMinor(check))
    // Folded while they hold, and while the register has not answered yet: the active row already says that, once.
    .filter(
      (check) =>
        !(FOLDED_WHEN_GOOD.includes(check.checkId ?? '') && (checkTone(check) === 'good' || check.outcome === 'PENDING')),
    )
    .filter((check) => check.outcome !== 'NOT_APPLICABLE')
  const rank = (check: CheckResult) => {
    const index = STEP1_ORDER.indexOf(check.checkId ?? '')
    return index === -1 ? STEP1_ORDER.length : index
  }
  return { rows: [...rows].sort((a, b) => rank(a) - rank(b)), minor }
}

function ownTone(decision: AttributeRequirement, rows: readonly CheckResult[], minor: readonly CheckResult[]): ReviewTone {
  if (decision.validationStatus === 'Verified') return 'good'
  if (decision.validationStatus === 'Rejected') return 'rejected'
  const tones = [...rows, ...minor].map(checkTone)
  if (tones.includes('rejected')) return 'rejected'
  if (tones.includes('waiting')) return 'waiting'
  return 'toReview'
}

/** The review's steps and its overall status, read from the evaluation. Empty when it publishes no decisions. */
export function reviewProgress(evaluation: Evaluation | undefined): ReviewProgress {
  const decisions = evaluation?.attributeRequirements ?? []
  const contactStep = decisions.some((decision) => decision.id === CONTACT_DECISION_ID)
  const underContact = (check: CheckResult) => SHOWN_UNDER_CONTACT.includes(check.checkId ?? '')
  const companyChecks = decisions.find((decision) => COMPANY_DECISION_IDS.includes(decision.id ?? ''))?.checks ?? []
  /** A step's own checks, with the contact person's company check moved to the contact step where there is one. */
  const checksOf = (number: StepNumber, decision: AttributeRequirement): readonly CheckResult[] => {
    const own = decision.checks ?? []
    if (!contactStep) return own
    if (number === 1) return own.filter((check) => !underContact(check))
    if (number === 2) return [...own, ...companyChecks.filter(underContact)]
    return own
  }
  const steps: ReviewStep[] = []
  STEP_DECISIONS.forEach(([number, decisionIds]) => {
    const decision = decisions.find((candidate) => decisionIds.includes(candidate.id ?? ''))
    if (!decision) return
    const { rows, minor } = stepChecks(number, checksOf(number, decision))
    // A step is weighed on its own decision's checks, as the service advises it: a check only shown under another step
    // informs the reader there and holds nothing back. The contact step has none, so the administrator may always
    // answer it, with her reason.
    const weighed = stepChecks(number, decision.checks ?? [])
    // The minor line holds only supplementary checks that do not block approval: one still open has no action of its
    // own, so it must not lock the review. A blocking one is a row, and counts.
    const allChecksGood = weighed.rows.every((check) => checkTone(check) === 'good')
    const acceptable = weighed.rows.every(
      (check) => checkTone(check) === 'good' || (check.outcome === 'FAILED' && warnsOnly(check)),
    )
    const own = ownTone(decision, weighed.rows, weighed.minor)
    const firstGood = steps[0]?.tone === 'good'
    // A step already good (eHerkenning settles steps 2 and 3 by itself) stays good while step 1 is still open.
    const tone: ReviewTone = number > 1 && !firstGood && own !== 'good' ? 'locked' : own
    steps.push({
      number,
      position: steps.length + 1,
      decision,
      tone,
      checks: rows,
      minor,
      allChecksGood,
      acceptable,
      overridden: own === 'good' && !allChecksGood,
    })
  })
  // Complete only when every decision supplied by the evaluation is accepted.
  const complete = steps.length > 0 && steps.every((step) => step.tone === 'good')
  return { steps, complete }
}

/**
 * "Is the applicant already a participant?", shown on its own card above the steps. It never blocks: a request may
 * still go ahead, say when the old registration is wrong, so a taken number only warns. Undefined when the evaluation
 * carries no such check.
 */
export function participantCheck(evaluation: Evaluation | undefined): { readonly taken: boolean } | undefined {
  const check = (evaluation?.attributeRequirements ?? [])
    .flatMap((decision) => decision.checks ?? [])
    .find((candidate) => candidate.checkId === 'identifier.available')
  if (!check || check.outcome === 'NOT_APPLICABLE' || check.outcome === 'PENDING') return undefined
  return { taken: check.outcome === 'FAILED' }
}

/**
 * Whether accepting `checkId` leaves every other check of its step holding, so the step turns good with the same
 * click. A step whose one open question is a row of its own (the signing check, Germany's EUID, France's register
 * check) is answered by that row.
 */
export function acceptCompletesStep(step: ReviewStep, checkId: string): boolean {
  return [...step.checks, ...step.minor]
    .filter((check) => check.checkId !== checkId)
    .every((check) => checkTone(check) === 'good')
}

/** What the decision bar offers: Reject always; Approve and Send back by how far the review got. */
export interface DecisionOptions {
  readonly approve: boolean
  readonly sendBack: boolean
}

/** Whether anything in the step is rejected: the step itself, or one of its checks. */
function holdsRejection(step: ReviewStep): boolean {
  return (
    step.tone === 'rejected' ||
    step.decision.validationStatus === 'Rejected' ||
    [...step.checks, ...step.minor].some((check) => checkTone(check) === 'rejected')
  )
}

/**
 * The steps drive the decision; there is no approving past an open or rejected check. Every check accepted: Approve
 * or Reject, nothing left to ask the applicant. Any check rejected: Reject or Send back for more information. Still
 * open checks: Reject or Send back, Approve waits.
 */
export function decisionOptions(progress: ReviewProgress): DecisionOptions {
  const rejected = progress.steps.some(holdsRejection)
  if (progress.complete && !rejected) return { approve: true, sendBack: false }
  return { approve: false, sendBack: true }
}
