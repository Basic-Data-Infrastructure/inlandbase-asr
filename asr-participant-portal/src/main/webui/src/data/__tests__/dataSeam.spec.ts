import { afterEach, describe, expect, it, vi } from 'vitest'

import { onboardingDataSource } from '@/data'
import { mockCtnOnboarding } from '@/data/ctnOnboarding'
import { ConflictError, ValidationError } from '@/data/api'
import type { EnrichmentRun, OnboardingStatus } from '@/data'
import {
  resetMockOnboardingData,
  seedMockAwaitingHolderRequests,
  setMockEnrichmentRun,
  setMockParticipantSummaries,
} from '@/data/mock'
import {
  PARTICIPANT_ID,
  PARTICIPANT_SUMMARIES_MULTI,
  SECOND_PARTICIPANT_ID,
} from '@/data/mock/participantFixtures'

// The canonical onboarding status names (ADR-00004), owned by
// asr-service (OnboardingRequest.Status). The seam and fixtures must use
// these verbatim — never invented labels such as a leftover 'Rejected' or a
// numeric 'reference'.
const CANONICAL_STATUSES: OnboardingStatus[] = [
  'Created',
  'InProgress',
  'SentBack',
  'NeedsReview',
  'Approved',
  'Declined',
  'Cancelled',
  'Archived',
]

// The subset the fixtures actually seed: a NeedsReview pair, a Cancelled row
// and an Archived one among them. Created and InProgress have no fixture row.
const FIXTURE_STATUSES: OnboardingStatus[] = [
  'NeedsReview',
  'SentBack',
  'Approved',
  'Declined',
  'Cancelled',
  'Archived',
]

describe('onboarding data seam (mock implementation)', () => {
  it('lists the onboarding-request fixtures', async () => {
    const requests = await onboardingDataSource.listOnboardingRequests()

    expect(requests.length).toBeGreaterThan(0)
  })

  it('gets a single request by its id', async () => {
    const [first] = await onboardingDataSource.listOnboardingRequests()

    const found = await onboardingDataSource.getOnboardingRequest(first.id!)

    // The list drops each evidence's details, so compare the request itself.
    expect(found).toMatchObject({ id: first.id, status: first.status, legalName: first.legalName, rollup: first.rollup })
  })

  it('returns undefined for an unknown request id', async () => {
    const found = await onboardingDataSource.getOnboardingRequest('00000000-0000-0000-0000-000000000000')

    expect(found).toBeUndefined()
  })

  it('uses only canonical backend status names in every fixture', async () => {
    const requests = await onboardingDataSource.listOnboardingRequests()

    for (const request of requests) {
      expect(CANONICAL_STATUSES).toContain(request.status)
    }
  })

  it('covers the four post-submission statuses the fixtures seed', async () => {
    const requests = await onboardingDataSource.listOnboardingRequests()

    const statuses = new Set(requests.map((request) => request.status))

    expect(statuses).toEqual(new Set(FIXTURE_STATUSES))
  })
})

