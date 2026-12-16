import { beforeEach, describe, expect, it } from 'vitest'

import { ImportFileError, ImportValidationError, onboardingDataSource } from '@/data'
import { mockCtnOnboarding } from '@/data/ctnOnboarding'
import { importResultOf } from '@/lib/bulkImportOutcome'
import { resetMockOnboardingData, seedMockAwaitingHolderRequests } from '@/data/mock'
import { overridableApprovalBlocks } from '@/lib/checkSeverityRules'

// Both fixture rows below are seeded in NeedsReview.
const NEEDS_REVIEW_A = '11111111-1111-1111-1111-111111111111'
const NEEDS_REVIEW_B = '22222222-2222-2222-2222-222222222222'
const SENT_BACK = '33333333-3333-3333-3333-333333333333'
const Approved = '44444444-4444-4444-4444-444444444444'

const xlsx = (name: string) => new File(['stub'], name)

/**
 * The waivers an admin would tick to approve this request: one per standing
 * block the register still holds against it. Derived from the live evaluation
 * rather than hard-coded, so a fixture gaining or losing a failing check does
 * not silently turn these specs into a different scenario.
 */
async function waiversFor(requestId: string) {
  const evaluation = await onboardingDataSource.getEvaluation(requestId)
  return overridableApprovalBlocks(evaluation?.checks ?? []).map((check) => ({
    checkId: check.checkId!,
    reason: 'Verified out of band.',
  }))
}

