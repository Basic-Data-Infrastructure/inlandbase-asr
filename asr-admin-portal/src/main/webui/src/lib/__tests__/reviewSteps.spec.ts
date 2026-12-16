import { describe, expect, it } from 'vitest'

import * as wire from '@/data/mock/wire'
import type { AttributeRequirement, CheckResult, Evaluation } from '@/data'
import { acceptCompletesStep, checkTone, decisionOptions, participantCheck, reviewProgress } from '@/lib/reviewSteps'

const check = (checkId: string, outcome: CheckResult['outcome']): CheckResult => wire.checkResult({ checkId, outcome, submitObs: 'ADVISORY', acceptObs: 'ADVISORY', defaultMessage: checkId })

const decision = (
  id: string,
  checks: CheckResult[],
  validationStatus: AttributeRequirement['validationStatus'] = 'Pending',
): AttributeRequirement => wire.attributeRequirement({ id, checks, validationStatus, labelKey: id, defaultLabel: id })

function evaluation(...decisions: AttributeRequirement[]): Evaluation {
  return { attributeRequirements: decisions, rollup: 'WAITING', checks: decisions.flatMap((item) => item.checks) }
}

const company = (status: AttributeRequirement['validationStatus'] = 'Pending', active: CheckResult['outcome'] = 'SATISFIED') =>
  decision(
    'valid-registered-company',
    [
      check('register.entry-present', 'SATISFIED'),
      check('register.active', active),
      check('register.name-match', 'SATISFIED'),
      check('identifier.available', 'SATISFIED'),
      check('identifier.lei.verified', 'NOT_APPLICABLE'),
    ],
    status,
  )
const contact = (status: AttributeRequirement['validationStatus'] = 'Pending') =>
  decision(
    'contact-person-identity',
    [],
    status,
  )
const signing = (status: AttributeRequirement['validationStatus'] = 'Pending') =>
  decision('terms-and-conditions-accepted', [check('terms.signed', 'SATISFIED'), check('terms.signatory-authorized', 'MISSING')], status)