describe('onboarding data seam — admin identifier verify/reject', () => {
  afterEach(() => resetMockOnboardingData())

  // The NL fixture's LEI, still Pending: its verdict is what identifier.lei.verified reads.
  const NL_REQUEST_ID = '11111111-1111-1111-1111-111111111111'
  const LEI_IDENTIFIER_ID = 'aaaa1111-0000-0000-0000-000000000002'
  const leiVerifiedOutcome = async () =>
    (await onboardingDataSource.getEvaluation(NL_REQUEST_ID))!.checks!.find(
      (check) => check.checkId === 'identifier.lei.verified',
    )!.outcome

  it('verifying an identifier writes Verified, and a re-read of the evaluation reports its scheme check SATISFIED', async () => {
    expect(await leiVerifiedOutcome()).toBe('PENDING')

    await onboardingDataSource.verifyIdentifier(NL_REQUEST_ID, LEI_IDENTIFIER_ID, 'Number matches the register')

    const reread = await onboardingDataSource.getOnboardingRequest(NL_REQUEST_ID)
    expect(reread!.identifiers!.find((i) => i.id === LEI_IDENTIFIER_ID)!.validationStatus).toBe(
      'Verified',
    )
    expect(await leiVerifiedOutcome()).toBe('SATISFIED')
  })

  it('rejecting an identifier writes Rejected, and a re-read of the evaluation reports its scheme check FAILED', async () => {
    expect(await leiVerifiedOutcome()).toBe('PENDING')

    await onboardingDataSource.rejectIdentifier(NL_REQUEST_ID, LEI_IDENTIFIER_ID, 'Number is not the applicant')

    const reread = await onboardingDataSource.getOnboardingRequest(NL_REQUEST_ID)
    expect(reread!.identifiers!.find((i) => i.id === LEI_IDENTIFIER_ID)!.validationStatus).toBe(
      'Rejected',
    )
    expect(await leiVerifiedOutcome()).toBe('FAILED')
  })

  it('reads each per-scheme verified check off the identifiers under its own scheme only', async () => {
    // The BE fixture carries one Rejected KBO number and no EUID, as IdentifierSchemeVerifiedCheck reads them. Belgium
    // composes no `identifier.kbo.verified` (the valid-registered-company judgement covers the KBO number), so the
    // Rejected KBO number reaches no per-scheme check, and the EUID check reads only its own, absent, scheme.
    const evaluation = await onboardingDataSource.getEvaluation('33333333-3333-3333-3333-333333333333')
    const outcomeOf = (checkId: string) => evaluation!.checks!.find((check) => check.checkId === checkId)?.outcome

    expect(outcomeOf('identifier.kbo.verified')).toBeUndefined()
    expect(outcomeOf('identifier.euid.verified')).toBe('NOT_APPLICABLE')
  })

  it('refuses an identifier verdict with a blank reason and records a given one on the Activity event', async () => {
    const request = (await onboardingDataSource.listOnboardingRequests()).find(
      (candidate) => (candidate.identifiers?.length ?? 0) > 0,
    )!
    const identifierId = request.identifiers![0].id!

    await expect(onboardingDataSource.verifyIdentifier(request.id!, identifierId, '  ')).rejects.toBeInstanceOf(
      ValidationError,
    )
    await onboardingDataSource.verifyIdentifier(request.id!, identifierId, 'Number matches the register')

    const [entry] = await onboardingDataSource.listActivity(request.id!)
    expect(entry.kind).toBe('identifier-verified')
    expect(entry.verdictReason).toBe('Number matches the register')
  })

  it('answering a decision is stored and read back off the evaluation, and the answer is revisable', async () => {
    const request = (await onboardingDataSource.listOnboardingRequests())[0]!
    const answerOf = async (decisionId: string) =>
      (await onboardingDataSource.getEvaluation(request.id!))!.attributeRequirements!.find(
        (decision) => decision.id === decisionId,
      )!.validationStatus

    expect(await answerOf('terms-and-conditions-accepted')).toBe('Pending')

    // The fixture advises against this decision, so the Yes is an override and carries a reason.
    await onboardingDataSource.verifyDecision(request.id!, 'terms-and-conditions-accepted', 'Checked the deed by hand')
    expect(await answerOf('terms-and-conditions-accepted')).toBe('Verified')

    // The change of mind: the same row now carries the other answer.
    await onboardingDataSource.rejectDecision(request.id!, 'terms-and-conditions-accepted', 'Terms are unsigned')
    expect(await answerOf('terms-and-conditions-accepted')).toBe('Rejected')
    // And it answered only the decision named.
    expect(await answerOf('contact-person-identity')).toBe('Pending')
  })

  describe('an answer against the decision advice', () => {
    /** An open request and one of its decisions whose advice is not GREEN, so a Yes on it is an override. */
    async function decisionAdvisedAgainst() {
      for (const request of await onboardingDataSource.listOnboardingRequests()) {
        if (request.status !== 'NeedsReview') continue
        const evaluation = await onboardingDataSource.getEvaluation(request.id!)
        const decision = evaluation?.attributeRequirements?.find(
          (candidate) => candidate.suggestedRollup != null && candidate.suggestedRollup !== 'GREEN',
        )
        if (decision) return { requestId: request.id!, decision }
      }
      throw new Error('the fixtures carry no open request with a decision advised against')
    }

    it('is refused with a blank reason, as the service refuses it', async () => {
      const { requestId, decision } = await decisionAdvisedAgainst()

      await expect(onboardingDataSource.verifyDecision(requestId, decision.id!, '')).rejects.toBeInstanceOf(
        ValidationError,
      )
      await expect(onboardingDataSource.verifyDecision(requestId, decision.id!, '   ')).rejects.toBeInstanceOf(
        ValidationError,
      )
    })

    it('records the override reason and the overridden checks on its activity entry', async () => {
      const { requestId, decision } = await decisionAdvisedAgainst()
      const notGood = decision
        .checks!.filter((check) => check.outcome !== 'SATISFIED' && check.outcome !== 'NOT_APPLICABLE')
        .map((check) => check.checkId)

      await onboardingDataSource.verifyDecision(requestId, decision.id!, 'Checked the deed by hand')

      const [entry] = await onboardingDataSource.listActivity(requestId)
      expect(entry.kind).toBe('decision-verified')
      expect(entry.overrideReason).toBe('Checked the deed by hand')
      expect(entry.overriddenCheckIds).toEqual(notGood)
      expect(notGood).not.toHaveLength(0)
    })

    it('an answer agreeing with the advice records its reason but no override fields', async () => {
      const { requestId, decision } = await decisionAdvisedAgainst()

      await onboardingDataSource.rejectDecision(requestId, decision.id!, 'Agrees with the register')

      const [entry] = await onboardingDataSource.listActivity(requestId)
      expect(entry.kind).toBe('decision-rejected')
      expect(entry.verdictReason).toBe('Agrees with the register')
      expect(entry.overrideReason).toBeNull()
      expect(entry.overriddenCheckIds).toBeNull()
    })
  })

  it('rejects answering a decision the request does not declare', async () => {
    const request = (await onboardingDataSource.listOnboardingRequests())[0]!

    await expect(onboardingDataSource.verifyDecision(request.id!, 'no-such-decision', 'Because')).rejects.toThrow()
  })

  it('rejects answering a decision on a request that is no longer open', async () => {
    const approved = (await onboardingDataSource.listOnboardingRequests()).find(
      (candidate) => candidate.status === 'Approved',
    )!

    await expect(
      onboardingDataSource.verifyDecision(approved.id!, 'terms-and-conditions-accepted', 'Because'),
    ).rejects.toBeInstanceOf(ConflictError)
  })

  it('rejects verifying an unknown identifier', async () => {
    const request = (await onboardingDataSource.listOnboardingRequests())[0]!

    await expect(
      onboardingDataSource.verifyIdentifier(request.id!, '00000000-0000-0000-0000-000000000000', 'Because'),
    ).rejects.toThrow()
  })
})

describe('onboarding data seam — admin judgement on a check the register cannot decide', () => {
  afterEach(() => resetMockOnboardingData())

  it('records a judgement, and a re-read of the evaluation moves the check off AWAITING_JUDGEMENT', async () => {
    // Germany judges signing authority alone; NL composes it from the signing paths.
    const request = (await onboardingDataSource.listOnboardingRequests()).find((row) => row.intakeCountry === 'DE')!
    const checkOf = async () =>
      (await onboardingDataSource.getEvaluation(request.id!))!.checks!.find(
        (check) => check.checkId === 'terms.signatory-authorized',
      )!

    expect((await checkOf()).outcome).toBe('AWAITING_JUDGEMENT')

    const judgement = await onboardingDataSource.recordJudgement(
      request.id!,
      'terms.signatory-authorized',
      'Approved',
      'Confirmed the signatory by phone.',
    )

    expect(judgement.verdict).toBe('Approved')
    expect(judgement.rationale).toBe('Confirmed the signatory by phone.')
    expect((await checkOf()).outcome).toBe('SATISFIED')
  })

  it('a Rejected verdict moves the check to FAILED', async () => {
    const request = (await onboardingDataSource.listOnboardingRequests())[0]!

    await onboardingDataSource.recordJudgement(request.id!, 'terms.signatory-authorized', 'Rejected', 'Not authorised.')

    const evaluation = await onboardingDataSource.getEvaluation(request.id!)
    expect(evaluation!.checks!.find((check) => check.checkId === 'terms.signatory-authorized')!.outcome).toBe('FAILED')
  })

  it('rejects a blank rationale', async () => {
    const request = (await onboardingDataSource.listOnboardingRequests())[0]!

    await expect(
      onboardingDataSource.recordJudgement(request.id!, 'terms.signatory-authorized', 'Approved', '   '),
    ).rejects.toThrow()
  })

  it('refuses a second judgement while one still stands, and expiring it clears the way', async () => {
    const request = (await onboardingDataSource.listOnboardingRequests())[0]!
    await onboardingDataSource.recordJudgement(request.id!, 'terms.signatory-authorized', 'Approved', 'First pass.')

    await expect(
      onboardingDataSource.recordJudgement(request.id!, 'terms.signatory-authorized', 'Rejected', 'Changed my mind.'),
    ).rejects.toBeInstanceOf(ConflictError)

    await onboardingDataSource.expireJudgement(request.id!, 'terms.signatory-authorized', 'Judged in error')

    const second = await onboardingDataSource.recordJudgement(
      request.id!,
      'terms.signatory-authorized',
      'Rejected',
      'Changed my mind.',
    )
    expect(second.verdict).toBe('Rejected')
  })
})

