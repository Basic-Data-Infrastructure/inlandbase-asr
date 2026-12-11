import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'

import { routes } from '@/router'
import { fetchCurrentUser, reauthenticate, type AuthState } from '@/auth'
import { resetSessionRecovery } from '@/auth/sessionRecovery'
import { resetMockOnboardingData, setMockParticipantSummaries } from '@/data/mock'
import { i18n } from '@/i18n'
import SigningInView from '../SigningInView.vue'

vi.mock('@/auth', () => ({
  fetchCurrentUser: vi.fn(),
  reauthenticate: vi.fn(),
}))

const fetchCurrentUserMock = vi.mocked(fetchCurrentUser)
const reauthenticateMock = vi.mocked(reauthenticate)

let router: Router

/**
 * The dispatch route mounted the way a fresh page load reaches it, with NO
 * guard installed: what this screen decides is its own, and the guard's only
 * job (admitting the route unconditionally) has its own spec.
 */
async function mountDispatch() {
  router = createRouter({ history: createMemoryHistory(), routes })
  await router.push('/home')
  await router.isReady()
  return mount(SigningInView, { global: { plugins: [router, i18n] } })
}

beforeEach(() => {
  vi.clearAllMocks()
  window.sessionStorage.clear()
  resetSessionRecovery()
  setActivePinia(createPinia())
  resetMockOnboardingData()
  i18n.global.locale.value = 'en-GB'
})

describe('the dispatch screen paints before it resolves anything', () => {
  /**
   * The regression this view exists for. A slow backend used to leave the
   * document literally blank for the whole round-trip, because the decision was
   * awaited in a router guard and a guard holds the very first render.
   */
  it('shows the signing-in state while the identity call is still in flight', async () => {
    let releaseIdentity: (state: AuthState) => void = () => {}
    fetchCurrentUserMock.mockReturnValue(
      new Promise<AuthState>((resolve) => {
        releaseIdentity = resolve
      }),
    )

    const wrapper = await mountDispatch()

    // Nothing has resolved yet — and the visitor is already looking at a screen.
    expect(wrapper.find('[data-testid="signing-in"]').exists()).toBe(true)
    expect(wrapper.text()).not.toBe('')
    expect(router.currentRoute.value.name).toBe('home')

    releaseIdentity({ name: 'Kees', roles: ['requestor'] })
    await flushPromises()

    expect(router.currentRoute.value.name).toBe('participant-overview')
  })
})

describe('the dispatch screen resolves the landing role-aware', () => {

  it('sends a participant holder to the participant Overview screen', async () => {
    fetchCurrentUserMock.mockResolvedValue({ name: 'Kees', roles: ['requestor'] })

    await mountDispatch()
    await flushPromises()

    expect(router.currentRoute.value.name).toBe('participant-overview')
  })

  it('sends a caller holding nothing to their own request list', async () => {
    fetchCurrentUserMock.mockResolvedValue({ name: 'Bob', roles: [] })
    setMockParticipantSummaries([])

    await mountDispatch()
    await flushPromises()

    expect(router.currentRoute.value.name).toBe('my-requests')
  })
})

describe('the dispatch screen recovers a lost session', () => {
  it('re-enters the code flow and stays put when no identity comes back', async () => {
    fetchCurrentUserMock.mockResolvedValue('unauthenticated')

    const wrapper = await mountDispatch()
    await flushPromises()

    expect(reauthenticateMock).toHaveBeenCalledWith('/home')
    // The full-page re-login is on its way; this screen is what should stay up
    // until it lands, rather than a blank document or an error card.
    expect(router.currentRoute.value.name).toBe('home')
    expect(wrapper.find('[data-testid="signing-in"]').exists()).toBe(true)
  })

  it('shows the terminal error screen when the dispatch itself fails', async () => {
    fetchCurrentUserMock.mockRejectedValue(new Error('GET /api/me failed with 500'))
    vi.spyOn(console, 'error').mockImplementation(() => {})

    await mountDispatch()
    await flushPromises()

    expect(router.currentRoute.value.name).toBe('app-error')
  })
})