describe('reviewProgress', () => {
  it('locks steps 2 and 3 until the organisation step is good', () => {
    const progress = reviewProgress(evaluation(company(), contact(), signing()))
    expect(progress.steps.map((step) => step.tone)).toEqual(['toReview', 'locked', 'locked'])
  })

  it('never turns step 1 good by itself, even when every check holds', () => {
    const [step1] = reviewProgress(evaluation(company(), contact(), signing())).steps
    expect(step1!.allChecksGood).toBe(true)
    expect(step1!.tone).toBe('toReview')
  })

  it('lets an advisory identifier still open pass step 1, but not one that blocks approval', () => {
    const withMinor = (acceptObs: CheckResult['acceptObs']) =>
      decision('valid-registered-company', [
        check('register.active', 'SATISFIED'),
        check('identifier.available', 'SATISFIED'),
        { ...check('identifier.lei.verified', 'PENDING'), acceptObs },
      ])
    expect(reviewProgress(evaluation(withMinor('ADVISORY'))).steps[0]!.allChecksGood).toBe(true)
    expect(reviewProgress(evaluation(withMinor('BLOCKS'))).steps[0]!.allChecksGood).toBe(false)
  })

  it('numbers a country without a contact-person step 1, 2, and completes it on those two', () => {
    const progress = reviewProgress(evaluation(company('Verified'), signing('Verified')))
    expect(progress.steps.map((step) => [step.number, step.position])).toEqual([
      [1, 1],
      [3, 2],
    ])
    expect(progress.complete).toBe(true)
  })

  it("makes a blocking EUID verification a row of step 1, answered there", () => {
    const german = decision('valid-registered-company', [
      check('identifier.available', 'SATISFIED'),
      { ...check('identifier.euid.verified', 'PENDING'), acceptObs: 'BLOCKS' },
    ])
    const [step1] = reviewProgress(evaluation(german)).steps
    expect(step1!.checks.map((row) => row.checkId)).toContain('identifier.euid.verified')
    expect(step1!.minor).toEqual([])
    expect(step1!.allChecksGood).toBe(false)
  })

  it('keeps 2 and 3 locked when the company is not active', () => {
    const progress = reviewProgress(evaluation(company('Pending', 'FAILED'), contact(), signing()))
    expect(progress.steps.map((step) => step.tone)).toEqual(['rejected', 'locked', 'locked'])
  })

  it("reads the default evaluator's one decision as step 1, so a country without its own checks can be approved", () => {
    const floor = (status: AttributeRequirement['validationStatus']) =>
      decision(
        'registration-confirmed',
        [check('identifier.available', 'SATISFIED'), { ...check('register.manual-judgement', 'AWAITING_JUDGEMENT'), acceptObs: 'BLOCKS' }],
        status,
      )
    const open = reviewProgress(evaluation(floor('Pending')))
    expect(open.steps.map((step) => [step.number, step.tone])).toEqual([[1, 'toReview']])
    expect(open.steps[0]!.checks.map((row) => row.checkId)).toContain('register.manual-judgement')
    expect(reviewProgress(evaluation(floor('Verified'))).complete).toBe(true)
  })

  it('reads a missing signatory proof as waiting for the applicant', () => {
    const progress = reviewProgress(evaluation(company('Verified'), contact(), signing()))
    expect(progress.steps.map((step) => step.tone)).toEqual(['good', 'toReview', 'waiting'])
  })

  it('folds the register checks into the active row while they hold, and moves the identifiers to the minor line', () => {
    const [step1] = reviewProgress(evaluation(company(), contact(), signing())).steps
    // "Not yet a participant" is no row of step 1: it has its own card above the steps.
    expect(step1!.checks.map((row) => row.checkId)).toEqual(['register.active'])
    expect(step1!.minor.map((row) => row.checkId)).toEqual(['identifier.lei.verified'])
  })

  it('reads "already a participant?" apart from the steps, and never holds step 1 back on it', () => {
    expect(participantCheck(evaluation(company(), contact(), signing()))).toEqual({ taken: false })
    expect(participantCheck(undefined)).toBeUndefined()
  })

  it("shows the company's verification-on-file check under the contact step, where the service has no checks", () => {
    const withOnFile = decision('valid-registered-company', [
      check('register.active', 'SATISFIED'),
      check('verification.on-file', 'MISSING'),
    ])
    const steps = reviewProgress(evaluation(withOnFile, contact(), signing())).steps
    expect(steps[0]!.checks.map((row) => row.checkId)).toEqual(['register.active'])
    expect(steps[1]!.checks.map((row) => row.checkId)).toEqual(['verification.on-file'])
    // Shown there, weighed nowhere: the contact step can be answered even with nothing on file.
    expect(steps[1]!.acceptable).toBe(true)
  })

  it('keeps verification-on-file in step 1 for a country without a contact step', () => {
    const withOnFile = decision('valid-registered-company', [check('verification.on-file', 'SATISFIED')])
    const steps = reviewProgress(evaluation(withOnFile, signing())).steps
    expect(steps[0]!.checks.map((row) => row.checkId)).toEqual(['verification.on-file'])
  })

  it('folds the address check while it holds, and gives it a row when it does not', () => {
    const withAddress = (outcome: CheckResult['outcome']) =>
      decision('valid-registered-company', [check('register.active', 'SATISFIED'), check('address.line1-present', outcome)])
    const rows = (outcome: CheckResult['outcome']) =>
      reviewProgress(evaluation(withAddress(outcome), signing())).steps[0]!.checks.map((row) => row.checkId)
    expect(rows('SATISFIED')).toEqual(['register.active'])
    expect(rows('MISSING')).toEqual(['register.active', 'address.line1-present'])
  })

  it('marks a step good by hand as overridden', () => {
    const progress = reviewProgress(evaluation(company('Verified'), contact('Verified'), signing('Verified')))
    expect(progress.complete).toBe(true)
    expect(progress.steps[2]!.overridden).toBe(true)
    expect(progress.steps[0]!.overridden).toBe(false)
  })
})

describe('acceptCompletesStep', () => {
  it('completes a step when its last open row is accepted', () => {
    const steps = reviewProgress(evaluation(company('Verified'), contact(), signing())).steps
    expect(acceptCompletesStep(steps[0]!, 'register.active')).toBe(true)
    expect(acceptCompletesStep(steps[1]!, 'verification.on-file')).toBe(true)
  })

  it('does not complete a step another open check still holds back', () => {
    const step3 = reviewProgress(evaluation(company('Verified'), contact(), signing())).steps[2]!
    expect(acceptCompletesStep(step3, 'terms.signed')).toBe(false)
  })

  it('completes step 1 when no other check needs acceptance', () => {
    const step1 = reviewProgress(evaluation(company(), contact(), signing())).steps[0]!
    expect(acceptCompletesStep(step1, 'register.active')).toBe(true)
  })
})