// The stub reimplements org.bdinetwork.asr.onboarding.Evaluation#rollupOf so its
// decisions carry a plausible suggested light. Nothing else pins that copy, so
// these literals are the drift catcher the copy is allowed on: change either
// rule and one of them stops matching.
//
// Each case is keyed by the fixture's own request id (fixtures.ts), not by
// matching on status + identifier validationStatus: a status can
// carry several fixture rows (fixtures.ts seeds four 'Approved' ones), so a
// status-only match silently repoints to whichever row a future reshuffle of
// fixtures.ts happens to put first, defeating the drift catcher without
// either test failing.
const NEEDS_REVIEW_WITH_PENDING_IDENTIFIER_ID = '11111111-1111-1111-1111-111111111111'
const APPROVED_BE_ID = '88888888-8888-8888-8888-888888888888'

describe('onboarding data seam — the stub\'s per-decision suggestedRollup', () => {
  afterEach(() => resetMockOnboardingData())

  async function rollupsOf(requestId: string) {
    const evaluation = await onboardingDataSource.getEvaluation(requestId)
    expect(evaluation).toBeTruthy()
    return Object.fromEntries(
      evaluation!.attributeRequirements!.map((decision) => [decision.id, decision.suggestedRollup]),
    )
  }

  it('states a different light per decision on a request still awaiting its identifier check', async () => {
    // A constant published for every non-empty group cannot produce this
    // spread: one WAITING group, one ATTENTION, and no suggestion at all for
    // the evidence-less one.
    expect(await rollupsOf(NEEDS_REVIEW_WITH_PENDING_IDENTIFIER_ID)).toEqual({
      'valid-registered-company': 'WAITING',
      'contact-person-identity': null,
      'terms-and-conditions-accepted': 'ATTENTION',
    })
  })

  it('greens the decisions whose evidence is all satisfied, and leaves the signatory judgement ATTENTION', async () => {
    expect(await rollupsOf(APPROVED_BE_ID)).toEqual({
      'valid-registered-company': 'GREEN',
      'terms-and-conditions-accepted': 'ATTENTION',
    })
  })

  it('turns a decision GREEN once its own pending check is answered, leaving the others where they were', async () => {
    const request = (await onboardingDataSource.listOnboardingRequests()).find((candidate) =>
      candidate.identifiers?.some((i) => i.validationStatus === 'Pending'),
    )!

    // The register checks read the request's Pending register extract, so they
    // stay PENDING until an enrichNow's lookup answers — enrich first so the LEI
    // check is the one pending check left in play.
    await onboardingDataSource.enrichNow(request.id!)
    const lei = request.identifiers!.find((i) => i.identifierUri?.scheme?.value === 'urn:iso6523:0199')!
    await onboardingDataSource.verifyIdentifier(request.id!, lei.id!, 'Number matches')

    const evaluation = await onboardingDataSource.getEvaluation(request.id!)
    const byId = Object.fromEntries(
      evaluation!.attributeRequirements!.map((decision) => [decision.id, decision.suggestedRollup]),
    )
    expect(byId['valid-registered-company']).toBe('GREEN')
    expect(byId['terms-and-conditions-accepted']).toBe('ATTENTION')
  })
})

// The dev-mode app runs on this seam, so both decision-group shapes — with
// evidence and without — are observed here rather than only against
// handwritten inline fixtures in the screen specs.
describe('onboarding data seam — the decision groups getEvaluation publishes', () => {
  afterEach(() => resetMockOnboardingData())

  async function anyEvaluation() {
    const request = (await onboardingDataSource.listOnboardingRequests())[0]!
    const evaluation = await onboardingDataSource.getEvaluation(request.id!)
    expect(evaluation).toBeTruthy()
    return evaluation!
  }

  it('states a rollup on every decision that has evidence, and more than one distinct value across them', async () => {
    // Selected by the property under test — a request whose evaluation
    // states more than one distinct suggestedRollup across its decisions with
    // evidence — not by taking listOnboardingRequests()[0]: an
    // unnamed first row silently repoints to whatever fixture a reshuffle of
    // fixtures.ts happens to seed first, which could stop exercising the
    // per-decision spread this test exists to pin.
    const requests = await onboardingDataSource.listOnboardingRequests()
    let found: Awaited<ReturnType<typeof onboardingDataSource.getEvaluation>> | undefined
    for (const request of requests) {
      const evaluation = await onboardingDataSource.getEvaluation(request.id!)
      const withEvidence = (evaluation?.attributeRequirements ?? []).filter((decision) => (decision.checks ?? []).length > 0)
      if (
        withEvidence.length > 1 &&
        new Set(withEvidence.map((decision) => decision.suggestedRollup)).size > 1
      ) {
        found = evaluation
        break
      }
    }
    expect(found).toBeTruthy()

    const withEvidence = found!.attributeRequirements!.filter((decision) => (decision.checks ?? []).length > 0)
    expect(withEvidence.length).toBeGreaterThan(1)
    for (const decision of withEvidence) {
      expect(decision.suggestedRollup).toBeTruthy()
    }
    // A projection publishing one constant rollup for every non-empty group
    // would satisfy every assertion above; this is the one it fails.
    expect(new Set(withEvidence.map((decision) => decision.suggestedRollup)).size).toBeGreaterThan(1)
  })

  it('carries a check under its owning decision, and exactly once in the flat checklist', async () => {
    const evaluation = await anyEvaluation()

    const owners = evaluation.attributeRequirements!.filter((decision) =>
      (decision.checks ?? []).some((check) => check.checkId === 'register.active'),
    )
    expect(owners.map((decision) => decision.id)).toEqual(['valid-registered-company'])
    expect(evaluation.checks!.filter((check) => check.checkId === 'register.active')).toHaveLength(1)
  })

  it('keeps an evidence-less decision on the payload, with no checks and no suggestion at all', async () => {
    const evaluation = await anyEvaluation()

    const evidenceless = evaluation.attributeRequirements!.find((decision) => decision.id === 'contact-person-identity')!
    expect(evidenceless).toBeTruthy()
    expect(evidenceless.defaultLabel).toBeTruthy()
    expect(evidenceless.checks).toEqual([])
    expect(evidenceless.suggestedRollup).toBeNull()
  })
})