describe('mock seam lifecycle and intake', () => {
  beforeEach(() => {
    resetMockOnboardingData()
  })

  it('approves a request already in NeedsReview, there being no separate admin claim step', async () => {
    const admission = await onboardingDataSource.approve(
      NEEDS_REVIEW_A,
      'All checks satisfied.',
      await waiversFor(NEEDS_REVIEW_A),
    )
    expect((await onboardingDataSource.getOnboardingRequest(NEEDS_REVIEW_A))?.status).toBe(
      'Approved',
    )
    // Approving admits the applicant, so the seam answers who they became.
    expect(admission.participantId).toBeTruthy()
    expect(admission.identifiers?.length).toBeGreaterThan(0)
  })

  it('refuses an approve that leaves a standing block un-waived, as the service 409 does', async () => {
    // The seam has to refuse this, or tier 2 could not tell a correct approve
    // from one the real service answers 409 to (COMP-913).
    await expect(
      onboardingDataSource.approve(NEEDS_REVIEW_A, 'All checks satisfied.'),
    ).rejects.toThrow(/no override clears/)
    expect((await onboardingDataSource.getOnboardingRequest(NEEDS_REVIEW_A))?.status).toBe(
      'NeedsReview',
    )
  })

  it('records the decision note when sending back or rejecting', async () => {
    await onboardingDataSource.sendBack(NEEDS_REVIEW_B, 'Missing KvK extract.')

    const request = await onboardingDataSource.getOnboardingRequest(NEEDS_REVIEW_B)
    expect(request?.status).toBe('SentBack')
    expect(request?.lastDecisionNote).toBe('Missing KvK extract.')
  })

  it('rejects illegal transitions like the contract 409s', async () => {
    await expect(
      onboardingDataSource.approve(Approved, 'All checks satisfied.'),
    ).rejects.toThrow(/Illegal transition/)
    await expect(onboardingDataSource.reject(Approved, 'nope')).rejects.toThrow(
      /Illegal transition/,
    )
  })

  it('refuses an applicant submit from any state but Created/InProgress', async () => {
    // Submit is Created/InProgress-only; from an already-submitted request
    // there is nothing to submit, so the mock 409s exactly as the contract does.
    await expect(
      onboardingDataSource.submitMyOnboardingRequest(NEEDS_REVIEW_A),
    ).rejects.toThrow(/Illegal transition/)
  })

  it('cancels an open request into Cancelled, refuses a cancel from a terminal state, and never blocks a fresh request afterwards', async () => {
    await onboardingDataSource.cancelMyOnboardingRequest(NEEDS_REVIEW_A)
    expect((await onboardingDataSource.getOnboardingRequest(NEEDS_REVIEW_A))?.status).toBe(
      'Cancelled',
    )

    await expect(onboardingDataSource.cancelMyOnboardingRequest(Approved)).rejects.toThrow(
      /Illegal transition/,
    )

    // A cancelled request is terminal-but-non-blocking: a fresh intake for the
    // same identifier still succeeds, unlike the open siblings the seam's own
    // duplicate warning covers.
    const created = await mockCtnOnboarding.createOnboardingRequest({
      country: 'NL',
      request: {
        legalName: 'Restarted Ventures B.V.',
        kvkNumber: '68750110',
        applicantEmail: 'petra@withdrawn.example',
      },
    })
    expect(created.status).toBe('Created')
  })

  it('soft-rejects a request under review into Archived, and refuses it from a decided one', async () => {
    await onboardingDataSource.archive(NEEDS_REVIEW_A)

    expect((await onboardingDataSource.getOnboardingRequest(NEEDS_REVIEW_A))?.status).toBe(
      'Archived',
    )

    // The soft reject is a review decision, so an already-decided request has
    // no legal edge to it — the same refusal reject gives.
    await expect(onboardingDataSource.archive(Approved)).rejects.toThrow(/Illegal transition/)
  })

  // COMP-775/COMP-684: Archive widened from `NeedsReview` alone to every open
  // state. The mock's guard reads its legal from-states from the same
  // backend-derived edge table `lib/onboardingLifecycle.ts` exposes to the
  // views (`statesAllowing('archive')`), so this proves the guard moved with
  // the table rather than staying pinned to the old `NeedsReview`-only rule.
  it('also archives a SentBack request — the table Archive is offered from, not the old NeedsReview-only guard', async () => {
    await onboardingDataSource.archive(SENT_BACK)

    expect((await onboardingDataSource.getOnboardingRequest(SENT_BACK))?.status).toBe('Archived')
  })

  it('leaves no way back out of Archived — there is no unarchive on the seam at all', async () => {
    await onboardingDataSource.archive(NEEDS_REVIEW_A)

    expect('unarchive' in onboardingDataSource).toBe(false)
    // A second archive is refused by the topology, not by an "already archived"
    // marker guard: nothing leaves the end-state.
    await expect(onboardingDataSource.archive(NEEDS_REVIEW_A)).rejects.toThrow(
      /Illegal transition/,
    )
    expect((await onboardingDataSource.getOnboardingRequest(NEEDS_REVIEW_A))?.status).toBe(
      'Archived',
    )
  })

  it('flags an open request with a mandatory reason, then unflags it, leaving status untouched', async () => {
    await expect(onboardingDataSource.flag(NEEDS_REVIEW_A, '  ')).rejects.toThrow(/blank/)

    await onboardingDataSource.flag(NEEDS_REVIEW_A, 'Needs a second look')
    const flagged = await onboardingDataSource.getOnboardingRequest(NEEDS_REVIEW_A)
    expect(flagged?.status).toBe('NeedsReview')
    expect(flagged?.flaggedAt).toBeTruthy()
    expect(flagged?.flaggedReason).toBe('Needs a second look')

    await expect(onboardingDataSource.flag(NEEDS_REVIEW_A, 'Again')).rejects.toThrow(
      /already flagged/,
    )

    await onboardingDataSource.unflag(NEEDS_REVIEW_A)
    const unflagged = await onboardingDataSource.getOnboardingRequest(NEEDS_REVIEW_A)
    expect(unflagged?.status).toBe('NeedsReview')
    expect(unflagged?.flaggedAt).toBeFalsy()

    await expect(onboardingDataSource.unflag(NEEDS_REVIEW_A)).rejects.toThrow(
      /already unflagged/,
    )
  })

  it('flags a decided request too — flag is legal on any status, unlike a review decision', async () => {
    await onboardingDataSource.flag(Approved, 'Needs a second look')

    expect((await onboardingDataSource.getOnboardingRequest(Approved))?.status).toBe('Approved')
  })

  it('sends a reminder on a live request, stamping the marker without touching status', async () => {
    await onboardingDataSource.sendReminder(NEEDS_REVIEW_A)

    const reminded = await onboardingDataSource.getOnboardingRequest(NEEDS_REVIEW_A)
    expect(reminded?.status).toBe('NeedsReview')
    expect(reminded?.lastReminderAt).toBeTruthy()
    expect(reminded?.lastReminderBy).toBeTruthy()
  })

  it('refuses a reminder once the request is no longer live', async () => {
    await expect(onboardingDataSource.sendReminder(Approved)).rejects.toThrow(
      /Illegal transition/,
    )
  })

  it('refuses a reminder on a soft-rejected request, like any other closed one', async () => {
    await onboardingDataSource.archive(NEEDS_REVIEW_A)

    await expect(onboardingDataSource.sendReminder(NEEDS_REVIEW_A)).rejects.toThrow(
      /Illegal transition/,
    )
  })

  it('deletes only an Archived request, permanently — never a decided one', async () => {
    await expect(onboardingDataSource.deleteRequest(Approved)).rejects.toThrow(
      /only be permanently deleted once it has been archived/,
    )

    await onboardingDataSource.archive(NEEDS_REVIEW_A)
    await onboardingDataSource.deleteRequest(NEEDS_REVIEW_A)

    expect(await onboardingDataSource.getOnboardingRequest(NEEDS_REVIEW_A)).toBeUndefined()
  })

  it('creates a Created request from a country intake', async () => {
    const created = await mockCtnOnboarding.createOnboardingRequest({
      country: 'NL',
      request: {
        legalName: 'Nieuwe Handel B.V.',
        kvkNumber: '12345678',
        applicantEmail: 'piet@nieuwehandel.example',
      },
    })

    expect(created.status).toBe('Created')
    expect(created.legalName).toBe('Nieuwe Handel B.V.')
    expect(created.applicantEmail).toBe('piet@nieuwehandel.example')
    expect(created.intakeCountry).toBe('NL')
    expect(created.applicantName).toBeNull()
    expect(created.submittedAt).toBeNull()
    expect(created.id).toBeTruthy()
    // The intake's KvK number is minted into the request's one register identifier, as the service does.
    expect(created.identifiers).toHaveLength(1)
    expect(created.identifiers?.[0]).toMatchObject({
      identifierUri: { scheme: { value: 'urn:iso6523:0106' }, value: '12345678' },
      validationStatus: 'Pending',
    })
    const listed = await onboardingDataSource.listOnboardingRequests()
    expect(listed.some((request) => request.id === created.id)).toBe(true)
  })

  it('rejects an intake with a blank register identifier, and stores nothing', async () => {
    const before = (await onboardingDataSource.listOnboardingRequests()).length

    const created = mockCtnOnboarding.createOnboardingRequest({
      country: 'DE',
      request: {
        legalName: 'Leere Handel GmbH',
        registerCourt: 'München',
        registerType: 'HRB',
        registerNumber: '  ',
        applicantEmail: 'leer@handel.example',
      },
    })

    await expect(created).rejects.toThrow(/register identifier must not be empty/)
    expect(await onboardingDataSource.listOnboardingRequests()).toHaveLength(before)
  })

  // The upload is accepted as a Background Task (TDR-CORE-0085): the mock lists it running once, then
  // finished, and the rows land all at once when it succeeds.
  it('accepts a valid sheet as a background import that reports created rows plus duplicate warnings', async () => {
    const before = (await onboardingDataSource.listOnboardingRequests()).length

    const accepted = await onboardingDataSource.importOnboardingRequests(xlsx('onboarding-nl.xlsx'))

    expect(accepted.total).toBe(3)
    const [running] = await onboardingDataSource.listBackgroundTasks()
    expect(running).toMatchObject({ id: accepted.taskId, state: 'RUNNING' })
    expect((await onboardingDataSource.listOnboardingRequests()).length).toBe(before)

    const [finished] = await onboardingDataSource.listBackgroundTasks()
    expect(finished).toMatchObject({ id: accepted.taskId, state: 'SUCCEEDED', outcome: { key: 'bulkImport.succeeded' } })
    const result = importResultOf(finished!)
    expect(result?.created).toHaveLength(3)
    expect(result?.warnings[0]?.key).toBe('onboarding.request.duplicateInProgress')
    expect((await onboardingDataSource.listOnboardingRequests()).length).toBe(before + 3)
  })

  it('rejects the whole file on row errors, persisting nothing', async () => {
    const before = (await onboardingDataSource.listOnboardingRequests()).length

    const failure = onboardingDataSource.importOnboardingRequests(xlsx('invalid-rows.xlsx'))

    await expect(failure).rejects.toBeInstanceOf(ImportValidationError)
    await failure.catch((error: ImportValidationError) => {
      expect(error.rowErrors).toHaveLength(2)
      expect(error.rowErrors[0].row).toBe(4)
    })
    expect((await onboardingDataSource.listOnboardingRequests()).length).toBe(before)
  })

  it('rejects a non-xlsx file outright', async () => {
    await expect(
      onboardingDataSource.importOnboardingRequests(xlsx('requests.csv')),
    ).rejects.toBeInstanceOf(ImportFileError)
  })

  it('serves an evaluation checklist whose rollup matches the request', async () => {
    const evaluation = await onboardingDataSource.getEvaluation(NEEDS_REVIEW_B)

    // Evaluation#rollup: GREEN while nothing not-good blocks approval. The DE
    // request's only open check is the advisory signatory judgement.
    expect(evaluation?.rollup).toBe('GREEN')
    const notGood = (evaluation?.checks ?? []).filter(
      (check) => check.outcome !== 'SATISFIED' && check.outcome !== 'NOT_APPLICABLE',
    )
    expect(notGood.map((check) => [check.checkId, check.outcome, check.acceptObs])).toEqual([
      ['terms.signatory-authorized', 'AWAITING_JUDGEMENT', 'ADVISORY'],
    ])
  })

  it('lists every request under the rollup its own evaluation adds up to', async () => {
    // The stoplight is derived, never stored, so a check outcome that changes
    // cannot leave a stale one in the list.
    for (const row of await onboardingDataSource.listOnboardingRequests()) {
      const evaluation = await onboardingDataSource.getEvaluation(row.id!)
      expect(row.rollup, row.legalName ?? undefined).toBe(evaluation?.rollup)
    }
  })

  it.each([
    ['confirm', 'confirmHolderOnboardingRequest'],
    ['decline', 'declineHolderOnboardingRequest'],
  ] as const)(
    'leaves status and awaiting marker unchanged when a holder %s is rejected',
    async (_label, verb) => {
      const [row] = seedMockAwaitingHolderRequests(1)
      const id = row!.id!
      await onboardingDataSource.cancelMyOnboardingRequest(id)
      const before = await onboardingDataSource.getMyOnboardingRequest(id)

      await expect(onboardingDataSource[verb](id)).rejects.toThrow()

      const after = await onboardingDataSource.getMyOnboardingRequest(id)
      expect(after?.status).toBe(before?.status)
      expect(after?.awaitingHolderConfirmation).toBe(before?.awaitingHolderConfirmation)
    },
  )
})
