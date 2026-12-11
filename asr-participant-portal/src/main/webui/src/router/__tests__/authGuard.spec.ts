import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'

import { installAuthGuard, routes } from '@/router'
import { fetchCurrentUser, reauthenticate } from '@/auth'
import { resetSessionRecovery } from '@/auth/sessionRecovery'
import { onboardingDataSource } from '@/data'
import { resetMockOnboardingData, setMockParticipantSummaries } from '@/data/mock'
import { useParticipantsStore } from '@/stores/participants'
import {
  PARTICIPANT_ID,
  PARTICIPANT_SUMMARIES_MULTI,
} from '@/data/mock/participantFixtures'

vi.mock('@/auth', () => ({
  fetchCurrentUser: vi.fn(),
  reauthenticate: vi.fn(),
}))

const fetchCurrentUserMock = vi.mocked(fetchCurrentUser)
const reauthenticateMock = vi.mocked(reauthenticate)

let router: Router

beforeEach(() => {
  vi.clearAllMocks()
  // Recovery state outlives a single navigation by design, so each test needs
  // the clean slate a newly opened tab would have.
  window.sessionStorage.clear()
  resetSessionRecovery()
  setActivePinia(createPinia())
  router = createRouter({ history: createMemoryHistory(), routes })
  installAuthGuard(router)
})

describe('public routes are session-aware (COMP-544)', () => {
  it('renders the landing page unchanged for an anonymous visitor', async () => {
    fetchCurrentUserMock.mockResolvedValue('unauthenticated')

    await router.push('/')

    expect(router.currentRoute.value.name).toBe('landing')
    expect(reauthenticateMock).not.toHaveBeenCalled()
  })

  it('renders a country register form unchanged for an anonymous visitor', async () => {
    fetchCurrentUserMock.mockResolvedValue('unauthenticated')

    await router.push('/register/nl')

    expect(router.currentRoute.value.name).toBe('register')
    expect(reauthenticateMock).not.toHaveBeenCalled()
  })

  it('does not match a register route for an unsupported country', async () => {
    await router.push('/register/xx')

    // An unsupported country is not a register route; it falls to the
    // not-found screen like any other unmatched path.
    expect(router.currentRoute.value.name).toBe('not-found')
  })
})

describe('public intake routes are admitted unguarded', () => {
  beforeEach(() => resetMockOnboardingData())

  // Where a signed-in caller is SENT, and the fact that the intake form is
  // withheld from them, is the view's own decision now — see
  // publicIntakeSession.spec.ts. What the guard owes these routes is that they
  // resolve without awaiting anything, so the page paints for the anonymous
  // visitor who is the whole point of it.
  it('admits the landing page and asks the identity nothing', async () => {
    fetchCurrentUserMock.mockResolvedValue({ name: 'Kees', roles: ['requestor'] })

    await router.push('/')

    expect(router.currentRoute.value.name).toBe('landing')
    expect(fetchCurrentUserMock).not.toHaveBeenCalled()
  })

  it('admits a country register form the same way', async () => {
    fetchCurrentUserMock.mockResolvedValue({ name: 'Kees', roles: ['requestor'] })

    await router.push('/register/nl')

    expect(router.currentRoute.value.name).toBe('register')
    expect(fetchCurrentUserMock).not.toHaveBeenCalled()
  })
})

describe('post-login dispatch — the guard lets /home paint', () => {
  beforeEach(() => resetMockOnboardingData())

  // Where the caller is actually SENT is the dispatch view's own decision, and
  // is covered by SigningInView.spec.ts. What the guard owes is only this: let
  // the route resolve, without awaiting anything, so the screen paints.
  it('admits the dispatch route and asks the identity nothing', async () => {
    fetchCurrentUserMock.mockResolvedValue({ name: 'Kees', roles: ['requestor'] })

    await router.push('/home')

    expect(router.currentRoute.value.name).toBe('home')
    expect(fetchCurrentUserMock).not.toHaveBeenCalled()
    expect(reauthenticateMock).not.toHaveBeenCalled()
  })

  it('admits the dispatch route for an anonymous arrival too', async () => {
    fetchCurrentUserMock.mockResolvedValue('unauthenticated')

    await router.push('/home')

    expect(router.currentRoute.value.name).toBe('home')
    expect(reauthenticateMock).not.toHaveBeenCalled()
  })
})