describe('onboarding data seam — enrichNow / getLatestEnrichmentRun', () => {
  afterEach(() => resetMockOnboardingData())

  it('has never been enriched by default (undefined, mirroring the 404 contract)', async () => {
    const [request] = await onboardingDataSource.listOnboardingRequests()

    const run = await onboardingDataSource.getLatestEnrichmentRun(request.id!)

    expect(run).toBeUndefined()
  })

  it('records a SUCCEEDED run after enrichNow, readable back', async () => {
    const [request] = await onboardingDataSource.listOnboardingRequests()

    await onboardingDataSource.enrichNow(request.id!)

    const run = await onboardingDataSource.getLatestEnrichmentRun(request.id!)
    expect(run?.status).toBe('SUCCEEDED')
    expect(run?.ranAt).toBeTruthy()
  })

  it('rejects enriching an unknown request', () => {
    expect(() => onboardingDataSource.enrichNow('00000000-0000-0000-0000-000000000000')).toThrow()
  })
})

describe('onboarding data seam — check outcomes follow the service\'s rules', () => {
  afterEach(() => resetMockOnboardingData())

  const STUCK_ID = '12121212-1212-4121-8121-121212121212'
  const SENT_BACK_BE_ID = '33333333-3333-3333-3333-333333333333'

  async function checksOf(requestId: string) {
    const evaluation = await onboardingDataSource.getEvaluation(requestId)
    return Object.fromEntries((evaluation?.checks ?? []).map((check) => [check.checkId, check]))
  }

  it('shows the stuck request\'s register checks waiting on a step nobody configured, and the rest not applicable', async () => {
    const checks = await checksOf(STUCK_ID)

    for (const checkId of ['register.entry-present', 'register.name-match', 'register.active']) {
      expect([checkId, checks[checkId]?.outcome, checks[checkId]?.awaitingStep]).toEqual([
        checkId,
        'PENDING',
        'not-configured',
      ])
    }
    // No EUID, LEI or VAT identifier on it, so the service has nothing to judge.
    for (const checkId of ['identifier.euid.verified', 'identifier.lei.verified', 'identifier.vat-valid']) {
      expect([checkId, checks[checkId]?.outcome, checks[checkId]?.awaitingStep]).toEqual([
        checkId,
        'NOT_APPLICABLE',
        null,
      ])
    }
  })

  it('leaves the stuck request\'s register checks pending after an enrichNow, since no lookup is configured', async () => {
    await onboardingDataSource.enrichNow(STUCK_ID)

    expect((await checksOf(STUCK_ID))['register.entry-present']?.outcome).toBe('PENDING')
  })

  it('reads the register entry as pending while no register extract is recorded', async () => {
    expect((await checksOf(SENT_BACK_BE_ID))['register.entry-present']?.outcome).toBe('PENDING')
  })

  it('moves the register checks from pending to satisfied once an enrichNow answers the lookup', async () => {
    const before = await checksOf(NEEDS_REVIEW_WITH_PENDING_IDENTIFIER_ID)
    expect(before['register.entry-present']?.outcome).toBe('PENDING')

    await onboardingDataSource.enrichNow(NEEDS_REVIEW_WITH_PENDING_IDENTIFIER_ID)

    const after = await checksOf(NEEDS_REVIEW_WITH_PENDING_IDENTIFIER_ID)
    expect(after['register.entry-present']?.outcome).toBe('SATISFIED')
    expect(after['register.name-match']?.outcome).toBe('SATISFIED')
  })

  it('reads an approved uploaded register extract as the register entry present', async () => {
    const request = await onboardingDataSource.getMyOnboardingRequest(SENT_BACK_BE_ID)
    const kbo = request!.identifiers!.find((i) => i.identifierUri?.scheme?.value === 'urn:iso6523:0208')!
    const uploaded = await onboardingDataSource.uploadEvidenceDocument(
      SENT_BACK_BE_ID,
      kbo.id!,
      new File(['pdf-bytes'], 'extract.pdf'),
      'register-extract',
    )

    await onboardingDataSource.approveEvidence(SENT_BACK_BE_ID, uploaded.id!, 'Extract matches')

    const checks = await checksOf(SENT_BACK_BE_ID)
    expect(checks['register.entry-present']?.outcome).toBe('SATISFIED')
    // name-match and active read only an automatic extract.
    expect(checks['register.name-match']?.outcome).toBe('PENDING')
  })

  it('reads an uploaded extract recorded after the lookup over the lookup\'s answer', async () => {
    await onboardingDataSource.enrichNow(SENT_BACK_BE_ID)
    expect((await checksOf(SENT_BACK_BE_ID))['register.entry-present']?.outcome).toBe('SATISFIED')
    const request = await onboardingDataSource.getMyOnboardingRequest(SENT_BACK_BE_ID)
    const kbo = request!.identifiers!.find((i) => i.identifierUri?.scheme?.value === 'urn:iso6523:0208')!
    const uploaded = await onboardingDataSource.uploadEvidenceDocument(
      SENT_BACK_BE_ID,
      kbo.id!,
      new File(['pdf-bytes'], 'extract.pdf'),
      'register-extract',
    )
    expect((await checksOf(SENT_BACK_BE_ID))['register.entry-present']?.outcome).toBe('PENDING')

    await onboardingDataSource.rejectEvidence(SENT_BACK_BE_ID, uploaded.id!, 'Not this company')

    expect((await checksOf(SENT_BACK_BE_ID))['register.entry-present']?.outcome).toBe('FAILED')
  })

  it('reads the VAT check as not applicable on every seeded request, none of which carries a VAT number', async () => {
    for (const row of await onboardingDataSource.listOnboardingRequests()) {
      await onboardingDataSource.enrichNow(row.id!)
      const vat = (await checksOf(row.id!))['identifier.vat-valid']
      if (vat) expect(vat.outcome, row.legalName ?? undefined).toBe('NOT_APPLICABLE')
    }
  })
})

