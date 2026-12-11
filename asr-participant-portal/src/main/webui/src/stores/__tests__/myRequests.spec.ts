import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

import { ApiError, ConflictError, SessionExpiredError, UpstreamTimeoutError, onboardingDataSource } from '@/data'
import type { OnboardingRequest } from '@/data'
import { ctnOnboarding, type OnboardingEdit } from '@/data/ctnOnboarding'
import { resetMockOnboardingData, seedMockAwaitingHolderRequests } from '@/data/mock'
import { useAuthStore } from '@/stores/auth'
import { useMyRequestsStore, type SaveEdits } from '@basic-data-infrastructure/participant-portal/stores/myRequests.ts'
import { i18n } from '@/i18n'
import { errorMessage } from '@/lib/errorTranslations'

const UNREACHABLE_DETAIL = 'The backend is unreachable'
const TIMEOUT_DETAIL = 'The backend did not answer in time'
const UNREACHABLE_NL = 'De server is op dit moment niet bereikbaar. Probeer het later opnieuw.'
const TIMEOUT_EN =
  'The server did not answer in time. Your action may still have been processed; check before you try again.'
const unreachable = () => new ApiError(502, UNREACHABLE_DETAIL, 'upstream-unreachable')
const timedOut = () => new UpstreamTimeoutError(TIMEOUT_DETAIL)

/** The save callback the wizard hands the store: the association's own edit endpoint, as ApplicationWizardView does. */
function saving(edit: OnboardingEdit): SaveEdits {
  return (requestId) => ctnOnboarding.editMyOnboardingRequest(requestId, edit)
}

/** What a view renders for `error` in `locale`, through the same helper every view uses. */
function shownIn(locale: 'en-GB' | 'nl-NL', error: unknown): string {
  i18n.global.locale.value = locale
  return errorMessage(i18n.global.t, i18n.global.te, error)
}