// The applicant and participant spaces are admitted without the guard awaiting
// anything, so a first page load paints. Who the caller is — and the login
// re-entry when there is nobody — is AppShell's job; see
// AppShell.spec.ts. The backend's @RolesAllowed + owner scope stays the
// authority, so there is still no frontend role gate (D1).
describe('applicant space — admitted without awaiting the identity', () => {
  it('admits /my-requests and asks the identity nothing', async () => {
    fetchCurrentUserMock.mockResolvedValue('unauthenticated')

    await router.push('/my-requests')

    expect(router.currentRoute.value.name).toBe('my-requests')
    expect(fetchCurrentUserMock).not.toHaveBeenCalled()
    expect(reauthenticateMock).not.toHaveBeenCalled()
  })
})

describe('participant space — admitted without awaiting, plus the known single-participant bypass', () => {
  beforeEach(() => resetMockOnboardingData())

  // COMP-956: bare /participant no longer redirects into the profile — it
  // renders its own Overview screen.
  it('renders the Overview screen for the bare /participant route', async () => {
    await router.push('/participant')

    expect(router.currentRoute.value.name).toBe('participant-overview')
  })

  it('admits the participant profile and asks the identity nothing', async () => {
    await router.push(`/participant/profile/${PARTICIPANT_ID}`)

    expect(router.currentRoute.value.name).toBe('participant-profile')
    expect(fetchCurrentUserMock).not.toHaveBeenCalled()
  })

  it('fills in the sole participant id at once when the participants are already known', async () => {
    await useParticipantsStore().ensureLoaded()

    await router.push('/participant/profile')

    expect(router.currentRoute.value.name).toBe('participant-profile')
    expect(router.currentRoute.value.params.participantId).toBe(PARTICIPANT_ID)
  })

  it('fills in the sole participant id for /participant/systems too (COMP-956)', async () => {
    await useParticipantsStore().ensureLoaded()

    await router.push('/participant/systems')

    expect(router.currentRoute.value.params.participantId).toBe(PARTICIPANT_ID)
  })

  // On a first page load nothing is known yet; loading it here would hold the
  // first render. The bare route resolves, and AppShell fills the id in.
  it('leaves a bare participant screen to the shell while the participants are not known yet', async () => {
    const list = vi.spyOn(onboardingDataSource, 'listMyParticipants')

    await router.push('/participant/profile')

    expect(router.currentRoute.value.name).toBe('participant-profile')
    expect(router.currentRoute.value.params.participantId).toBe('')
    expect(list).not.toHaveBeenCalled()
  })

  // Multi-org selection happens in the Keycloak login flow, so there is no
  // client-side selector route at all — not merely an unreachable one.
  it('does not match /participant/select at all — org choice happens at login now', async () => {
    await router.push('/participant/select')

    expect(router.currentRoute.value.name).toBe('not-found')
  })

  // The session's token names exactly ONE organization, so a summaries list
  // longer than one is out of contract: the id is filled in only when there is
  // exactly one to fill in, and otherwise the bare route stands.
  it('does not redirect a multi-holding caller navigating without an id', async () => {
    setMockParticipantSummaries(PARTICIPANT_SUMMARIES_MULTI)
    await useParticipantsStore().ensureLoaded()

    await router.push('/participant/profile')

    expect(router.currentRoute.value.name).toBe('participant-profile')
    expect(router.currentRoute.value.params.participantId).toBe('')
  })
})

describe('a navigation that cannot complete shows a screen, never a blank page (COMP-1078)', () => {
  // No guard awaits the identity, so a failing /api/me cannot abort a
  // navigation here: the screen that resolves it lands on the error card
  // (AppShell.spec.ts, SigningInView.spec.ts).

  it('shows the not-found screen for a path that matches no route', async () => {
    fetchCurrentUserMock.mockResolvedValue('unauthenticated')

    await router.push('/no-such-page')

    expect(router.currentRoute.value.name).toBe('not-found')
  })

  it('does not bounce between error screens when the error route itself is reached', async () => {
    fetchCurrentUserMock.mockRejectedValue(new Error('boom'))

    await router.push('/error')

    expect(router.currentRoute.value.name).toBe('app-error')
  })
})
