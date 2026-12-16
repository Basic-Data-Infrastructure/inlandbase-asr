import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

import {
  ApiError,
  SessionExpiredError,
  UpstreamTimeoutError,
  onboardingDataSource,
  type Evaluation,
  type Evidence,
  type OnboardingDataSource,
  type OnboardingNote,
} from '@/data'
import { resetMockOnboardingData } from '@/data/mock'
import { i18n } from '@/i18n'
import { errorMessage } from '@/lib/errorTranslations'
import { useOnboardingRequestsStore } from '@basic-data-infrastructure/admin-portal/stores/onboardingRequests.ts'
import * as wire from '@/data/mock/wire'

const UNREACHABLE_DETAIL = 'The backend is unreachable'
const TIMEOUT_DETAIL = 'The backend did not answer in time'
const UNREACHABLE_NL = 'De server is op dit moment niet bereikbaar. Probeer het later opnieuw.'
const TIMEOUT_EN =
  'The server did not answer in time. Your action may still have been processed; check before you try again.'

/** The single-request write seams that resolve to nothing. */
type VoidWriteSeam = {
  [K in keyof OnboardingDataSource]: OnboardingDataSource[K] extends (...args: never[]) => Promise<void> ? K : never
}[keyof OnboardingDataSource]

/** What a view renders for `error` in `locale`, through the same helper every view uses. */
function shownIn(locale: 'en-GB' | 'nl-NL', error: unknown): string {
  i18n.global.locale.value = locale
  return errorMessage(i18n.global.t, i18n.global.te, error)
}

