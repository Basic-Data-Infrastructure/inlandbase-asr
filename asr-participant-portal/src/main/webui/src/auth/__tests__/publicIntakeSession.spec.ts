import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import PrimeVue from 'primevue/config'

import App from '@/App.vue'
import { routes } from '@/router'
import { i18n } from '@/i18n'
import { fetchCurrentUser, type AuthState } from '@/auth'
import { IdentityUnreachableError } from '@/auth/identityUnreachable'
import { IDENTITY_RETRY_DELAY_MS } from '@/stores/auth'
import { resetMockOnboardingData } from '@/data/mock'

vi.mock('@/auth', () => ({
  fetchCurrentUser: vi.fn(),
  updateLocale: vi.fn().mockResolvedValue(undefined),
  reauthenticate: vi.fn(),
}))

const fetchCurrentUserMock = vi.mocked(fetchCurrentUser)

let pinia: Pinia
let router: Router

/**
 * The intake surface mounted the way a fresh page load reaches it. No guard is
 * installed, which is the point: admitting these routes unguarded is the
 * router's whole contribution now, and it has its own assertion in
 * authGuard.spec.ts.
 */
async function mountIntake(path: string) {
  router.push(path)
  await router.isReady()
  return mount(App, { global: { plugins: [pinia, router, i18n, PrimeVue] } })
}

beforeEach(() => {
  vi.clearAllMocks()
  pinia = createPinia()
  setActivePinia(pinia)
  router = createRouter({ history: createMemoryHistory(), routes })
  resetMockOnboardingData()
  i18n.global.locale.value = 'en-GB'
})

describe('the public landing paints before it checks the session', () => {
  /**
   * The regression. The session check used to be awaited in a router guard,
   * which holds the first render of a fresh page load — measured at ~6s of
   * blank document for an anonymous visitor on a phone.
   */
  it('renders the page while the identity call is still in flight', async () => {
    let releaseIdentity: (state: AuthState) => void = () => {}
    fetchCurrentUserMock.mockReturnValue(
      new Promise<AuthState>((resolve) => {
        releaseIdentity = resolve
      }),
    )

    const wrapper = await mountIntake('/')

    // Nothing has resolved, and the visitor is already looking at the page.
    expect(wrapper.find('[data-testid="register-view"]').exists()).toBe(true)
    expect(wrapper.text()).not.toBe('')
    // The form itself is withheld until the caller is known to be anonymous.
    expect(wrapper.find('[data-testid="register-form-pending"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="submit"]').exists()).toBe(false)

    releaseIdentity('unauthenticated')
    await flushPromises()

    expect(wrapper.find('[data-testid="submit"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="register-form-pending"]').exists()).toBe(false)
  })
})

describe('the intake form is withheld from a signed-in caller', () => {

  it('dispatches a participant holder away from a country register form', async () => {
    fetchCurrentUserMock.mockResolvedValue({ name: 'Kees', roles: ['requestor'] })

    const wrapper = await mountIntake('/register/nl')
    // Asserted BEFORE the redirect too: afterwards the view is unmounted and
    // the form would be absent whatever the rule said.
    expect(wrapper.find('[data-testid="submit"]').exists()).toBe(false)
    await flushPromises()

    expect(router.currentRoute.value.name).toBe('participant-overview')
    expect(wrapper.find('[data-testid="submit"]').exists()).toBe(false)
  })
})

describe('a signed-in applicant asking for a further registration', () => {
  it('is shown the form instead of being dispatched away', async () => {
    fetchCurrentUserMock.mockResolvedValue({ name: 'Kees', roles: ['requestor'] })

    const wrapper = await mountIntake('/?another=1')
    await flushPromises()

    expect(router.currentRoute.value.name).toBe('landing')
    expect(wrapper.find('[data-testid="submit"]').exists()).toBe(true)
  })
})

describe('a degraded identity endpoint does not take the intake down', () => {
  it('shows the form when the session check fails outright', async () => {
    fetchCurrentUserMock.mockRejectedValue(new Error('GET /api/me failed with 502'))
    vi.spyOn(console, 'error').mockImplementation(() => {})

    const wrapper = await mountIntake('/')
    await flushPromises()

    // A public registration surface stays reachable: refusing everyone because
    // the identity endpoint is down would be a worse failure than showing the
    // form to a caller who might be signed in.
    expect(router.currentRoute.value.name).toBe('landing')
    expect(wrapper.find('[data-testid="submit"]').exists()).toBe(true)
  })
})

// /api/me getting no response at all (a dropped connection, a restarting proxy) is not a verdict on
// the session. The public intake keeps the identity store's single retry rather than falling back to
// anonymous at once, so a signed-in applicant is not handed the form during a blip.
describe('the public intake when /api/me gets no response', () => {
  const silence = () => new IdentityUnreachableError(new TypeError('Failed to fetch'))

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('withholds the form, asks again after the delay and dispatches a signed-in applicant away', async () => {
    fetchCurrentUserMock
      .mockRejectedValueOnce(silence())
      .mockResolvedValueOnce({ name: 'Kees', roles: ['requestor'] })

    const wrapper = await mountIntake('/register/nl')
    await flushPromises()
    expect(wrapper.find('[data-testid="submit"]').exists()).toBe(false)
    expect(fetchCurrentUserMock).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(IDENTITY_RETRY_DELAY_MS)
    await flushPromises()

    expect(fetchCurrentUserMock).toHaveBeenCalledTimes(2)
    expect(router.currentRoute.value.name).toBe('participant-overview')
    expect(wrapper.find('[data-testid="submit"]').exists()).toBe(false)
  })

  it('withholds the form until the delay has passed, then shows it as anonymous after a second silence', async () => {
    fetchCurrentUserMock.mockRejectedValue(silence())

    const wrapper = await mountIntake('/')
    await flushPromises()
    expect(wrapper.find('[data-testid="register-form-pending"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="submit"]').exists()).toBe(false)

    await vi.advanceTimersByTimeAsync(IDENTITY_RETRY_DELAY_MS)
    await flushPromises()

    expect(fetchCurrentUserMock).toHaveBeenCalledTimes(2)
    expect(router.currentRoute.value.name).toBe('landing')
    expect(wrapper.find('[data-testid="submit"]').exists()).toBe(true)
  })
})
