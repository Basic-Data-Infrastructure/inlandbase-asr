import { describe, expect, it } from 'vitest'

import type { CheckResult, Evaluation, Rollup } from '@/data'
import { evaluateReview } from '@basic-data-infrastructure/admin-portal/lib/reviewDecision.ts'
import * as wire from '@/data/mock/wire'

/**
 * COMP-776: the review rules `DecisionPanel.vue` reads, proven through the pure `evaluateReview`
 * interface alone — no mounting, no Pinia, no i18n. Mirrors `CtnNlOnboardingEvaluator`'s
 * four-decision NL shape, the same fixture pattern `DecisionPanel.spec.ts` already used,
 * kept local to this file rather than shared: a pure-function fixture module has no reason to also
 * carry mounting/Pinia concerns.
 */
type Group = { id: string; defaultLabel: string; suggestedRollup?: Rollup; checkIds: string[] }

function evaluation(rollup: Rollup, checks: CheckResult[], groups: Group[]): Evaluation {
  return {
    rollup,
    checks,
    attributeRequirements: groups.map((group) => wire.attributeRequirement({
      id: group.id,
      labelKey: `onboarding.evaluation.decision.${group.id}`,
      defaultLabel: group.defaultLabel,
      suggestedRollup: group.suggestedRollup ?? null,
      checks: group.checkIds
        .map((checkId) => checks.find((check) => check.checkId === checkId))
        .filter((check): check is CheckResult => check !== undefined),
    })),
  }
}

const NL_CHECKS: CheckResult[] = [
  wire.checkResult({
    checkId: 'registry.identifier',
    outcome: 'SATISFIED',
    submitObs: 'ADVISORY',
    acceptObs: 'BLOCKS',
    overridableAtApproval: true,
    defaultMessage: 'Business registration number is present',
  }),
  wire.checkResult({
    checkId: 'identifier.verified',
    outcome: 'MISSING',
    submitObs: 'ADVISORY',
    acceptObs: 'BLOCKS',
    overridableAtApproval: true,
    defaultMessage: 'Registration number is verified',
  }),
  wire.checkResult({
    checkId: 'identifier.available',
    outcome: 'FAILED',
    submitObs: 'ADVISORY',
    acceptObs: 'BLOCKS_TECHNICAL',
    defaultMessage: 'This company is not yet a participant',
  }),
  wire.checkResult({
    checkId: 'register.active',
    outcome: 'SATISFIED',
    submitObs: 'ADVISORY',
    acceptObs: 'ADVISORY',
    defaultMessage: 'Company is active in the business register',
  }),
  wire.checkResult({
    checkId: 'terms.signed',
    outcome: 'AWAITING_JUDGEMENT',
    submitObs: 'ADVISORY',
    acceptObs: 'ADVISORY',
    defaultMessage: 'Terms and conditions are signed',
  }),
]

const NL_GROUPS: Group[] = [
  {
    id: 'valid-registered-company',
    defaultLabel: 'Company registration is valid',
    suggestedRollup: 'RED',
    checkIds: ['registry.identifier', 'identifier.verified', 'identifier.available', 'register.active'],
  },
  { id: 'contact-person-identity', defaultLabel: 'Identity of the contact person', checkIds: [] },
  {
    id: 'terms-and-conditions-accepted',
    defaultLabel: 'Terms & conditions signed',
    suggestedRollup: 'ATTENTION',
    checkIds: ['terms.signed'],
  },
]

const NL_EVALUATION: Evaluation = evaluation('WAITING', NL_CHECKS, NL_GROUPS)

