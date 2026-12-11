import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

import { landAfterLogin, resolveLandingPath, resolvePostLoginDestination } from '../landing'
import { IdentityUnreachableError } from '@/auth/identityUnreachable'
import { IDENTITY_RETRY_DELAY_MS } from '@/stores/auth'
import { fetchCurrentUser, reauthenticate, refreshSession } from '@/auth'
import { onboardingDataSource } from '@/data'
import type { OnboardingRequest, ParticipantSummary } from '@/data'

vi.mock('@/auth', () => ({
  fetchCurrentUser: vi.fn(),
  updateLocale: vi.fn(),
  reauthenticate: vi.fn(),
  refreshSession: vi.fn(),
}))

function request(id: string, status: OnboardingRequest['status']): OnboardingRequest {
  return { id, status } as OnboardingRequest
}

function participant(id: string): ParticipantSummary {
  return { participantId: id } as ParticipantSummary
}

describe('resolveLandingPath', () => {

  it('sends a participant holder to their participant space', () => {
    expect(
      resolveLandingPath({ openRequestIds: ['r1', 'r2'], participantCount: 1 }),
    ).toBe('/participant')
  })

  it('sends a caller with exactly one running request straight to it', () => {
    expect(
      resolveLandingPath({ openRequestIds: ['r1'], participantCount: 0 }),
    ).toBe('/my-requests/r1')
  })

  it('sends a caller with several running requests to the list', () => {
    expect(
      resolveLandingPath({ openRequestIds: ['r1', 'r2'], participantCount: 0 }),
    ).toBe('/my-requests')
  })

  it('sends a caller with nothing running to the list, which explains the emptiness', () => {
    expect(resolveLandingPath({ openRequestIds: [], participantCount: 0 })).toBe(
      '/my-requests',
    )
  })
})

describe('landAfterLogin', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.mocked(reauthenticate).mockClear()
    vi.spyOn(onboardingDataSource, 'listMyParticipants').mockResolvedValue([])
    vi.spyOn(onboardingDataSource, 'listMyOnboardingRequests').mockResolvedValue([])
    window.sessionStorage.clear()
    vi.mocked(refreshSession).mockClear().mockResolvedValue('refreshed')
  })

  const sessionRefreshes = () => vi.mocked(refreshSession).mock.calls.length

  it('hands an anonymous visitor to the post-login dispatch route, not a guessed space', async () => {
    // Nothing about the caller is known before the IdP round-trip, so the target
    // has to be resolved on the way back — never guessed here.
    vi.mocked(fetchCurrentUser).mockResolvedValue('unauthenticated')

    await landAfterLogin()

    expect(reauthenticate).toHaveBeenCalledWith('/home')
  })

  it('resolves the target for a caller who is already signed in', async () => {
    vi.mocked(fetchCurrentUser).mockResolvedValue({ name: 'Dora', roles: ['requestor'] })

    await landAfterLogin()

    expect(reauthenticate).toHaveBeenCalledWith('/my-requests')
  })

  it('takes a signed-in requestor with one running request straight to it', async () => {
    vi.mocked(fetchCurrentUser).mockResolvedValue({ name: 'Arda', roles: ['requestor'] })
    vi.mocked(onboardingDataSource.listMyOnboardingRequests).mockResolvedValue([
      request('r1', 'InProgress'),
      request('r2', 'Approved'),
    ])

    await landAfterLogin()

    expect(reauthenticate).toHaveBeenCalledWith('/my-requests/r1')
  })

  it('takes a signed-in participant holder to their participant space', async () => {
    vi.mocked(fetchCurrentUser).mockResolvedValue({ name: 'Kees', roles: ['requestor'] })
    vi.mocked(onboardingDataSource.listMyParticipants).mockResolvedValue([participant('p1')])

    await landAfterLogin()

    expect(reauthenticate).toHaveBeenCalledWith('/participant')
  })

  it('refreshes the session of a caller whose request was approved after login, and lands them on their participant', async () => {
    // The token predates the approval, so it names no organisation; the refreshed one does.
    vi.mocked(fetchCurrentUser).mockResolvedValue({ name: 'Tess', roles: ['requestor'] })
    vi.mocked(onboardingDataSource.listMyOnboardingRequests).mockResolvedValue([request('r1', 'Approved')])
    vi.mocked(onboardingDataSource.listMyParticipants).mockResolvedValueOnce([]).mockResolvedValue([participant('p1')])

    await landAfterLogin()

    expect(sessionRefreshes()).toBe(1)
    expect(reauthenticate).toHaveBeenCalledWith('/participant')
  })

  it('lands on the requests when the refreshed session still names no organisation, and does not refresh again', async () => {
    vi.mocked(fetchCurrentUser).mockResolvedValue({ name: 'Tess', roles: ['requestor'] })
    vi.mocked(onboardingDataSource.listMyOnboardingRequests).mockResolvedValue([request('r1', 'Approved')])

    await landAfterLogin()
    setActivePinia(createPinia())
    await landAfterLogin()

    expect(sessionRefreshes()).toBe(1)
    expect(reauthenticate).toHaveBeenNthCalledWith(1, '/my-requests')
    expect(reauthenticate).toHaveBeenNthCalledWith(2, '/my-requests')
  })

  it.each(['failed', 'session-gone'] as const)(
    'tries the refresh again on the next landing after a %s refresh, rather than counting it as tried',
    async (outcome) => {
      vi.mocked(fetchCurrentUser).mockResolvedValue({ name: 'Tess', roles: ['requestor'] })
      vi.mocked(onboardingDataSource.listMyOnboardingRequests).mockResolvedValue([request('r1', 'Approved')])
      vi.mocked(refreshSession).mockResolvedValueOnce(outcome)

      await landAfterLogin()
      setActivePinia(createPinia())
      await landAfterLogin()

      expect(sessionRefreshes()).toBe(2)
    },
  )

  it('leaves the session alone for a caller with nothing approved', async () => {
    vi.mocked(fetchCurrentUser).mockResolvedValue({ name: 'Arda', roles: ['requestor'] })
    vi.mocked(onboardingDataSource.listMyOnboardingRequests).mockResolvedValue([request('r1', 'InProgress')])

    await landAfterLogin()

    expect(sessionRefreshes()).toBe(0)
  })

  it('leaves the session alone for a caller who already holds a participant', async () => {
    vi.mocked(fetchCurrentUser).mockResolvedValue({ name: 'Kees', roles: ['requestor'] })
    vi.mocked(onboardingDataSource.listMyOnboardingRequests).mockResolvedValue([request('r1', 'Approved')])
    vi.mocked(onboardingDataSource.listMyParticipants).mockResolvedValue([participant('p1')])

    await landAfterLogin()

    expect(sessionRefreshes()).toBe(0)
  })
})