describe('onboardingRequests store', () => {
  beforeEach(() => {
    resetMockOnboardingData()
    setActivePinia(createPinia())
  })

  afterEach(() => {
    vi.restoreAllMocks()
    i18n.global.locale.value = 'en-GB'
  })

  it('starts empty and unloaded', () => {
    const store = useOnboardingRequestsStore()

    expect(store.requests).toEqual([])
    expect(store.loaded).toBe(false)
  })

  // COMP-1016: the queue screen's active tab lives here, not on the view, so
  // it survives a RequestsListView unmount/remount (the OBR detail-page
  // back-link round trip).
  it('defaults the active tab to needsAction and remembers a change', () => {
    const store = useOnboardingRequestsStore()

    expect(store.activeTab).toBe('needsAction')

    store.activeTab = 'archived'

    expect(store.activeTab).toBe('archived')
  })

  it('does not reset the active tab on load()', async () => {
    const store = useOnboardingRequestsStore()
    store.activeTab = 'recentlyClosed'

    await store.load()
    await store.load({ force: true })

    expect(store.activeTab).toBe('recentlyClosed')
  })

  it('loads the queue through the data seam', async () => {
    const store = useOnboardingRequestsStore()

    await store.load()

    expect(store.loaded).toBe(true)
    expect(store.requests.length).toBeGreaterThan(0)
    expect(store.requests[0].legalName).toBe('Acme Logistics B.V.')
  })

  it('derives the four DELTA-2026086 §5 tab counts, summing to the whole register', async () => {
    const store = useOnboardingRequestsStore()

    await store.load()

    // Mock fixtures: 3 NeedsReview (needs action), 1 fresh SentBack (open),
    // 1 fresh Approved + 1 fresh Cancelled (recently closed), and 3 archived
    // rows — one by its own Archived status, two by the 14-day look-back. Plus
    // the my-systems pair, both Approved and closed inside the look-back,
    // which lands in recently closed too — 4 there, 11 in the register.
    expect(store.needsActionCount).toBe(3)
    expect(store.openCount).toBe(1)
    expect(store.recentlyClosedCount).toBe(4)
    expect(store.archivedCount).toBe(3)
    expect(store.needsReviewCount).toBe(3)
    expect(
      store.needsActionCount + store.openCount + store.recentlyClosedCount + store.archivedCount,
    ).toBe(store.requests.length)
  })

  it('does not refetch once loaded unless forced', async () => {
    const store = useOnboardingRequestsStore()
    await store.load()
    store.requests = []

    await store.load()
    expect(store.requests).toEqual([])

    await store.load({ force: true })
    expect(store.requests.length).toBeGreaterThan(0)
  })

  it('hands the admission summary back from approve, unchanged', async () => {
    const summary = {
      participantId: '99999999-9999-4999-8999-999999999999',
      identifiers: ['urn:iso6523:0106:68750110'],
      superseded: [],
    }
    vi.spyOn(onboardingDataSource, 'approve').mockResolvedValueOnce(summary)
    const store = useOnboardingRequestsStore()
    const requestId = '22222222-2222-2222-2222-222222222222'

    const admission = await store.approve(requestId, 'meets all criteria')

    expect(admission).toEqual(summary)
    expect(store.byId(requestId)).toBeDefined()
  })

  it('approve/reject/send-back refresh only the decided row, not the whole queue (COMP-1136)', async () => {
    const store = useOnboardingRequestsStore()
    await store.load()
    const listSpy = vi.spyOn(onboardingDataSource, 'listOnboardingRequests')
    const needsReviewIds = ['11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222']

    await store.reject(needsReviewIds[0], 'does not meet the criteria')
    await store.sendBack(needsReviewIds[1], 'please provide more evidence')

    expect(listSpy).not.toHaveBeenCalled()
    expect(store.byId(needsReviewIds[0])?.status).toBe('Declined')
    expect(store.byId(needsReviewIds[1])?.status).toBe('SentBack')
  })

  it('archives (re-reading only that row) then deletes (reloading the queue)', async () => {
    const store = useOnboardingRequestsStore()
    await store.load()
    const underReviewId = '11111111-1111-1111-1111-111111111111'

    await store.archive(underReviewId)
    // The archived row is still in the register, at its new status — the
    // refreshed queue is what moves it into the Archived tab.
    expect(store.byId(underReviewId)?.status).toBe('Archived')

    await store.deleteRequest(underReviewId)
    expect(store.byId(underReviewId)).toBeUndefined()
  })

  /// There is no unarchive verb, and the store is the last layer a screen
  /// could still reach one through.
  it('exposes no unarchive action', () => {
    const store = useOnboardingRequestsStore()

    expect('unarchive' in store).toBe(false)
  })

  it('flags and unflags without moving the request between queues or changing its status', async () => {
    const store = useOnboardingRequestsStore()
    await store.load()
    const sentBackId = '33333333-3333-3333-3333-333333333333'
    expect(store.byId(sentBackId)?.status).toBe('SentBack')
    const openCountBeforeFlag = store.openCount
    const needsActionCountBeforeFlag = store.needsActionCount

    await store.flag(sentBackId, 'Needs a second look')

    expect(store.byId(sentBackId)?.flaggedAt).toBeTruthy()
    expect(store.byId(sentBackId)?.flaggedReason).toBe('Needs a second look')
    expect(store.byId(sentBackId)?.status).toBe('SentBack')
    // A flag is one admin's annotation: it must not shift another admin's tab counts.
    expect(store.openCount).toBe(openCountBeforeFlag)
    expect(store.needsActionCount).toBe(needsActionCountBeforeFlag)

    await store.unflag(sentBackId)

    expect(store.byId(sentBackId)?.flaggedAt).toBeFalsy()
    expect(store.byId(sentBackId)?.status).toBe('SentBack')
    expect(store.openCount).toBe(openCountBeforeFlag)
    expect(store.needsActionCount).toBe(needsActionCountBeforeFlag)
  })

  it('sends a reminder and refreshes only the reminded row', async () => {
    const store = useOnboardingRequestsStore()
    await store.load()
    const needsReviewId = '11111111-1111-1111-1111-111111111111'
    const loadSpy = vi.spyOn(onboardingDataSource, 'listOnboardingRequests')

    await store.sendReminder(needsReviewId)

    expect(store.byId(needsReviewId)?.lastReminderAt).toBeTruthy()
    expect(loadSpy).not.toHaveBeenCalled()
  })

  it('sends a bulk reminder over a selection, reporting per-row success and failure', async () => {
    const store = useOnboardingRequestsStore()
    await store.load()
    const liveId = '11111111-1111-1111-1111-111111111111'
    const declinedId = '55555555-5555-5555-5555-555555555555'

    const results = await store.sendReminderBulk([liveId, declinedId])

    expect(results).toEqual([
      { requestId: liveId, ok: true },
      { requestId: declinedId, ok: false, error: expect.objectContaining({ message: expect.stringMatching(/Illegal transition/) }) },
    ])
    expect(store.byId(liveId)?.lastReminderAt).toBeTruthy()
    expect(store.byId(declinedId)?.lastReminderAt).toBeFalsy()
  })

  it('bulk-archives a selection, isolating a per-row failure and refreshing the queue once', async () => {
    const store = useOnboardingRequestsStore()
    await store.load()
    const underReviewId = '11111111-1111-1111-1111-111111111111' // NeedsReview: archivable
    const approvedId = '44444444-4444-4444-4444-444444444444' // already decided: not archivable
    const loadSpy = vi.spyOn(onboardingDataSource, 'listOnboardingRequests')

    const results = await store.archiveBulk([underReviewId, approvedId])

    expect(results).toEqual([
      { requestId: underReviewId, ok: true },
      { requestId: approvedId, ok: false, error: expect.objectContaining({ message: expect.stringMatching(/Illegal transition/) }) },
    ])
    expect(store.byId(underReviewId)?.status).toBe('Archived')
    expect(store.byId(approvedId)?.status).toBe('Approved')
    // The whole selection is one bulk action: it must refresh the queue once
    // at the end, not once per row (that would defeat the point of batching).
    expect(loadSpy).toHaveBeenCalledTimes(1)
  })

  it('bulk-deletes a selection, isolating a per-row failure and refreshing the queue once', async () => {
    const store = useOnboardingRequestsStore()
    await store.load()
    const underReviewId = '11111111-1111-1111-1111-111111111111'
    const approvedId = '44444444-4444-4444-4444-444444444444' // not Archived: not deletable
    await store.archive(underReviewId)
    const loadSpy = vi.spyOn(onboardingDataSource, 'listOnboardingRequests')

    const results = await store.deleteBulk([underReviewId, approvedId])

    expect(results).toEqual([
      { requestId: underReviewId, ok: true },
      { requestId: approvedId, ok: false, error: expect.objectContaining({ message: expect.stringMatching(/only be permanently deleted/) }) },
    ])
    expect(store.byId(underReviewId)).toBeUndefined()
    expect(store.byId(approvedId)).toBeDefined()
    // Installed after the setup archive() (which does its own refresh) so this
    // only counts the deleteBulk call's own single trailing refresh.
    expect(loadSpy).toHaveBeenCalledTimes(1)
  })

  // The signed terms are one criterion answered on the decision route, while the signature document itself keeps
  // its own verdict on the generic evidence route; neither reaches for a compliance route.
  it('routes the terms-and-conditions-accepted answer to the decision seam and the signature verdict to the evidence seam', async () => {
    const store = useOnboardingRequestsStore()
    const requestId = 'terms-routing-request'
    const signature = { id: 'terms-routing-signature', type: 'TermsAndConditionsSignature' } as Evidence
    const verifyDecision = vi.spyOn(onboardingDataSource, 'verifyDecision').mockResolvedValue()
    const approveEvidence = vi.spyOn(onboardingDataSource, 'approveEvidence').mockResolvedValue()
    const rejectEvidence = vi.spyOn(onboardingDataSource, 'rejectEvidence').mockResolvedValue()

    await store.verifyDecision(requestId, 'terms-and-conditions-accepted', 'Checked the signed terms')

    expect(verifyDecision).toHaveBeenCalledWith(requestId, 'terms-and-conditions-accepted', 'Checked the signed terms')
    expect(approveEvidence).not.toHaveBeenCalled()

    await store.recordEvidenceVerdict(requestId, signature, 'approve', 'Signed copy is legible')
    await store.recordEvidenceVerdict(requestId, signature, 'reject', 'Signature is from another person')

    expect(approveEvidence).toHaveBeenCalledWith(requestId, 'terms-routing-signature', 'Signed copy is legible')
    expect(rejectEvidence).toHaveBeenCalledWith(
      requestId,
      'terms-routing-signature',
      'Signature is from another person',
    )
    expect(verifyDecision).toHaveBeenCalledTimes(1)
    expect(Object.keys(onboardingDataSource).filter((name) => /compliance/i.test(name))).toEqual([])
  })

  it('records a failed load instead of leaving screens blank', async () => {
    vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockRejectedValueOnce(
      new ApiError(502, UNREACHABLE_DETAIL, 'upstream-unreachable'),
    )
    const store = useOnboardingRequestsStore()

    await store.load()

    expect(store.loadError).toBeInstanceOf(ApiError)
    expect((store.loadError as ApiError).code).toBe('upstream-unreachable')
    expect(store.loaded).toBe(false)
  })

  it('keeps a failed load as the error object, so the view shows it in the reader\'s language', async () => {
    vi.spyOn(onboardingDataSource, 'listOnboardingRequests')
      .mockRejectedValueOnce(new ApiError(502, UNREACHABLE_DETAIL, 'upstream-unreachable'))
      .mockRejectedValueOnce(new UpstreamTimeoutError(TIMEOUT_DETAIL))
    const store = useOnboardingRequestsStore()

    await store.load()
    expect(shownIn('nl-NL', store.loadError)).toBe(UNREACHABLE_NL)

    await store.load({ force: true })
    expect(store.loadError).toBeInstanceOf(UpstreamTimeoutError)
    expect(shownIn('en-GB', store.loadError)).toBe(TIMEOUT_EN)
  })

  it('keeps a failed bulk row\'s error as the error object, so the view shows it in the reader\'s language', async () => {
    const store = useOnboardingRequestsStore()
    await store.load()
    const first = '11111111-1111-1111-1111-111111111111'
    const second = '22222222-2222-2222-2222-222222222222'
    vi.spyOn(onboardingDataSource, 'sendReminder')
      .mockRejectedValueOnce(new ApiError(502, UNREACHABLE_DETAIL, 'upstream-unreachable'))
      .mockRejectedValueOnce(new UpstreamTimeoutError(TIMEOUT_DETAIL))

    const [unreachable, timedOut] = await store.sendReminderBulk([first, second])

    expect(unreachable?.error).toBeInstanceOf(ApiError)
    expect(shownIn('nl-NL', unreachable?.error)).toBe(UNREACHABLE_NL)
    expect(timedOut?.error).toBeInstanceOf(UpstreamTimeoutError)
    expect(shownIn('en-GB', timedOut?.error)).toBe(TIMEOUT_EN)
  })

  it('clears the failure on the next successful load', async () => {
    vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockRejectedValueOnce(
      new ApiError(502, UNREACHABLE_DETAIL, 'upstream-unreachable'),
    )
    const store = useOnboardingRequestsStore()
    await store.load()

    await store.load({ force: true })

    expect(store.loadError).toBeNull()
    expect(store.loaded).toBe(true)
    expect(store.requests.length).toBeGreaterThan(0)
  })

  it('keeps a session-expired failure quiet: the full-page re-login is already on its way', async () => {
    vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockRejectedValueOnce(
      new SessionExpiredError(),
    )
    const store = useOnboardingRequestsStore()

    await store.load()

    expect(store.loadError).toBeNull()
    expect(store.loaded).toBe(false)
  })

  describe('firstLoadPending', () => {
    const id = '11111111-1111-1111-1111-111111111111'

    it('is true before any read and while the first list read is in flight', async () => {
      let resolveList: (list: never[]) => void = () => {}
      vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockReturnValueOnce(
        new Promise((resolve) => (resolveList = resolve)),
      )
      const store = useOnboardingRequestsStore()
      expect(store.firstLoadPending).toBe(true)

      const loading = store.load()
      expect(store.firstLoadPending).toBe(true)

      resolveList([])
      await loading
      expect(store.firstLoadPending).toBe(false)
    })

    it('stays true when a single-row read lands before the first list read', async () => {
      const store = useOnboardingRequestsStore()

      await store.refreshOne(id)

      expect(store.requests.map((request) => request.id)).toEqual([id])
      expect(store.firstLoadPending).toBe(true)
    })

    it('is false after a failed first read, and true again while it is retried', async () => {
      vi.spyOn(onboardingDataSource, 'listOnboardingRequests')
        .mockRejectedValueOnce(new ApiError(502, UNREACHABLE_DETAIL, 'upstream-unreachable'))
        .mockReturnValueOnce(new Promise(() => {}))
      const store = useOnboardingRequestsStore()

      await store.load()
      expect(store.firstLoadPending).toBe(false)

      void store.load({ force: true })
      expect(store.firstLoadPending).toBe(true)
    })

    it('stays false during a forced reload once a full read has completed', async () => {
      const store = useOnboardingRequestsStore()
      await store.load()
      vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockReturnValueOnce(new Promise(() => {}))

      void store.load({ force: true })

      expect(store.loading).toBe(true)
      expect(store.firstLoadPending).toBe(false)
    })
  })

  describe('single-request writes re-read only their own row', () => {
    const id = '11111111-1111-1111-1111-111111111111'
    const evidence = wire.evidence({
      id: 'ev-1',
      type: 'Mandate',
      validationStatus: 'Pending',
      source: 'ByParticipant',
      createdAt: '2026-01-01T00:00:00Z',
    }) satisfies Evidence
    const addedNote = {
      id: 'n1',
      authorSub: '00000000-0000-4000-8000-000000000002',
      authorName: 'Admin',
      authorResolution: 'Known',
      text: 'a note',
      createdAt: '2026-01-02T03:04:05Z',
    } satisfies OnboardingNote
    const voidSeam = (name: VoidWriteSeam) => () => vi.spyOn(onboardingDataSource, name).mockResolvedValue()
    const actions: Array<[string, (s: ReturnType<typeof useOnboardingRequestsStore>) => Promise<unknown>, () => MockInstance]> = [
      ['verifyIdentifier', (s) => s.verifyIdentifier(id, 'i1', 'r'), voidSeam('verifyIdentifier')],
      ['rejectIdentifier', (s) => s.rejectIdentifier(id, 'i1', 'r'), voidSeam('rejectIdentifier')],
      ['verifyDecision', (s) => s.verifyDecision(id, 'd1', 'r'), voidSeam('verifyDecision')],
      ['rejectDecision', (s) => s.rejectDecision(id, 'd1', 'r'), voidSeam('rejectDecision')],
      ['approveEvidence', (s) => s.approveEvidence(id, 'ev-1', 'r'), voidSeam('approveEvidence')],
      ['rejectEvidence', (s) => s.rejectEvidence(id, 'ev-1', 'r'), voidSeam('rejectEvidence')],
      ['expireEvidence', (s) => s.expireEvidence(id, 'ev-1', 'r'), voidSeam('expireEvidence')],
      ['recordEvidenceVerdict approve', (s) => s.recordEvidenceVerdict(id, evidence, 'approve', 'r'), voidSeam('approveEvidence')],
      ['recordEvidenceVerdict reject', (s) => s.recordEvidenceVerdict(id, evidence, 'reject', 'r'), voidSeam('rejectEvidence')],
      ['recordEvidenceVerdict expire', (s) => s.recordEvidenceVerdict(id, evidence, 'expire', 'r'), voidSeam('expireEvidence')],
      ['flag', (s) => s.flag(id, 'why'), voidSeam('flag')],
      ['unflag', (s) => s.unflag(id), voidSeam('unflag')],
      ['sendReminder', (s) => s.sendReminder(id), voidSeam('sendReminder')],
      ['addNote', (s) => s.addNote(id, 'a note'), () => vi.spyOn(onboardingDataSource, 'addNote').mockResolvedValue(addedNote)],
      ['archive', (s) => s.archive(id), voidSeam('archive')],
    ]

    it.each(actions)('%s reads back one request and one evaluation, and no list', async (_name, run, stubSeam) => {
      const store = useOnboardingRequestsStore()
      await store.load()
      const base = store.byId(id)!
      const fresh = {
        ...base,
        status: 'SentBack' as const,
        flaggedAt: '2026-01-02T03:04:05Z',
        flaggedReason: 'stub flag',
        lastReminderAt: '2026-02-03T04:05:06Z',
        legalName: 'Fresh from the server',
        evidenceDetails: {
          type: 'EHerkenning' as const,
          matched: false,
          flagged: true,
          status: 'Rejected' as const,
          assuranceLevel: null,
          verifiedAt: '2026-01-02T03:04:05Z',
          details: {},
        },
      }
      const seam = stubSeam()
      const list = vi.spyOn(onboardingDataSource, 'listOnboardingRequests')
      const get = vi.spyOn(onboardingDataSource, 'getOnboardingRequest').mockResolvedValue(fresh)
      const evaluation = vi
        .spyOn(onboardingDataSource, 'getEvaluation')
        .mockResolvedValue({ rollup: 'ATTENTION', checks: [], attributeRequirements: [] } satisfies Evaluation)

      await run(store)

      expect(seam).toHaveBeenCalledTimes(1)
      expect(list).toHaveBeenCalledTimes(0)
      expect(get).toHaveBeenCalledTimes(1)
      expect(get).toHaveBeenCalledWith(id)
      expect(evaluation).toHaveBeenCalledTimes(1)
      expect(evaluation).toHaveBeenCalledWith(id)
      const row = store.byId(id)
      expect(row?.status).toBe('SentBack')
      expect(row?.flaggedAt).toBe('2026-01-02T03:04:05Z')
      expect(row?.flaggedReason).toBe('stub flag')
      expect(row?.lastReminderAt).toBe('2026-02-03T04:05:06Z')
      expect(row?.legalName).toBe('Fresh from the server')
      expect(row?.rollup).toBe('ATTENTION')
      expect(row?.evidenceDetails).toEqual(fresh.evidenceDetails)
      expect(row?.evidenceDetails).not.toEqual(base.evidenceDetails)
    })

    it.each(['Approved', 'Declined', 'Cancelled', 'Archived'] as const)(
      'refreshOne gives a %s request no rollup, as the list does, even though the evaluation read returns one',
      async (status) => {
        const store = useOnboardingRequestsStore()
        await store.load()
        vi.spyOn(onboardingDataSource, 'getOnboardingRequest').mockResolvedValue({ ...store.byId(id)!, status })
        vi.spyOn(onboardingDataSource, 'getEvaluation').mockResolvedValue({ rollup: 'ATTENTION' } as never)

        await store.refreshOne(id)

        expect(store.byId(id)?.status).toBe(status)
        expect(store.byId(id)?.rollup).toBeNull()
      },
    )

    it('refreshOne keeps what it read, so a screen can show it without reading again', async () => {
      const store = useOnboardingRequestsStore()
      await store.load()
      const fresh = { ...store.byId(id)!, legalName: 'Fresh from the server' }
      const evaluation = { rollup: 'ATTENTION' } as never
      vi.spyOn(onboardingDataSource, 'getOnboardingRequest').mockResolvedValue(fresh)
      vi.spyOn(onboardingDataSource, 'getEvaluation').mockResolvedValue(evaluation)

      await store.refreshOne(id)

      expect(store.readBack(id)).toEqual({ request: fresh, evaluation })
    })

    it('refreshOne drops an earlier read when the request now reads back as nothing', async () => {
      const store = useOnboardingRequestsStore()
      await store.load()
      await store.refreshOne(id)
      expect(store.readBack(id)).toBeDefined()
      vi.spyOn(onboardingDataSource, 'getOnboardingRequest').mockResolvedValue(undefined)

      await store.refreshOne(id)

      expect(store.readBack(id)).toBeUndefined()
    })

    it('keeps a refreshed verifyDecision row when a slower list load lands afterwards', async () => {
      const store = useOnboardingRequestsStore()
      await store.load()
      const staleList = (await onboardingDataSource.listOnboardingRequests()).map((row) => ({ ...row }))
      let release!: (rows: typeof staleList) => void
      const held = new Promise<typeof staleList>((r) => {
        release = r
      })
      vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockReturnValueOnce(held)
      const inFlight = store.load({ force: true })
      vi.spyOn(onboardingDataSource, 'verifyDecision').mockResolvedValue()
      vi.spyOn(onboardingDataSource, 'getOnboardingRequest').mockResolvedValue({
        ...store.byId(id)!,
        legalName: 'Refreshed by verifyDecision',
      })

      await store.verifyDecision(id, 'd1', 'r')
      release(staleList)
      await inFlight

      expect(store.byId(id)?.legalName).toBe('Refreshed by verifyDecision')
    })

    it.each([
      ['deleteRequest', (s: ReturnType<typeof useOnboardingRequestsStore>) => s.deleteRequest(id)],
      ['sendReminderBulk', (s: ReturnType<typeof useOnboardingRequestsStore>) => s.sendReminderBulk([id])],
      ['archiveBulk', (s: ReturnType<typeof useOnboardingRequestsStore>) => s.archiveBulk([id])],
      ['deleteBulk', (s: ReturnType<typeof useOnboardingRequestsStore>) => s.deleteBulk([id])],
    ])('%s still reloads the full list exactly once', async (_name, run) => {
      const store = useOnboardingRequestsStore()
      await store.load()
      await store.archive(id)
      const list = vi.spyOn(onboardingDataSource, 'listOnboardingRequests')

      await run(store)

      expect(list).toHaveBeenCalledTimes(1)
    })
  })

  describe('a write that succeeded but whose re-read failed', () => {
    const id = '11111111-1111-1111-1111-111111111111'
    const summary = {
      participantId: '99999999-9999-4999-8999-999999999999',
      identifiers: ['urn:iso6523:0106:68750110'],
      superseded: [],
    }

    it('archive resolves and records loadError when getOnboardingRequest rejects', async () => {
      const store = useOnboardingRequestsStore()
      const failure = new Error('re-read failed')
      const write = vi.spyOn(onboardingDataSource, 'archive').mockResolvedValue(undefined)
      vi.spyOn(onboardingDataSource, 'getOnboardingRequest').mockRejectedValue(failure)

      await expect(store.archive(id)).resolves.toBeUndefined()

      expect(write).toHaveBeenCalledTimes(1)
      expect(store.loadError).toBe(failure)
    })

    it('flag resolves and records loadError when getEvaluation rejects', async () => {
      const store = useOnboardingRequestsStore()
      const failure = new Error('evaluation failed')
      vi.spyOn(onboardingDataSource, 'flag').mockResolvedValue(undefined)
      vi.spyOn(onboardingDataSource, 'getEvaluation').mockRejectedValue(failure)

      await expect(store.flag(id, 'why')).resolves.toBeUndefined()

      expect(store.loadError).toBe(failure)
    })

    it('approve resolves with its admission summary and records loadError', async () => {
      const store = useOnboardingRequestsStore()
      const failure = new Error('re-read failed')
      vi.spyOn(onboardingDataSource, 'approve').mockResolvedValue(summary)
      vi.spyOn(onboardingDataSource, 'getOnboardingRequest').mockRejectedValue(failure)

      await expect(store.approve(id, 'ok')).resolves.toEqual(summary)

      expect(store.loadError).toBe(failure)
    })

    it('stays quiet when the re-read fails because the session expired', async () => {
      const store = useOnboardingRequestsStore()
      vi.spyOn(onboardingDataSource, 'archive').mockResolvedValue(undefined)
      vi.spyOn(onboardingDataSource, 'getOnboardingRequest').mockRejectedValue(new SessionExpiredError())

      await expect(store.archive(id)).resolves.toBeUndefined()

      expect(store.loadError).toBeNull()
    })

    it('still rejects when the write itself rejects, leaving loadError untouched', async () => {
      const store = useOnboardingRequestsStore()
      const failure = new Error('write failed')
      const priorError = new Error('earlier load failed')
      vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockRejectedValueOnce(priorError)
      await store.load()
      expect(store.loadError).toBe(priorError)
      vi.spyOn(onboardingDataSource, 'archive').mockRejectedValue(failure)
      const get = vi.spyOn(onboardingDataSource, 'getOnboardingRequest')

      await expect(store.archive(id)).rejects.toBe(failure)

      expect(get).not.toHaveBeenCalled()
      expect(store.loadError).toBe(priorError)
    })
  })

  describe('ordering of a list read against a single-row refresh', () => {
    const decidedId = '11111111-1111-1111-1111-111111111111'

    function deferred<T>() {
      let resolve!: (value: T) => void
      const promise = new Promise<T>((r) => {
        resolve = r
      })
      return { promise, resolve }
    }

    /** Loads, then holds the next list response open while a decision lands. */
    async function decideWhileListIsInFlight() {
      const store = useOnboardingRequestsStore()
      await store.load()
      const staleList = (await onboardingDataSource.listOnboardingRequests()).map((row) => ({
        ...row,
      }))
      const held = deferred<typeof staleList>()
      vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockReturnValueOnce(held.promise)
      const inFlight = store.load({ force: true })
      await store.reject(decidedId, 'does not meet the criteria')
      return { store, staleList, held, inFlight }
    }

    it('never replaces a fresher decided row with an older list response', async () => {
      const { store, staleList, held, inFlight } = await decideWhileListIsInFlight()
      const decided = store.byId(decidedId)
      expect(decided?.status).toBe('Declined')
      // The list's copy of the row must disagree on the rollup too, or the rollup assertion below
      // cannot tell the list's value from the decided row's.
      const staleRow = staleList.find((row) => row.id === decidedId)!
      staleRow.rollup = decided?.rollup === 'WAITING' ? 'ATTENTION' : 'WAITING'
      expect(staleRow.rollup).not.toEqual(decided?.rollup)

      held.resolve(staleList)
      await inFlight

      expect(store.byId(decidedId)?.status).toBe('Declined')
      expect(store.byId(decidedId)?.rollup).toEqual(decided?.rollup)
    })

    it('still applies the list to every other row, including added and omitted rows', async () => {
      const { store, staleList, held, inFlight } = await decideWhileListIsInFlight()
      const otherId = '22222222-2222-2222-2222-222222222222'
      const omittedId = '33333333-3333-3333-3333-333333333333'
      const addedId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
      const template = staleList.find((row) => row.id === otherId)!
      const next = staleList
        .filter((row) => row.id !== omittedId)
        .map((row) => (row.id === otherId ? { ...row, legalName: 'Renamed by list' } : row))
      next.push({ ...template, id: addedId, legalName: 'Added by list' })

      held.resolve(next)
      await inFlight

      expect(store.byId(otherId)?.legalName).toBe('Renamed by list')
      expect(store.byId(omittedId)).toBeUndefined()
      expect(store.byId(addedId)?.legalName).toBe('Added by list')
      expect(store.byId(decidedId)?.status).toBe('Declined')
    })

    it('lets a list that began after the decision replace the row', async () => {
      const { store, staleList, held, inFlight } = await decideWhileListIsInFlight()
      held.resolve(staleList)
      await inFlight
      const later = staleList.map((row) =>
        row.id === decidedId ? { ...row, legalName: 'Later list value' } : row,
      )
      vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockResolvedValueOnce(later)

      await store.load({ force: true })

      expect(store.byId(decidedId)?.legalName).toBe('Later list value')
    })
  })
})