describe('onboarding data seam — what each check reads and who may restate it', () => {
  afterEach(() => resetMockOnboardingData())

  const SUBMITTED_NL_ID = '11111111-1111-1111-1111-111111111111'
  const NEEDS_REVIEW_DE_ID = '22222222-2222-2222-2222-222222222222'
  const ADMITTED_OWN_KVK_ID = 'f1f1f1f1-f1f1-4f1f-8f1f-f1f1f1f1f1f1'

  async function checksOf(requestId: string) {
    const evaluation = await onboardingDataSource.getEvaluation(requestId)
    return Object.fromEntries((evaluation?.checks ?? []).map((check) => [check.checkId, check]))
  }

  it('lets the admin restate exactly the checks the service marks restatable', async () => {
    const nl = await checksOf(SUBMITTED_NL_ID)
    const de = await checksOf(NEEDS_REVIEW_DE_ID)
    const restatable = (checks: Record<string, { restatableByAdmin?: boolean }>) =>
      Object.entries(checks)
        .filter(([, check]) => check.restatableByAdmin)
        .map(([checkId]) => checkId)
        .sort()

    expect(restatable(nl)).toEqual([
      'identifier.euid.verified',
      'identifier.lei.verified',
      'identifier.vat-valid',
      'register.active',
      'register.entry-present',
      'register.name-match',
      'terms.signatory-authorized',
      'terms.signatory-authorized.mandate',
      'terms.signature-accepted',
      'terms.signed',
    ])
    expect(de['identifier.euid.verified']?.restatableByAdmin).toBe(true)
    for (const checkId of [
      'identifier.present',
      'identifier.available',
      'identifier.alias-scheme',
      'verification.on-file',
      'terms.signatory-authorized.eherkenning',
    ]) {
      expect([checkId, checkId in nl, nl[checkId]?.restatableByAdmin]).toEqual([checkId, true, false])
    }
  })

  it('declares the evidence each check read, so the evidence modal can show it', async () => {
    const nl = await checksOf(SUBMITTED_NL_ID)
    const de = await checksOf(NEEDS_REVIEW_DE_ID)

    expect(nl['register.entry-present']).toMatchObject({
      evidence: [{ evidenceId: 'eeee1111-0000-0000-0000-000000000001', attestationType: 'present' }],
    })
    expect(nl['verification.on-file']).toMatchObject({
      outcome: 'SATISFIED',
      evidence: [{ evidenceId: 'eeee1111-0000-0000-0000-0000000000e1', attestationType: 'signatory' }],
    })
    expect(de['identifier.euid.verified']).toMatchObject({
      outcome: 'SATISFIED',
      evidence: [{ evidenceId: 'eeee2222-0000-0000-0000-000000000005', support: 'Supported' }],
    })
  })

  it('reads a request with nothing filled in yet the way the service does', async () => {
    const [draft] = seedMockAwaitingHolderRequests(1)
    const checks = await checksOf(draft!.id!)

    expect(checks['identifier.present']?.outcome).toBe('SATISFIED')
    expect(checks['identifier.alias-scheme']?.outcome).toBe('SATISFIED')
    expect(checks['address.line1-present']?.outcome).toBe('MISSING')
    expect(checks['verification.on-file']?.outcome).toBe('MISSING')
    expect(checks['register.no-blocked-writes']?.outcome).toBe('PENDING')
  })

  it('settles NL signing authority from an eHerkenning step-up that shows the signatory represents the company', async () => {
    const nl = await checksOf(SUBMITTED_NL_ID)

    expect(nl['terms.signatory-authorized.eherkenning']).toMatchObject({
      outcome: 'SATISFIED',
      evidence: [{ evidenceId: 'eeee1111-0000-0000-0000-0000000000e1', attestationType: 'signatory' }],
    })
    expect(nl['terms.signatory-authorized.mandate']?.outcome).toBe('NOT_APPLICABLE')
    expect(nl['terms.signatory-authorized']?.outcome).toBe('SATISFIED')
  })

  it('reads the signature checks from the signature itself, not the request\'s status', async () => {
    const nl = await checksOf(SUBMITTED_NL_ID)
    expect([nl['terms.signed']?.outcome, nl['terms.signature-accepted']?.outcome]).toEqual([
      'SATISFIED',
      'AWAITING_JUDGEMENT',
    ])

    const signature = (await onboardingDataSource.getOnboardingRequest(SUBMITTED_NL_ID))!.termsAndConditionsSigned!
      .evidences![0]!
    await onboardingDataSource.rejectEvidence(SUBMITTED_NL_ID, signature.id!, 'Signed by someone else.')

    const after = await checksOf(SUBMITTED_NL_ID)
    expect([after['terms.signed']?.outcome, after['terms.signature-accepted']?.outcome]).toEqual(['MISSING', 'MISSING'])
  })

  it('does not count the request\'s own participant as another holder of its identifier', async () => {
    expect((await checksOf(ADMITTED_OWN_KVK_ID))['identifier.available']?.outcome).toBe('SATISFIED')
  })

  it('fails no-blocked-writes once the latest run blocked a write, and passes it after a clean run', async () => {
    await onboardingDataSource.enrichNow(SUBMITTED_NL_ID)
    expect((await checksOf(SUBMITTED_NL_ID))['register.no-blocked-writes']?.outcome).toBe('SATISFIED')

    setMockEnrichmentRun(SUBMITTED_NL_ID, {
      id: 'blocked-run',
      failureReason: null,
      ranAt: '2026-07-02T00:00:00.000Z',
      trigger: 'MANUAL',
      status: 'SUCCEEDED',
      blockedWrites: [{} as NonNullable<EnrichmentRun['blockedWrites']>[number]],
      enricherOutcomes: [],
    })
    expect((await checksOf(SUBMITTED_NL_ID))['register.no-blocked-writes']?.outcome).toBe('FAILED')
  })
})