// /api/me getting no response at all is not a verdict on the session: the identity store asks once
// more after a short delay, and the login entry points inherit that. A second silence is not caught.
describe('when /api/me gets no response', () => {
  const silence = () => new IdentityUnreachableError(new TypeError('Failed to fetch'))

  beforeEach(() => {
    setActivePinia(createPinia())
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    vi.mocked(fetchCurrentUser).mockReset()
    vi.mocked(reauthenticate).mockClear()
    vi.spyOn(onboardingDataSource, 'listMyParticipants').mockResolvedValue([participant('p1')])
    vi.spyOn(onboardingDataSource, 'listMyOnboardingRequests').mockResolvedValue([])
    window.sessionStorage.clear()
    vi.mocked(refreshSession).mockClear().mockResolvedValue('refreshed')
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('resolves the landing after the delay when the retry answers with a signed-in user', async () => {
    vi.mocked(fetchCurrentUser)
      .mockRejectedValueOnce(silence())
      .mockResolvedValueOnce({ name: 'Kees', roles: ['requestor'] })

    const destination = resolvePostLoginDestination()
    await vi.advanceTimersByTimeAsync(IDENTITY_RETRY_DELAY_MS)

    await expect(destination).resolves.toBe('/participant')
    expect(fetchCurrentUser).toHaveBeenCalledTimes(2)
  })

  it('lands a signed-in caller after the delay in landAfterLogin too', async () => {
    vi.mocked(fetchCurrentUser)
      .mockRejectedValueOnce(silence())
      .mockResolvedValueOnce({ name: 'Kees', roles: ['requestor'] })

    const landing = landAfterLogin()
    await vi.advanceTimersByTimeAsync(IDENTITY_RETRY_DELAY_MS)
    await landing

    expect(fetchCurrentUser).toHaveBeenCalledTimes(2)
    expect(reauthenticate).toHaveBeenCalledWith('/participant')
  })

  it('does not ask again before the delay has passed', async () => {
    vi.mocked(fetchCurrentUser).mockRejectedValueOnce(silence()).mockResolvedValueOnce('unauthenticated')

    const destination = resolvePostLoginDestination()
    await vi.advanceTimersByTimeAsync(IDENTITY_RETRY_DELAY_MS - 1)
    expect(fetchCurrentUser).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(1)
    await destination
    expect(fetchCurrentUser).toHaveBeenCalledTimes(2)
  })

  it('propagates the second silence, unchanged, and routes nowhere', async () => {
    vi.mocked(fetchCurrentUser).mockRejectedValue(silence())

    const destination = resolvePostLoginDestination()
    const outcome = expect(destination).rejects.toBeInstanceOf(IdentityUnreachableError)
    await vi.advanceTimersByTimeAsync(IDENTITY_RETRY_DELAY_MS)
    await outcome

    expect(fetchCurrentUser).toHaveBeenCalledTimes(2)
    expect(reauthenticate).not.toHaveBeenCalled()
  })

  it('propagates the second silence out of landAfterLogin without a re-login', async () => {
    vi.mocked(fetchCurrentUser).mockRejectedValue(silence())

    const landing = landAfterLogin()
    const outcome = expect(landing).rejects.toBeInstanceOf(IdentityUnreachableError)
    await vi.advanceTimersByTimeAsync(IDENTITY_RETRY_DELAY_MS)
    await outcome

    expect(fetchCurrentUser).toHaveBeenCalledTimes(2)
    expect(reauthenticate).not.toHaveBeenCalled()
  })
})