describe('evaluateReview', () => {
  it('returns no decisions and no blockers for an undefined evaluation', () => {
    const review = evaluateReview(undefined, {})

    expect(review.decisions).toEqual([])
    expect(review.approveBlockers).toEqual([])
  })

  describe('review state', () => {
    it('reads pending for a decision with no stored verdict and no answer', () => {
      const review = evaluateReview(NL_EVALUATION, {})
      const contact = review.decisions.find((d) => d.id === 'contact-person-identity')!

      expect(contact.reviewState).toBe('pending')
    })

    it('reads the stored validationStatus as the review state when no answer overrides it', () => {
      const verified = evaluation('GREEN', NL_CHECKS, NL_GROUPS).attributeRequirements!.map((r) =>
        r.id === 'valid-registered-company' ? { ...r, validationStatus: 'Verified' as const } : r,
      )
      const review = evaluateReview({ ...NL_EVALUATION, attributeRequirements: verified }, {})

      expect(review.decisions.find((d) => d.id === 'valid-registered-company')!.reviewState).toBe('yes')
    })

    it('lets the answers map override the stored validationStatus — the just-clicked, not-yet-refreshed state', () => {
      const review = evaluateReview(NL_EVALUATION, { 'valid-registered-company': 'no' })

      expect(review.decisions.find((d) => d.id === 'valid-registered-company')!.reviewState).toBe('no')
    })
  })

  describe('red warnings', () => {
    it('names the not-good checks once a decision is answered Yes', () => {
      const review = evaluateReview(NL_EVALUATION, { 'valid-registered-company': 'yes' })
      const decision = review.decisions.find((d) => d.id === 'valid-registered-company')!

      // A not-good check whose acceptObs is BLOCKS_TECHNICAL (never overridable) is red;
      // identifier.verified (acceptObs BLOCKS, MISSING) is overridable, so it is not red.
      expect(decision.redWarnings.map((c) => c.checkId)).toEqual(['identifier.available'])
    })

    it('carries no red warning while the decision is unanswered or answered No', () => {
      const pending = evaluateReview(NL_EVALUATION, {})
      const no = evaluateReview(NL_EVALUATION, { 'valid-registered-company': 'no' })

      expect(pending.decisions.find((d) => d.id === 'valid-registered-company')!.redWarnings).toEqual([])
      expect(no.decisions.find((d) => d.id === 'valid-registered-company')!.redWarnings).toEqual([])
    })
  })

  describe('overridden decisions and their negative evidence', () => {
    it('marks a decision overridden exactly when its suggestedRollup is stated and not GREEN', () => {
      const review = evaluateReview(NL_EVALUATION, {})
      const overridden = review.decisions.filter((d) => d.overridden).map((d) => d.id)

      // valid-registered-company: RED. terms-and-conditions-accepted: ATTENTION.
      // contact-person-identity: no suggestion at all (not overridden).
      expect(overridden).toEqual(['valid-registered-company', 'terms-and-conditions-accepted'])
    })

    it('excludes a decision whose suggestion the payload states as an explicit null', () => {
      const withExplicitNull = {
        ...NL_EVALUATION,
        attributeRequirements: NL_EVALUATION.attributeRequirements!.map((entry) =>
          entry.id === 'contact-person-identity' ? { ...entry, suggestedRollup: null } : entry,
        ),
      } as unknown as Evaluation

      const review = evaluateReview(withExplicitNull, {})

      expect(review.decisions.find((d) => d.id === 'contact-person-identity')!.overridden).toBe(false)
    })

    it("names each overridden decision's own not-good evidence, in presentation order", () => {
      const review = evaluateReview(NL_EVALUATION, {})
      const validRegisteredCompany = review.decisions.find((d) => d.id === 'valid-registered-company')!

      expect(validRegisteredCompany.negativeEvidence.map((c) => c.checkId)).toEqual([
        'identifier.available',
        'identifier.verified',
      ])
      // The satisfied evidence of an overridden decision is not negative evidence.
      expect(validRegisteredCompany.negativeEvidence.map((c) => c.checkId)).not.toContain('registry.identifier')
    })

    it('carries no negative evidence for a decision that is not overridden', () => {
      const withGreen = evaluation('GREEN', NL_CHECKS, [
        ...NL_GROUPS,
        { id: 'green-decision', defaultLabel: 'Green decision', suggestedRollup: 'GREEN', checkIds: ['register.active'] },
      ])
      const review = evaluateReview(withGreen, {})
      const greenDec = review.decisions.find((d) => d.id === 'green-decision')!

      expect(greenDec.overridden).toBe(false)
      expect(greenDec.negativeEvidence).toEqual([])
    })
  })

  describe('approveBlockers', () => {
    it('names the checks that hard-block approval, in payload order', () => {
      const review = evaluateReview(NL_EVALUATION, {})

      expect(review.approveBlockers.map((c) => c.checkId)).toEqual(['identifier.available'])
    })

    it('carries no approve blockers once every hard check is satisfied', () => {
      const approvable = {
        ...NL_EVALUATION,
        checks: NL_CHECKS.map((c) => (c.checkId === 'identifier.available' ? { ...c, outcome: 'SATISFIED' as const } : c)),
      }

      const review = evaluateReview(approvable, {})

      expect(review.approveBlockers).toEqual([])
    })
  })

  describe('reconciling approveBlockers with what the panel actually renders', () => {
    it('names a dual-registered BLOCKS check in approveBlockers when it is enforced at submission too', () => {
      const dualRegistered: CheckResult = wire.checkResult({
        checkId: 'terms.signed',
        outcome: 'MISSING',
        submitObs: 'BLOCKS',
        acceptObs: 'BLOCKS',
        defaultMessage: 'Terms and conditions are signed',
      })
      const withDualRegisteredBlocker = evaluation('RED', [...NL_CHECKS, dualRegistered], [
        {
          id: 'terms-and-conditions-accepted',
          defaultLabel: 'Terms & conditions signed',
          checkIds: ['terms.signed'],
        },
      ])

      const review = evaluateReview(withDualRegisteredBlocker, {})

      expect(review.approveBlockers.map((c) => c.checkId)).toContain('terms.signed')
    })
  })

  describe('filtering submit-enforced checks (option A)', () => {
    it('excludes checks enforced at submission time from negative evidence', () => {
      const submitBlockCheck: CheckResult = wire.checkResult({
        checkId: 'identifier.present',
        outcome: 'FAILED',
        submitObs: 'BLOCKS',
        acceptObs: 'BLOCKS_TECHNICAL',
        defaultMessage: 'Business registration number is present',
      })
      const evalWithSubmitCheck = evaluation(
        'WAITING',
        [submitBlockCheck, ...NL_CHECKS],
        [
          {
            id: 'valid-registered-company',
            defaultLabel: 'Company registration is valid',
            suggestedRollup: 'RED',
            checkIds: ['identifier.present', 'identifier.verified', 'identifier.available'],
          },
        ],
      )

      const review = evaluateReview(evalWithSubmitCheck, {})
      const decision = review.decisions.find((d) => d.id === 'valid-registered-company')!

      // identifier.present is a submit-enforced check, but it is also an unoverridable approval blocker here
      // (acceptObs BLOCKS_TECHNICAL, still FAILED) — COMP-1206 reconciled visibleDecisionChecks with
      // unoverridableApprovalBlocks so a check the approve-blocked banner names is never absent from the panel.
      expect(decision.negativeEvidence.map((c) => c.checkId)).toContain('identifier.present')
      expect(decision.negativeEvidence.map((c) => c.checkId)).toEqual([
        'identifier.available',
        'identifier.present',
        'identifier.verified',
      ])
    })

    it('still excludes a submit-enforced check from negative evidence once it stops blocking approval', () => {
      const resolvedSubmitCheck: CheckResult = wire.checkResult({
        checkId: 'identifier.present',
        outcome: 'SATISFIED',
        submitObs: 'BLOCKS',
        acceptObs: 'BLOCKS_TECHNICAL',
        defaultMessage: 'Business registration number is present',
      })
      const evalWithResolvedCheck = evaluation(
        'WAITING',
        [resolvedSubmitCheck, ...NL_CHECKS],
        [
          {
            id: 'valid-registered-company',
            defaultLabel: 'Company registration is valid',
            suggestedRollup: 'RED',
            checkIds: ['identifier.present', 'identifier.verified', 'identifier.available'],
          },
        ],
      )

      const review = evaluateReview(evalWithResolvedCheck, {})
      const decision = review.decisions.find((d) => d.id === 'valid-registered-company')!

      expect(decision.negativeEvidence.map((c) => c.checkId)).not.toContain('identifier.present')
      expect(decision.negativeEvidence.map((c) => c.checkId)).toEqual(['identifier.available', 'identifier.verified'])
    })
  })
})