describe('onboarding data seam — approve follows the service\'s order of refusals', () => {
  afterEach(() => resetMockOnboardingData())

  const STUCK_ID = '12121212-1212-4121-8121-121212121212'
  const DE_ID = '22222222-2222-2222-2222-222222222222'

  it('refuses an approve of a request outside review before looking at the reason', async () => {
    await expect(onboardingDataSource.approve(APPROVED_BE_ID, '')).rejects.toThrow(/Illegal transition/)
  })

  it('approves without a reason once no unanswered decision would be approved against its advice', async () => {
    // The signatory judgement leaves the terms decision ATTENTION; answering it
    // first leaves nothing for the approve to fill against its advice.
    await onboardingDataSource.verifyDecision(DE_ID, 'terms-and-conditions-accepted', 'Signatory checked')

    await expect(onboardingDataSource.approve(DE_ID, '')).resolves.toBeTruthy()
  })

  it('refuses an override that names a check which is not failing, as a 400', async () => {
    await expect(
      onboardingDataSource.approve(DE_ID, 'ok', [{ checkId: 'identifier.present', reason: 'ok' }]),
    ).rejects.toBeInstanceOf(ValidationError)
    await expect(
      onboardingDataSource.approve(DE_ID, 'ok', [{ checkId: 'no.such-check', reason: 'ok' }]),
    ).rejects.toBeInstanceOf(ValidationError)
  })

  it('refuses to promote an acceptance decision the admin answered No, as a 409', async () => {
    const evaluation = await onboardingDataSource.getEvaluation(STUCK_ID)
    const overrides = (evaluation?.checks ?? [])
      .filter((check) => check.overridableAtApproval && check.outcome !== 'SATISFIED' && check.outcome !== 'NOT_APPLICABLE')
      .map((check) => ({ checkId: check.checkId!, reason: 'Checked by hand' }))

    const refusal = onboardingDataSource.approve(STUCK_ID, 'Checked by hand', overrides)

    await expect(refusal).rejects.toBeInstanceOf(ConflictError)
    await expect(refusal).rejects.toThrow(/Acceptance decision valid-registered-company/)
  })

  it('promotes only the primary identifier, so a Rejected LEI does not refuse the approve', async () => {
    const request = (await onboardingDataSource.listOnboardingRequests()).find(
      (row) => row.id === NEEDS_REVIEW_WITH_PENDING_IDENTIFIER_ID,
    )!
    const lei = request.identifiers!.find((i) => i.identifierUri?.scheme?.value === 'urn:iso6523:0199')!
    await onboardingDataSource.rejectIdentifier(NEEDS_REVIEW_WITH_PENDING_IDENTIFIER_ID, lei.id!, 'Wrong LEI')
    const evaluation = await onboardingDataSource.getEvaluation(NEEDS_REVIEW_WITH_PENDING_IDENTIFIER_ID)
    const overrides = (evaluation?.checks ?? [])
      .filter((check) => check.overridableAtApproval && check.outcome !== 'SATISFIED' && check.outcome !== 'NOT_APPLICABLE' && check.acceptObs !== 'ADVISORY')
      .map((check) => ({ checkId: check.checkId!, reason: 'Checked by hand' }))

    await expect(
      onboardingDataSource.approve(NEEDS_REVIEW_WITH_PENDING_IDENTIFIER_ID, 'Checked by hand', overrides),
    ).resolves.toBeTruthy()
  })

  it('needs a reason to approve an unanswered decision against its advice, as a 400', async () => {
    const evaluation = await onboardingDataSource.getEvaluation(NEEDS_REVIEW_WITH_PENDING_IDENTIFIER_ID)
    const overrides = (evaluation?.checks ?? [])
      .filter((check) => check.overridableAtApproval && check.outcome !== 'SATISFIED' && check.outcome !== 'NOT_APPLICABLE')
      .map((check) => ({ checkId: check.checkId!, reason: 'Checked by hand' }))

    const refusal = onboardingDataSource.approve(NEEDS_REVIEW_WITH_PENDING_IDENTIFIER_ID, ' ', overrides)

    await expect(refusal).rejects.toBeInstanceOf(ValidationError)
    await expect(refusal).rejects.toThrow(/against their advice/)
  })
})

describe('onboarding data seam — listNotes / addNote', () => {
  afterEach(() => resetMockOnboardingData())

  it('has no notes by default', async () => {
    const [request] = await onboardingDataSource.listOnboardingRequests()

    expect(await onboardingDataSource.listNotes(request.id!)).toEqual([])
  })

  it('adds a note carrying its author and timestamp, listed back newest-first', async () => {
    const [request] = await onboardingDataSource.listOnboardingRequests()

    const first = await onboardingDataSource.addNote(request.id!, 'First note.')
    const second = await onboardingDataSource.addNote(request.id!, 'Second note.')

    expect(first.authorSub).toBeTruthy()
    expect(first.createdAt).toBeTruthy()
    const notes = await onboardingDataSource.listNotes(request.id!)
    expect(notes.map((n) => n.id)).toEqual([second.id, first.id])
  })

  it('rejects a blank note', async () => {
    const [request] = await onboardingDataSource.listOnboardingRequests()

    await expect(onboardingDataSource.addNote(request.id!, '   ')).rejects.toThrow()
  })

  it('never changes the request status', async () => {
    const [request] = await onboardingDataSource.listOnboardingRequests()
    const statusBefore = request.status

    await onboardingDataSource.addNote(request.id!, 'A note.')

    const reread = await onboardingDataSource.getOnboardingRequest(request.id!)
    expect(reread!.status).toBe(statusBefore)
  })
})