describe('checkTone on a failed check', () => {
  const failed = (checkId: string, acceptObs: CheckResult['acceptObs']): CheckResult => wire.checkResult({
    checkId,
    defaultMessage: checkId,
    submitObs: 'ADVISORY',
    outcome: 'FAILED',
    acceptObs,
  })

  it('reads as to review, not rejected, when the system found it and the approval rules only warn', () => {
    expect(checkTone(failed('register.name-match', 'ADVISORY'))).toBe('toReview')
    expect(checkTone(failed('register.active', 'ADVISORY'))).toBe('rejected')
  })

  it('keeps step 1 from being accepted while a blocking check fails', () => {
    const notFound = decision('valid-registered-company', [
      { ...check('register.entry-present', 'FAILED'), acceptObs: 'BLOCKS' },
      check('identifier.available', 'SATISFIED'),
    ])
    expect(reviewProgress(evaluation(notFound, contact(), signing())).steps[0]!.acceptable).toBe(false)
  })

  it('stays rejected when the approval rules block on it', () => {
    expect(checkTone(failed('register.entry-present', 'BLOCKS'))).toBe('rejected')
    expect(checkTone(failed('identifier.available', 'BLOCKS_TECHNICAL'))).toBe('rejected')
  })

  it("stays rejected when it is an administrator's own answer, however lightly the rules weigh it", () => {
    expect(checkTone(failed('terms.signatory-authorized', 'ADVISORY'))).toBe('rejected')
    expect(checkTone(failed('identifier.lei.verified', 'ADVISORY'))).toBe('rejected')
  })

  it("never shows the service's name comparison, so a name that differs leaves step 1 all good", () => {
    const nameDiffers = decision('valid-registered-company', [
      check('register.entry-present', 'SATISFIED'),
      check('register.active', 'SATISFIED'),
      { ...check('register.name-match', 'FAILED'), acceptObs: 'ADVISORY' },
      check('identifier.available', 'SATISFIED'),
    ])
    const step1 = reviewProgress(evaluation(nameDiffers, contact(), signing())).steps[0]!
    expect([...step1.checks, ...step1.minor].map((row) => row.checkId)).not.toContain('register.name-match')
    expect(step1.allChecksGood).toBe(true)
  })
})

describe('the signature under the terms', () => {
  it('is not a row of the signing step: there is nothing for an administrator to judge on it', () => {
    const withSignature = decision('terms-and-conditions-accepted', [
      check('terms.signed', 'SATISFIED'),
      check('terms.signature-accepted', 'AWAITING_JUDGEMENT'),
    ])
    const step3 = reviewProgress(evaluation(company('Verified'), contact(), withSignature)).steps[2]!
    expect(step3.checks.map((row) => row.checkId)).toEqual(['terms.signed'])
  })
})

describe('decisionOptions', () => {
  it('offers Approve and no Send back once every step is accepted', () => {
    const accepted = decision('terms-and-conditions-accepted', [check('terms.signed', 'SATISFIED')], 'Verified')
    const progress = reviewProgress(evaluation(company('Verified'), contact('Verified'), accepted))
    expect(decisionOptions(progress)).toEqual({ approve: true, sendBack: false })
  })

  it('offers Send back and no Approve once a check is rejected', () => {
    const progress = reviewProgress(evaluation(company('Rejected'), contact(), signing()))
    expect(decisionOptions(progress)).toEqual({ approve: false, sendBack: true })
  })

  it('offers Send back and no Approve while a check is open: there is no approving past it', () => {
    const progress = reviewProgress(evaluation(company('Verified'), contact(), signing()))
    expect(decisionOptions(progress)).toEqual({ approve: false, sendBack: true })
  })

  it('offers no Approve when a step was accepted but one of its checks stands rejected', () => {
    const refused = decision(
      'terms-and-conditions-accepted',
      [check('terms.signed', 'SATISFIED'), { ...check('terms.signatory-authorized', 'FAILED'), acceptObs: 'BLOCKS' }],
      'Verified',
    )
    const progress = reviewProgress(evaluation(company('Verified'), contact('Verified'), refused))
    expect(decisionOptions(progress)).toEqual({ approve: false, sendBack: true })
  })
})
