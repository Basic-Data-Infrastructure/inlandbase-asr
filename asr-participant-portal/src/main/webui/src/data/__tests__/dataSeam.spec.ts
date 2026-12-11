import { afterEach, describe, expect, it, vi } from 'vitest'

import { onboardingDataSource } from '@/data'
import { mockCtnOnboarding } from '@/data/ctnOnboarding'
import { ConflictError, ValidationError } from '@/data/api'
import type { OnboardingStatus } from '@/data'
import {
  resetMockOnboardingData,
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

    expect(found).toEqual(first)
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

  it('verifying an identifier writes Verified, and a re-read of the evaluation reports identifier.verified SATISFIED', async () => {
    const request = (await onboardingDataSource.listOnboardingRequests()).find(
      (candidate) => (candidate.identifiers?.length ?? 0) > 0,
    )!
    const identifierId = request.identifiers![0].id!

    await onboardingDataSource.verifyIdentifier(request.id!, identifierId, 'Number matches the register')

    const reread = await onboardingDataSource.getOnboardingRequest(request.id!)
    expect(reread!.identifiers!.find((i) => i.id === identifierId)!.validationStatus).toBe(
      'Verified',
    )
    const evaluation = await onboardingDataSource.getEvaluation(request.id!)
    const identifierCheck = evaluation!.checks!.find((check) => check.checkId === 'identifier.verified')!
    expect(identifierCheck.outcome).toBe('SATISFIED')
  })

  it('rejecting an identifier writes Rejected, and a re-read of the evaluation reports identifier.verified FAILED', async () => {
    const request = (await onboardingDataSource.listOnboardingRequests()).find(
      (candidate) => (candidate.identifiers?.length ?? 0) > 0,
    )!
    const identifierId = request.identifiers![0].id!

    await onboardingDataSource.rejectIdentifier(request.id!, identifierId, 'Number is not the applicant')

    const reread = await onboardingDataSource.getOnboardingRequest(request.id!)
    expect(reread!.identifiers!.find((i) => i.id === identifierId)!.validationStatus).toBe(
      'Rejected',
    )
    const evaluation = await onboardingDataSource.getEvaluation(request.id!)
    const identifierCheck = evaluation!.checks!.find((check) => check.checkId === 'identifier.verified')!
    expect(identifierCheck.outcome).toBe('FAILED')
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
      expect(entry.overrideReason).toBeUndefined()
      expect(entry.overriddenCheckIds).toBeUndefined()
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
    const request = (await onboardingDataSource.listOnboardingRequests())[0]!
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
const APPROVED_NL_ID = '44444444-4444-4444-4444-444444444444'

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
      'contact-person-identity': undefined,
      'terms-and-conditions-accepted': 'ATTENTION',
    })
  })

  it('greens the decisions whose evidence is all satisfied, and leaves the two advisory judgements ATTENTION', async () => {
    expect(await rollupsOf(APPROVED_NL_ID)).toEqual({
      'valid-registered-company': 'GREEN',
      'contact-person-identity': undefined,
      'terms-and-conditions-accepted': 'ATTENTION',
    })
  })

  it('turns a decision GREEN once its own pending check is answered, leaving the others where they were', async () => {
    const request = (await onboardingDataSource.listOnboardingRequests()).find((candidate) =>
      candidate.identifiers?.some((i) => i.validationStatus === 'Pending'),
    )!

    // The register-standing decision's evidence also carries the sanctions
    // screening, which is PENDING until an enrichNow settles it — enrich
    // first so the identifier check is the one pending check left in play.
    await onboardingDataSource.enrichNow(request.id!)
    await onboardingDataSource.verifyIdentifier(request.id!, request.identifiers![0]!.id!, 'Number matches')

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
    expect(evidenceless.suggestedRollup).toBeUndefined()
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