describe('onboarding data seam — listActivity', () => {
  afterEach(() => resetMockOnboardingData())

  it('seeds exactly one baseline "created" entry for a request nothing else has touched', async () => {
    const [request] = await onboardingDataSource.listOnboardingRequests()

    const events = await onboardingDataSource.listActivity(request.id!)

    expect(events).toHaveLength(1)
    expect(events[0].kind).toBe('created')
  })

  it('records flag, unflag, a note and a reminder as their own distinguishable, newest-first events', async () => {
    const [request] = await onboardingDataSource.listOnboardingRequests()

    await onboardingDataSource.flag(request.id!, 'Suspicious identifier reuse')
    await onboardingDataSource.unflag(request.id!)
    await onboardingDataSource.addNote(request.id!, 'Called the applicant.')
    await onboardingDataSource.sendReminder(request.id!)

    const events = await onboardingDataSource.listActivity(request.id!)
    const kinds = events.map((e) => e.kind)
    expect(kinds.slice(0, 4)).toEqual(['reminder-sent', 'note-added', 'unflagged', 'flagged'])
    expect(events.find((e) => e.kind === 'flagged')?.reason).toBe('Suspicious identifier reuse')
    expect(events.find((e) => e.kind === 'note-added')?.reason).toBe('Called the applicant.')
  })
})

describe('onboarding data seam — listRecentActivity', () => {
  afterEach(() => resetMockOnboardingData())

  it('answers [] when nothing has been recorded across the register', async () => {
    const events = await onboardingDataSource.listRecentActivity(20)

    expect(events).toEqual([])
  })

  it('carries each event\'s owning requestId and legalName, newest first, across requests', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-07-06T09:00:00.000Z'))
    const [first, second] = await onboardingDataSource.listOnboardingRequests()

    await onboardingDataSource.flag(first.id!, 'First reason')
    vi.setSystemTime(new Date('2026-07-06T09:05:00.000Z'))
    await onboardingDataSource.addNote(second.id!, 'Second note.')
    vi.useRealTimers()

    const events = await onboardingDataSource.listRecentActivity(20)

    expect(events[0].requestId).toBe(second.id)
    expect(events[0].legalName).toBe(second.legalName)
    expect(events[0].kind).toBe('note-added')
    expect(events[1].requestId).toBe(first.id)
    expect(events[1].legalName).toBe(first.legalName)
    expect(events[1].kind).toBe('flagged')
  })

  it('bounds the result to `limit`', async () => {
    const [first, second] = await onboardingDataSource.listOnboardingRequests()
    await onboardingDataSource.flag(first.id!, 'a')
    await onboardingDataSource.addNote(second.id!, 'b')

    const events = await onboardingDataSource.listRecentActivity(1)

    expect(events).toHaveLength(1)
  })
})

describe('onboarding data seam — applicant owner-scoped reads (mock)', () => {
  it('lists the caller\'s own onboarding requests', async () => {
    const mine = await onboardingDataSource.listMyOnboardingRequests()

    expect(mine.length).toBeGreaterThan(0)
  })

  it('gets one of the caller\'s own requests by id', async () => {
    const [first] = await onboardingDataSource.listMyOnboardingRequests()

    const found = await onboardingDataSource.getMyOnboardingRequest(first.id!)

    expect(found).toEqual(first)
  })

  it('returns undefined for a request that is not the caller\'s / unknown', async () => {
    const found = await onboardingDataSource.getMyOnboardingRequest(
      '00000000-0000-0000-0000-000000000000',
    )

    expect(found).toBeUndefined()
  })

  it('edits the caller\'s own request and reflects it on the next read', async () => {
    const changes = (await onboardingDataSource.listMyOnboardingRequests()).find(
      (request) => request.status === 'SentBack',
    )!

    await mockCtnOnboarding.editMyOnboardingRequest(changes.id!, {
      country: 'NL',
      request: {
        legalName: 'Corrected Trade B.V.',
        applicantName: changes.applicantName!,
      },
    })

    const reread = await onboardingDataSource.getMyOnboardingRequest(changes.id!)
    expect(reread!.legalName).toBe('Corrected Trade B.V.')
  })

  it('an upload leaves a flagged predecessor of another type unsuperseded, as the backend does', async () => {
    const sentBack = (await onboardingDataSource.listMyOnboardingRequests()).find(
      (request) => request.status === 'SentBack' && (request.identifiers?.length ?? 0) > 0,
    )!
    const identifierId = sentBack.identifiers![0].id!
    const predecessor = sentBack.identifiers![0].evidences!.find((e) => e.validationStatus === 'Rejected')!
    expect(predecessor.type).toBe('Mandate')

    await onboardingDataSource.uploadEvidenceDocument(
      sentBack.id!,
      identifierId,
      new File(['pdf-bytes'], 'uittreksel.pdf'),
      'register-extract',
    )

    const reread = await onboardingDataSource.getMyOnboardingRequest(sentBack.id!)
    const identifier = reread!.identifiers!.find((id) => id.id === identifierId)!
    expect(identifier.evidences!.find((e) => e.id === predecessor.id)!.supersededAt).toBeFalsy()
  })

  it('a Replace upload supersedes the identifier\'s flagged predecessor rather than deleting it', async () => {
    const sentBack = (await onboardingDataSource.listMyOnboardingRequests()).find(
      (request) => request.status === 'SentBack' && (request.identifiers?.length ?? 0) > 0,
    )!
    const identifierId = sentBack.identifiers![0].id!
    const predecessor = sentBack.identifiers![0].evidences!.find(
      (e) => e.validationStatus === 'Rejected' || e.validationStatus === 'Expired',
    )!
    expect(predecessor.supersededAt).toBeFalsy()

    const replacement = await onboardingDataSource.uploadEvidenceDocument(
      sentBack.id!,
      identifierId,
      new File(['pdf-bytes'], 'replacement.pdf'),
    )

    const reread = await onboardingDataSource.getMyOnboardingRequest(sentBack.id!)
    const identifier = reread!.identifiers!.find((id) => id.id === identifierId)!
    const supersededPredecessor = identifier.evidences!.find((e) => e.id === predecessor.id)!
    // The predecessor is kept, not removed, and now points at what replaced it.
    expect(identifier.evidences!.some((e) => e.id === predecessor.id)).toBe(true)
    expect(supersededPredecessor.supersededAt).toBeTruthy()
    expect(supersededPredecessor.supersededByEvidenceId).toBe(replacement.id)
  })

  // Uploads run BEFORE the resubmit test below: the editable window is
  // Created/InProgress/SentBack — NeedsReview is not editable, submit folding
  // in the admin's claim step — and SentBack is the only such fixture row,
  // which the resubmit test consumes.
  it('uploads a verification document as evidence on the caller\'s identifier', async () => {
    const sentBack = (await onboardingDataSource.listMyOnboardingRequests()).find(
      (request) => request.status === 'SentBack' && (request.identifiers?.length ?? 0) > 0,
    )!
    const identifierId = sentBack.identifiers![0].id!
    const before = sentBack.identifiers![0].evidences?.length ?? 0

    const evidence = await onboardingDataSource.uploadEvidenceDocument(
      sentBack.id!,
      identifierId,
      new File(['pdf-bytes'], 'volmacht.pdf'),
    )
    expect(evidence.id).toBeTruthy()

    const reread = await onboardingDataSource.getMyOnboardingRequest(sentBack.id!)
    const identifier = reread!.identifiers!.find((id) => id.id === identifierId)!
    expect(identifier.evidences!.length).toBe(before + 1)
    // Typed as the applicant's document (never an automatic register evidence)
    // and carrying its file name, the way the backend records it.
    const uploaded = identifier.evidences!.find((e) => e.id === evidence.id)!
    expect(uploaded.type).toBe('Mandate')
    expect((uploaded.details as { fileName?: string }).fileName).toBe('volmacht.pdf')
  })

  it('accepts more than one verification document on the same identifier', async () => {
    // Uploads are append-only: an applicant may attach as many documents as the
    // review needs, alongside an eHerkenning verification.
    const sentBack = (await onboardingDataSource.listMyOnboardingRequests()).find(
      (request) => request.status === 'SentBack' && (request.identifiers?.length ?? 0) > 0,
    )!
    const identifierId = sentBack.identifiers![0].id!
    const before = sentBack.identifiers![0].evidences?.length ?? 0

    await onboardingDataSource.uploadEvidenceDocument(
      sentBack.id!,
      identifierId,
      new File(['pdf-bytes'], 'volmacht.pdf'),
    )
    await onboardingDataSource.uploadEvidenceDocument(
      sentBack.id!,
      identifierId,
      new File(['pdf-bytes'], 'uittreksel.pdf'),
    )

    const reread = await onboardingDataSource.getMyOnboardingRequest(sentBack.id!)
    const identifier = reread!.identifiers!.find((id) => id.id === identifierId)!
    expect(identifier.evidences!.length).toBe(before + 2)
    const names = identifier
      .evidences!.filter((e) => e.type === 'Mandate')
      .map((e) => (e.details as { fileName?: string } | undefined)?.fileName)
    expect(names).toContain('volmacht.pdf')
    expect(names).toContain('uittreksel.pdf')
  })

  it('resubmits a SentBack request into NeedsReview', async () => {
    const changes = (await onboardingDataSource.listMyOnboardingRequests()).find(
      (request) => request.status === 'SentBack',
    )!

    await onboardingDataSource.resubmitMyOnboardingRequest(changes.id!)

    const reread = await onboardingDataSource.getMyOnboardingRequest(changes.id!)
    expect(reread!.status).toBe('NeedsReview')
  })

  it('rejects a resubmit from any state other than SentBack', async () => {
    const submitted = (await onboardingDataSource.listMyOnboardingRequests()).find(
      (request) => request.status === 'NeedsReview',
    )!

    await expect(
      onboardingDataSource.resubmitMyOnboardingRequest(submitted.id!),
    ).rejects.toThrow()
  })
})