describe('myRequests store', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    // The write tests mutate the shared mock queue; reseed so each starts clean.
    resetMockOnboardingData()
    // Restore any persistent seam spies so a mock never bleeds into the next test.
    vi.restoreAllMocks()
  })

  afterEach(() => {
    i18n.global.locale.value = 'en-GB'
  })

  describe('keeps a failure as the error object, so the view shows it in the reader\'s language', () => {
    it('for a list load', async () => {
      vi.spyOn(onboardingDataSource, 'listMyOnboardingRequests')
        .mockRejectedValueOnce(unreachable())
        .mockRejectedValueOnce(timedOut())
      const store = useMyRequestsStore()

      await store.load()
      expect(store.loadError).toBeInstanceOf(ApiError)
      expect(shownIn('nl-NL', store.loadError)).toBe(UNREACHABLE_NL)

      await store.load({ force: true })
      expect(store.loadError).toBeInstanceOf(UpstreamTimeoutError)
      expect(shownIn('en-GB', store.loadError)).toBe(TIMEOUT_EN)
    })

    it('for a single-request load', async () => {
      vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest')
        .mockRejectedValueOnce(unreachable())
        .mockRejectedValueOnce(timedOut())
      const store = useMyRequestsStore()

      await store.loadOne('draft-1')
      expect(store.currentError).toBeInstanceOf(ApiError)
      expect(shownIn('nl-NL', store.currentError)).toBe(UNREACHABLE_NL)

      await store.loadOne('draft-1')
      expect(store.currentError).toBeInstanceOf(UpstreamTimeoutError)
      expect(shownIn('en-GB', store.currentError)).toBe(TIMEOUT_EN)
    })

    it('for a guarded write', async () => {
      vi.spyOn(onboardingDataSource, 'cancelMyOnboardingRequest')
        .mockRejectedValueOnce(unreachable())
        .mockRejectedValueOnce(timedOut())
      const store = useMyRequestsStore()

      expect(await store.cancel('draft-1')).toBe(false)
      expect(store.currentError).toBeInstanceOf(ApiError)
      expect(shownIn('nl-NL', store.currentError)).toBe(UNREACHABLE_NL)

      expect(await store.cancel('draft-1')).toBe(false)
      expect(store.currentError).toBeInstanceOf(UpstreamTimeoutError)
      expect(shownIn('en-GB', store.currentError)).toBe(TIMEOUT_EN)
    })

    it('for a refused holder answer', async () => {
      const [a] = seedMockAwaitingHolderRequests(1)
      const store = useMyRequestsStore()
      await store.load()
      vi.spyOn(onboardingDataSource, 'confirmHolderOnboardingRequest')
        .mockRejectedValueOnce(unreachable())
        .mockRejectedValueOnce(timedOut())

      expect(await store.answerHolder([{ requestId: a!.id!, accept: true }])).toBe('unsaved')
      expect(store.holderError).toBeInstanceOf(ApiError)
      expect(shownIn('nl-NL', store.holderError)).toBe(UNREACHABLE_NL)

      expect(await store.answerHolder([{ requestId: a!.id!, accept: true }])).toBe('unsaved')
      expect(store.holderError).toBeInstanceOf(UpstreamTimeoutError)
      expect(shownIn('en-GB', store.holderError)).toBe(TIMEOUT_EN)
    })
  })

  it('starts empty and unloaded', () => {
    const store = useMyRequestsStore()

    expect(store.requests).toEqual([])
    expect(store.loaded).toBe(false)
  })

  it('loads the caller\'s own requests through the owner-scoped seam', async () => {
    const spy = vi.spyOn(onboardingDataSource, 'listMyOnboardingRequests')
    const store = useMyRequestsStore()

    await store.load()

    expect(spy).toHaveBeenCalledOnce()
    expect(store.loaded).toBe(true)
    expect(store.requests.length).toBeGreaterThan(0)
  })

  it('does not refetch once loaded unless forced', async () => {
    const store = useMyRequestsStore()
    await store.load()
    store.requests = []

    await store.load()
    expect(store.requests).toEqual([])

    await store.load({ force: true })
    expect(store.requests.length).toBeGreaterThan(0)
  })

  it('records a failed list load instead of leaving the page blank', async () => {
    vi.spyOn(onboardingDataSource, 'listMyOnboardingRequests').mockRejectedValueOnce(
      new ApiError(502, UNREACHABLE_DETAIL, 'upstream-unreachable'),
    )
    const store = useMyRequestsStore()

    await store.load()

    expect(store.loadError).toHaveProperty('code', 'upstream-unreachable')
    expect(store.loaded).toBe(false)
  })

  it('treats a 403 list load as no owned requests, not a failure (a caller who never earned the requestor role)', async () => {
    vi.spyOn(onboardingDataSource, 'listMyOnboardingRequests').mockRejectedValueOnce(
      new ApiError(403, 'Access denied'),
    )
    const store = useMyRequestsStore()

    await store.load()

    expect(store.loadError).toBeNull()
    expect(store.loaded).toBe(true)
    expect(store.requests).toEqual([])
  })

  it('skips the call entirely for an authenticated caller the auth store already knows is not a requestor', async () => {
    const auth = useAuthStore()
    auth.status = 'authenticated'
    auth.user = { name: 'Pieter', roles: ['user'], locale: null }
    const list = vi.spyOn(onboardingDataSource, 'listMyOnboardingRequests')
    const store = useMyRequestsStore()

    await store.load()

    expect(list).not.toHaveBeenCalled()
    expect(store.loadError).toBeNull()
    expect(store.loaded).toBe(true)
    expect(store.requests).toEqual([])
  })

  it('keeps a session-expired list failure quiet', async () => {
    vi.spyOn(onboardingDataSource, 'listMyOnboardingRequests').mockRejectedValueOnce(
      new SessionExpiredError(),
    )
    const store = useMyRequestsStore()

    await store.load()

    expect(store.loadError).toBeNull()
    expect(store.loaded).toBe(false)
  })

  it('loads a single owner-scoped request into the current slot', async () => {
    const spy = vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest')
    const store = useMyRequestsStore()
    const [first] = await onboardingDataSource.listMyOnboardingRequests()

    await store.loadOne(first.id!)

    expect(spy).toHaveBeenCalledWith(first.id)
    expect(store.currentLoaded).toBe(true)
    expect(store.current?.id).toBe(first.id)
  })

  it('drops the previous request from the current slot while a different one loads', async () => {
    const store = useMyRequestsStore()
    const [first, second] = await onboardingDataSource.listMyOnboardingRequests()
    await store.loadOne(first.id!)
    let resolve!: (value: OnboardingRequest) => void
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockReturnValue(
      new Promise<OnboardingRequest>((r) => (resolve = r)),
    )

    const pending = store.loadOne(second.id!)

    expect(store.current).toBeUndefined()
    expect(store.currentLoaded).toBe(false)
    resolve(second)
    await pending
    expect(store.current?.id).toBe(second.id)
  })

  it('keeps the current request while the same id reloads', async () => {
    const store = useMyRequestsStore()
    const [first] = await onboardingDataSource.listMyOnboardingRequests()
    await store.loadOne(first.id!)
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockReturnValue(
      new Promise<OnboardingRequest>(() => {}),
    )

    void store.loadOne(first.id!)

    expect(store.current?.id).toBe(first.id)
  })

  it('ignores a late response for a request that is no longer the latest asked for', async () => {
    const store = useMyRequestsStore()
    const [first, second] = await onboardingDataSource.listMyOnboardingRequests()
    let resolveFirst!: (value: OnboardingRequest) => void
    const spy = vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest')
    spy.mockReturnValueOnce(new Promise<OnboardingRequest>((r) => (resolveFirst = r)))
    spy.mockResolvedValueOnce(second)

    const slow = store.loadOne(first.id!)
    await store.loadOne(second.id!)
    resolveFirst(first)
    await slow

    expect(store.current?.id).toBe(second.id)
  })

  it('reports a loaded-but-absent request as not found (undefined current)', async () => {
    const store = useMyRequestsStore()

    await store.loadOne('00000000-0000-0000-0000-000000000000')

    expect(store.currentLoaded).toBe(true)
    expect(store.current).toBeUndefined()
    expect(store.currentError).toBeNull()
  })

  async function sentBackId(): Promise<string> {
    const requests = await onboardingDataSource.listMyOnboardingRequests()
    return requests.find((request) => request.status === 'SentBack')!.id!
  }

  it('saves edits for later (per-country PUT) and reloads the current request', async () => {
    const put = vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest')
    const store = useMyRequestsStore()
    const id = await sentBackId()

    const ok = await store.saveForLater(id, saving({
      country: 'NL',
      request: { legalName: 'Corrected NV', applicantName: 'Marie Dubois' },
    }))

    expect(ok).toBe(true)
    expect(put).toHaveBeenCalledWith(
      id,
      expect.objectContaining({
        country: 'NL',
        request: expect.objectContaining({ legalName: 'Corrected NV' }),
      }),
    )
    expect(store.current?.legalName).toBe('Corrected NV')
    expect(store.current?.status).toBe('SentBack')
  })

  it('submits by saving then transitioning Created/InProgress to NeedsReview', async () => {
    const put = vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest').mockResolvedValue()
    const post = vi.spyOn(onboardingDataSource, 'submitMyOnboardingRequest').mockResolvedValue()
    // No Draft in the shared fixtures: drive the store off a Draft id and let the
    // post-transition reload report the Submitted the /submit produced.
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue({
      id: 'draft-1',
      status: 'NeedsReview',
      legalName: 'Corrected NV',
    } as OnboardingRequest)
    const store = useMyRequestsStore()

    const ok = await store.submit('draft-1', saving({
      country: 'NL',
      request: { legalName: 'Corrected NV', applicantName: 'Marie Dubois' },
    }))

    expect(ok).toBe(true)
    expect(post).toHaveBeenCalledWith('draft-1')
    // The edit must land before the transition, never a submit of the stale draft.
    expect(put.mock.invocationCallOrder[0]).toBeLessThan(post.mock.invocationCallOrder[0])
    expect(store.current?.status).toBe('NeedsReview')
  })

  it('does not submit when the pre-submit save fails', async () => {
    vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest').mockRejectedValueOnce(
      new ApiError(409, 'Cannot edit a request in status Approved'),
    )
    const post = vi.spyOn(onboardingDataSource, 'submitMyOnboardingRequest')
    const store = useMyRequestsStore()

    const ok = await store.submit('draft-1', saving({
      country: 'NL',
      request: { legalName: 'X', applicantName: 'Y' },
    }))

    expect(ok).toBe(false)
    expect(post).not.toHaveBeenCalled()
    expect(store.currentError).toHaveProperty('message', 'Cannot edit a request in status Approved')
  })

  it('records the named submit blockers a refusal carries', async () => {
    vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest').mockResolvedValueOnce()
    vi.spyOn(onboardingDataSource, 'submitMyOnboardingRequest').mockRejectedValueOnce(
      new ConflictError('Submit is blocked by unmet onboarding requirements', [
        {
          checkId: 'address.line1-present',
          messageKey: 'onboarding.evaluation.address.line1-present',
          message: 'A registered office address line is required.',
        },
      ]),
    )
    const store = useMyRequestsStore()

    const ok = await store.submit('draft-1', saving({
      country: 'NL',
      request: { legalName: 'X', applicantName: 'Y' },
    }))

    expect(ok).toBe(false)
    expect(store.currentBlockers).toEqual([
      {
        checkId: 'address.line1-present',
        messageKey: 'onboarding.evaluation.address.line1-present',
        message: 'A registered office address line is required.',
      },
    ])
  })

  it('clears stale blockers on the next write', async () => {
    vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest').mockResolvedValueOnce()
    vi.spyOn(onboardingDataSource, 'submitMyOnboardingRequest').mockRejectedValueOnce(
      new ConflictError('blocked', [
        { checkId: 'address.line1-present', message: 'A registered office address line is required.' },
      ]),
    )
    const store = useMyRequestsStore()
    await store.submit('draft-1', saving({ country: 'NL', request: { legalName: 'X', applicantName: 'Y' } }))
    expect(store.currentBlockers).toHaveLength(1)

    vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest').mockResolvedValueOnce()
    await store.saveForLater('draft-1', saving({ country: 'NL', request: { legalName: 'X', applicantName: 'Y' } }))

    expect(store.currentBlockers).toEqual([])
  })

  it('saves the same request it then submits or resubmits', async () => {
    vi.spyOn(onboardingDataSource, 'submitMyOnboardingRequest').mockResolvedValueOnce()
    vi.spyOn(onboardingDataSource, 'resubmitMyOnboardingRequest').mockResolvedValueOnce()
    const save = vi.fn<SaveEdits>().mockResolvedValue(undefined)
    const store = useMyRequestsStore()

    await store.submit('draft-1', save)
    await store.resubmit('sent-back-1', save)
    await store.saveForLater('draft-2', save)

    expect(save.mock.calls).toEqual([['draft-1'], ['sent-back-1'], ['draft-2']])
    expect(onboardingDataSource.submitMyOnboardingRequest).toHaveBeenCalledWith('draft-1')
    expect(onboardingDataSource.resubmitMyOnboardingRequest).toHaveBeenCalledWith('sent-back-1')
  })

  it('resubmits by saving then transitioning SentBack to NeedsReview', async () => {
    const put = vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest')
    const post = vi.spyOn(onboardingDataSource, 'resubmitMyOnboardingRequest')
    const store = useMyRequestsStore()
    const id = await sentBackId()

    const ok = await store.resubmit(id, saving({
      country: 'NL',
      request: { legalName: 'Corrected NV', applicantName: 'Marie Dubois' },
    }))

    expect(ok).toBe(true)
    expect(put).toHaveBeenCalled()
    expect(post).toHaveBeenCalled()
    // The transition only succeeds if the edit landed first (mock guards state).
    expect(store.current?.status).toBe('NeedsReview')
  })

  it('records a save failure and leaves the request untransitioned', async () => {
    vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest').mockRejectedValueOnce(
      new ApiError(409, 'Cannot edit a request in status Approved'),
    )
    const store = useMyRequestsStore()
    const id = await sentBackId()

    const ok = await store.saveForLater(id, saving({
      country: 'NL',
      request: { legalName: 'X', applicantName: 'Y' },
    }))

    expect(ok).toBe(false)
    expect(store.currentError).toHaveProperty('message', 'Cannot edit a request in status Approved')
  })

  // Cancel goes through the same error-handling guard as every other
  // applicant write, rather than bypassing it and leaving a rejection
  // unhandled.
  it('withdraws a request and reloads the owner-scoped list', async () => {
    const del = vi.spyOn(onboardingDataSource, 'cancelMyOnboardingRequest')
    const store = useMyRequestsStore()
    await store.load()
    const [first] = await onboardingDataSource.listMyOnboardingRequests()

    const ok = await store.cancel(first.id!)

    expect(ok).toBe(true)
    expect(del).toHaveBeenCalledWith(first.id)
    expect(store.requests.find((r) => r.id === first.id)?.status).toBe('Cancelled')
  })

  // The list is cached and load() short-circuits once loaded, so a write that
  // only reloaded the single `current` slot would leave the applicant looking
  // at the pre-submit status until they navigated into the detail page.
  it('leaves the cached list entry at the status a submit produced', async () => {
    const list = vi
      .spyOn(onboardingDataSource, 'listMyOnboardingRequests')
      .mockResolvedValue([
        { id: 'draft-1', status: 'InProgress', legalName: 'Acme B.V.' } as OnboardingRequest,
      ])
    vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest').mockResolvedValue()
    vi.spyOn(onboardingDataSource, 'submitMyOnboardingRequest').mockResolvedValue()
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue({
      id: 'draft-1',
      status: 'NeedsReview',
      legalName: 'Acme B.V.',
    } as OnboardingRequest)
    const store = useMyRequestsStore()
    await store.load()

    const ok = await store.submit('draft-1', saving({
      country: 'NL',
      request: { legalName: 'Acme B.V.', applicantName: 'Anneke de Vries' },
    }))

    expect(ok).toBe(true)
    expect(store.requests.find((request) => request.id === 'draft-1')?.status).toBe('NeedsReview')
    // The fresh row comes from the write's own reload, not a second list fetch.
    expect(list).toHaveBeenCalledOnce()
  })

  it('keeps the list short-circuit after a submit — a bare load() refetches nothing', async () => {
    const list = vi
      .spyOn(onboardingDataSource, 'listMyOnboardingRequests')
      .mockResolvedValue([
        { id: 'draft-1', status: 'InProgress', legalName: 'Acme B.V.' } as OnboardingRequest,
      ])
    vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest').mockResolvedValue()
    vi.spyOn(onboardingDataSource, 'submitMyOnboardingRequest').mockResolvedValue()
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue({
      id: 'draft-1',
      status: 'NeedsReview',
    } as OnboardingRequest)
    const store = useMyRequestsStore()
    await store.load()
    await store.submit('draft-1', saving({
      country: 'NL',
      request: { legalName: 'Acme B.V.', applicantName: 'Anneke de Vries' },
    }))

    await store.load()

    expect(list).toHaveBeenCalledOnce()
    expect(store.requests.find((request) => request.id === 'draft-1')?.status).toBe('NeedsReview')
  })

  it('leaves the cached list untouched when the submit is refused', async () => {
    vi.spyOn(onboardingDataSource, 'listMyOnboardingRequests').mockResolvedValue([
      { id: 'draft-1', status: 'InProgress', legalName: 'Acme B.V.' } as OnboardingRequest,
    ])
    vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest').mockResolvedValue()
    vi.spyOn(onboardingDataSource, 'submitMyOnboardingRequest').mockRejectedValueOnce(
      new ConflictError('Submit is blocked by unmet onboarding requirements', [
        { checkId: 'address.line1-present', message: 'A registered office address line is required.' },
      ]),
    )
    const store = useMyRequestsStore()
    await store.load()

    const ok = await store.submit('draft-1', saving({
      country: 'NL',
      request: { legalName: 'Acme B.V.', applicantName: 'Anneke de Vries' },
    }))

    expect(ok).toBe(false)
    expect(store.requests.find((request) => request.id === 'draft-1')?.status).toBe('InProgress')
    expect(store.currentError).toHaveProperty('message', 'Submit is blocked by unmet onboarding requirements')
    expect(store.currentBlockers).toHaveLength(1)
  })

  it('leaves the cached list entry at the status a resubmit produced', async () => {
    const list = vi.spyOn(onboardingDataSource, 'listMyOnboardingRequests')
    const store = useMyRequestsStore()
    await store.load()
    const id = await sentBackId()
    const callsAfterSetup = list.mock.calls.length

    const ok = await store.resubmit(id, saving({
      country: 'NL',
      request: { legalName: 'Corrected NV', applicantName: 'Marie Dubois' },
    }))

    expect(ok).toBe(true)
    expect(store.requests.find((request) => request.id === id)?.status).toBe('NeedsReview')
    expect(list.mock.calls.length).toBe(callsAfterSetup)
  })

  it('records a cancel failure instead of an unhandled rejection', async () => {
    vi.spyOn(onboardingDataSource, 'cancelMyOnboardingRequest').mockRejectedValueOnce(
      new ConflictError('Cannot cancel a request already decided', []),
    )
    const store = useMyRequestsStore()

    const ok = await store.cancel('draft-1')

    expect(ok).toBe(false)
    expect(store.currentError).toHaveProperty('message', 'Cannot cancel a request already decided')
  })

  it('keeps a session-expired cancel failure quiet', async () => {
    vi.spyOn(onboardingDataSource, 'cancelMyOnboardingRequest').mockRejectedValueOnce(
      new SessionExpiredError(),
    )
    const store = useMyRequestsStore()

    const ok = await store.cancel('draft-1')

    expect(ok).toBe(false)
    expect(store.currentError).toBeNull()
  })

  describe('answering requests awaiting holder confirmation', () => {
    it('lists exactly the requests the service marked as awaiting', async () => {
      const [first, second] = seedMockAwaitingHolderRequests(2)
      const store = useMyRequestsStore()

      await store.load()

      expect(store.awaitingHolder.map((request) => request.id)).toEqual([first!.id, second!.id])
    })

    /** Makes the second confirm call fail with a 409, as the service does for a row answered elsewhere. */
    function refuseSecondConfirm() {
      const real = onboardingDataSource.confirmHolderOnboardingRequest.bind(onboardingDataSource)
      let calls = 0
      vi.spyOn(onboardingDataSource, 'confirmHolderOnboardingRequest').mockImplementation(async (id) => {
        calls += 1
        if (calls === 2) throw new ConflictError('already answered')
        return real(id)
      })
    }

    it('combines the notice across a refused batch and its retry', async () => {
      const [a, b, c] = seedMockAwaitingHolderRequests(3)
      const store = useMyRequestsStore()
      await store.load()
      refuseSecondConfirm()

      expect(
        await store.answerHolder([
          { requestId: a!.id!, accept: true },
          { requestId: b!.id!, accept: true },
        ]),
      ).toBe('unsaved')
      expect(await store.answerHolder([{ requestId: c!.id!, accept: true }])).toBe('saved')

      expect(store.holderToast?.added).toEqual([a!.legalName, c!.legalName])
    })

    it('names only the next batch once the notice was dismissed', async () => {
      const [a, b, c] = seedMockAwaitingHolderRequests(3)
      const store = useMyRequestsStore()
      await store.load()
      refuseSecondConfirm()
      await store.answerHolder([
        { requestId: a!.id!, accept: true },
        { requestId: b!.id!, accept: true },
      ])

      store.dismissHolderToast()
      await store.answerHolder([{ requestId: c!.id!, accept: true }])

      expect(store.holderToast?.added).toEqual([c!.legalName])
    })

    it('names only the next batch after a refused batch and its successful retry', async () => {
      const [a, b, c, d] = seedMockAwaitingHolderRequests(4)
      const store = useMyRequestsStore()
      await store.load()
      refuseSecondConfirm()
      await store.answerHolder([
        { requestId: a!.id!, accept: true },
        { requestId: b!.id!, accept: true },
      ])
      await store.answerHolder([{ requestId: c!.id!, accept: true }])

      expect(await store.answerHolder([{ requestId: d!.id!, accept: true }])).toBe('saved')

      expect(store.holderToast?.added).toEqual([d!.legalName])
    })

    it('names only the next batch after a fully successful batch', async () => {
      const [a, b] = seedMockAwaitingHolderRequests(2)
      const store = useMyRequestsStore()
      await store.load()
      await store.answerHolder([{ requestId: a!.id!, accept: true }])

      await store.answerHolder([{ requestId: b!.id!, accept: true }])

      expect(store.holderToast?.added).toEqual([b!.legalName])
    })

    it('does not carry an earlier batch notice into a refused batch and its retry', async () => {
      const [a, b, c] = seedMockAwaitingHolderRequests(3)
      const store = useMyRequestsStore()
      await store.load()
      refuseSecondConfirm()
      await store.answerHolder([{ requestId: a!.id!, accept: true }])

      expect(await store.answerHolder([{ requestId: b!.id!, accept: true }])).toBe('unsaved')
      expect(store.holderToast).toBeNull()
      expect(await store.answerHolder([{ requestId: c!.id!, accept: true }])).toBe('saved')

      expect(store.holderToast?.added).toEqual([c!.legalName])
    })

    it('flags the notice and clears the error when the refusal leaves nothing awaiting', async () => {
      const [a] = seedMockAwaitingHolderRequests(1)
      const store = useMyRequestsStore()
      await store.load()
      await onboardingDataSource.confirmHolderOnboardingRequest(a!.id!)

      const outcome = await store.answerHolder([{ requestId: a!.id!, accept: true }])

      expect(outcome).toBe('answeredElsewhere')
      expect(store.awaitingHolder).toEqual([])
      expect(store.holderError).toBeNull()
      expect(store.holderToast?.alreadyAnswered).toBe(true)
    })

    it('keeps the names saved before a refusal that leaves nothing awaiting', async () => {
      const [a, b] = seedMockAwaitingHolderRequests(2)
      const store = useMyRequestsStore()
      await store.load()
      await onboardingDataSource.confirmHolderOnboardingRequest(b!.id!)

      const outcome = await store.answerHolder([
        { requestId: a!.id!, accept: true },
        { requestId: b!.id!, accept: true },
      ])

      expect(outcome).toBe('answeredElsewhere')
      expect(store.awaitingHolder).toEqual([])
      expect(store.holderError).toBeNull()
      expect(store.holderToast).toEqual({ added: [a!.legalName], removed: [], alreadyAnswered: true })
    })

    it('keeps the error and no flag when the refusal leaves requests awaiting', async () => {
      const [a, b] = seedMockAwaitingHolderRequests(2)
      const store = useMyRequestsStore()
      await store.load()
      await onboardingDataSource.confirmHolderOnboardingRequest(a!.id!)

      await store.answerHolder([{ requestId: a!.id!, accept: true }])

      expect(store.awaitingHolder.map((request) => request.id)).toEqual([b!.id])
      expect(store.holderError).not.toBeNull()
      expect(store.holderToast?.alreadyAnswered).toBeFalsy()
    })

    it('clears the error once a later load leaves nothing awaiting', async () => {
      const [a, b] = seedMockAwaitingHolderRequests(2)
      const store = useMyRequestsStore()
      await store.load()
      await onboardingDataSource.confirmHolderOnboardingRequest(a!.id!)
      expect(await store.answerHolder([{ requestId: a!.id!, accept: true }])).toBe('unsaved')
      expect(store.holderError).not.toBeNull()

      await onboardingDataSource.confirmHolderOnboardingRequest(b!.id!)
      await store.load({ force: true })

      expect(store.awaitingHolder).toEqual([])
      expect(store.holderError).toBeNull()
    })

    it('does not report answered elsewhere when the reload is refused for the role', async () => {
      const [a] = seedMockAwaitingHolderRequests(1)
      const store = useMyRequestsStore()
      await store.load()
      vi.spyOn(onboardingDataSource, 'confirmHolderOnboardingRequest').mockRejectedValueOnce(
        new ApiError(403, 'Access denied'),
      )
      vi.spyOn(onboardingDataSource, 'listMyOnboardingRequests').mockRejectedValueOnce(
        new ApiError(403, 'Access denied'),
      )

      const outcome = await store.answerHolder([{ requestId: a!.id!, accept: true }])

      expect(outcome).toBe('unsaved')
      expect(store.holderToast).toBeNull()
    })

    it('does not report answered elsewhere when the caller lost the requestor role', async () => {
      const [a] = seedMockAwaitingHolderRequests(1)
      const store = useMyRequestsStore()
      await store.load()
      vi.spyOn(onboardingDataSource, 'confirmHolderOnboardingRequest').mockRejectedValueOnce(
        new ApiError(403, 'Access denied'),
      )
      const auth = useAuthStore()
      auth.status = 'authenticated'
      auth.user = { name: 'Pieter', roles: ['user'], locale: null }

      const outcome = await store.answerHolder([{ requestId: a!.id!, accept: true }])

      expect(outcome).toBe('unsaved')
      expect(store.holderToast).toBeNull()
    })

    it('names only the next batch once a refused batch was answered elsewhere', async () => {
      const [a, b, c, later] = seedMockAwaitingHolderRequests(4)
      // `later` arrives only after the rest was answered; until then the list hides it.
      let laterArrived = false
      const list = onboardingDataSource.listMyOnboardingRequests.bind(onboardingDataSource)
      vi.spyOn(onboardingDataSource, 'listMyOnboardingRequests').mockImplementation(async () =>
        (await list()).filter((request) => laterArrived || request.id !== later!.id),
      )
      const store = useMyRequestsStore()
      await store.load()
      refuseSecondConfirm()
      await store.answerHolder([
        { requestId: a!.id!, accept: true },
        { requestId: b!.id!, accept: true },
      ])
      expect(store.holderToast?.added).toEqual([a!.legalName])

      await onboardingDataSource.confirmHolderOnboardingRequest(b!.id!)
      await onboardingDataSource.confirmHolderOnboardingRequest(c!.id!)
      await store.load({ force: true })
      expect(store.awaitingHolder).toEqual([])
      laterArrived = true
      await store.load({ force: true })

      expect(await store.answerHolder([{ requestId: later!.id!, accept: true }])).toBe('saved')
      expect(store.holderToast?.added).toEqual([later!.legalName])
    })
  })

  describe('dropBlockersNaming', () => {
    it('drops the blockers that name the field and leaves the others', () => {
      const store = useMyRequestsStore()
      store.currentBlockers = [
        { checkId: 'terms.signed', message: 'terms' },
        { checkId: 'legalName', message: 'name' },
        { checkId: 'verification.on-file', message: 'verification' },
        { checkId: 'some.future-check', message: 'future' },
      ]

      store.dropBlockersNaming('termsAccepted')

      expect(store.currentBlockers.map((blocker) => blocker.checkId)).toEqual([
        'legalName',
        'verification.on-file',
        'some.future-check',
      ])
    })

    it('clears the refusal once its last blocker is dropped, and keeps it while one remains', () => {
      const store = useMyRequestsStore()
      const refusal = new Error('blocked')
      store.currentError = refusal
      store.currentBlockers = [
        { checkId: 'terms.signed', message: 'terms' },
        { checkId: 'legalName', message: 'name' },
      ]

      store.dropBlockersNaming('termsAccepted')
      expect(store.currentError).toBe(refusal)

      store.dropBlockersNaming('legalName')
      expect(store.currentBlockers).toEqual([])
      expect(store.currentError).toBeNull()
    })

    it('leaves a refusal without blockers alone', () => {
      const store = useMyRequestsStore()
      const failure = new Error('unreachable')
      store.currentError = failure

      store.dropBlockersNaming('legalName')

      expect(store.currentError).toBe(failure)
    })
  })
})
