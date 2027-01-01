import type { AttributeRequirement, CheckResult, Evaluation } from '@/data'
import { isNotGood, redChecks, unoverridableApprovalBlocks, visibleDecisionChecks } from '@/lib/checkSeverityRules'

/**
 * COMP-776: the pure decision-review rules `DecisionPanel.vue` reads, extracted so they are testable through one
 * plain-function interface (`evaluateReview`) rather than only reachable by mounting the component. No I/O, no
 * Vue reactivity, no i18n: `DecisionPanel.vue` still owns rendering the `t()`/`te()`-resolved copy over the raw
 * `CheckResult`s this module hands back.
 */

export type ReviewAnswer = 'yes' | 'no'
export type ReviewState = 'pending' | ReviewAnswer

/** The admin's stored Yes/No answers, keyed by decision id — the same shape `DecisionPanel.vue`'s own `answers` ref holds. */
export type ReviewAnswers = Record<string, ReviewAnswer | undefined>

export interface DecisionReview {
  readonly id: string
  readonly decision: AttributeRequirement
  readonly reviewState: ReviewState
  /** Not-good checks to warn about when this row is answered Yes (COMP-529); empty otherwise, and empty once the
   *  answer stops being Yes. */
  readonly redWarnings: CheckResult[]
  /** Whether an Approve/Reject overrides this decision: its `suggestedRollup` is stated and not `GREEN` (COMP-682). */
  readonly overridden: boolean
  /** This decision's own not-good evidence, in evidence order — the specific checks being overridden. Empty when
   *  `overridden` is `false`. */
  readonly negativeEvidence: CheckResult[]
}

export interface ReviewEvaluation {
  readonly decisions: DecisionReview[]
  /** The checks that hard-block approval (COMP-678), in payload order. */
  readonly approveBlockers: CheckResult[]
}

/** The stored `validationStatus` read as a review answer; anything but a verdict is unanswered. */
function answerOf(decision: AttributeRequirement): ReviewAnswer | undefined {
  if (decision.validationStatus === 'Verified') return 'yes'
  return decision.validationStatus === 'Rejected' ? 'no' : undefined
}

function checksOf(decision: AttributeRequirement): CheckResult[] {
  return visibleDecisionChecks(decision.checks ?? [])
}

/**
 * Derives every review rule `DecisionPanel.vue` needs from `evaluation` and the admin's current `answers` — the
 * seam this ticket names explicitly. `answers` is read for the review state and the Yes-answer red warning; every
 * other rule (overridden set, negative evidence, approve blockers) depends on `evaluation` alone.
 */
export function evaluateReview(evaluation: Evaluation | undefined, answers: ReviewAnswers): ReviewEvaluation {
  const decisions = evaluation?.attributeRequirements ?? []

  const overriddenDecisions = decisions.filter(
    (decision) => decision.suggestedRollup != null && decision.suggestedRollup !== 'GREEN',
  )
  const overriddenIds = new Set(overriddenDecisions.map((decision) => decision.id))

  const decisionReviews = decisions.map((decision): DecisionReview => {
    const id = decision.id ?? ''
    const checks = checksOf(decision)
    const reviewState: ReviewState = answers[id] ?? answerOf(decision) ?? 'pending'
    const overridden = overriddenIds.has(decision.id)
    return {
      id,
      decision,
      reviewState,
      redWarnings: reviewState === 'yes' ? redChecks(checks) : [],
      overridden,
      negativeEvidence: overridden ? checks.filter(isNotGood) : [],
    }
  })

  return {
    decisions: decisionReviews,
    approveBlockers: unoverridableApprovalBlocks(evaluation?.checks ?? []),
  }
}