describe('onboarding data seam — the caller\'s own participants', () => {
  afterEach(() => resetMockOnboardingData())

  it('lists exactly one participant for the default single-holding caller', async () => {
    const participants = await onboardingDataSource.listMyParticipants()

    expect(participants).toHaveLength(1)
    expect(participants[0].participantId).toBe(PARTICIPANT_ID)
  })

  it('reads that participant\'s own-organization profile', async () => {
    const profile = await onboardingDataSource.getParticipantProfile(PARTICIPANT_ID)

    expect(profile?.participantId).toBe(PARTICIPANT_ID)
    expect(profile?.legalEntity?.primaryLegalName).toBe('North Sea Logistics B.V.')
  })

  it('answers undefined for a participant id the caller does not hold', async () => {
    const profile = await onboardingDataSource.getParticipantProfile(
      '00000000-0000-0000-0000-000000000000',
    )

    expect(profile).toBeUndefined()
  })

  it('lists both participants for a caller holding more than one (D3)', async () => {
    setMockParticipantSummaries(PARTICIPANT_SUMMARIES_MULTI)

    const participants = await onboardingDataSource.listMyParticipants()

    expect(participants.map((p) => p.participantId)).toEqual([PARTICIPANT_ID, SECOND_PARTICIPANT_ID])
  })
})

describe('onboarding data seam — onboarding lifecycle settings', () => {
  it('answers the fixture Overdue threshold', async () => {
    const settings = await onboardingDataSource.getOnboardingSettings()

    expect(settings.overdueThresholdDays).toBe(7)
  })

  it('answers a per-status Overdue threshold for every live status', async () => {
    const settings = await onboardingDataSource.getOnboardingSettings()

    expect(settings.overdueThresholdDaysByStatus).toEqual({
      Created: 7,
      InProgress: 7,
      SentBack: 7,
      NeedsReview: 7,
    })
  })
})

describe('onboarding data seam — the stub reads a missing signature as the service does', () => {
  afterEach(() => resetMockOnboardingData())

  async function signatureAcceptedOf(requestId: string) {
    const evaluation = await onboardingDataSource.getEvaluation(requestId)
    return evaluation!.checks!.find((check) => check.checkId === 'terms.signature-accepted')?.outcome
  }

  it('reads no signature before submit as MISSING', async () => {
    const created = await mockCtnOnboarding.createOnboardingRequest({
      country: 'NL',
      request: {
        legalName: 'Unsigned Ventures B.V.',
        kvkNumber: '68750110',
        applicantEmail: 'petra@unsigned.example',
      },
    })

    expect(await signatureAcceptedOf(created.id!)).toBe('MISSING')
  })

  it('reads a submitted request without the attribute as a signature awaiting the admin', async () => {
    // The service's terms.signed blocks submit, so a request under review
    // always holds a signature; the seed simply does not model it.
    expect(await signatureAcceptedOf(NEEDS_REVIEW_WITH_PENDING_IDENTIFIER_ID)).toBe('AWAITING_JUDGEMENT')
  })
})
