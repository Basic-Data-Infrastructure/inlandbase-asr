import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { createMemoryHistory, createRouter, type Router, type RouteRecordRaw } from 'vue-router'
import PrimeVue from 'primevue/config'

import AdminShell from '../AdminShell.vue'
import { routes } from '@/router'
import { i18n } from '@/i18n'
import { fetchCurrentUser, reauthenticate, type CurrentUser } from '@/auth'
import { resetSessionRecovery } from '@/auth/sessionRecovery'
import { APP_ERROR_PATH } from '@/router/paths'
import { IDENTITY_RETRY_DELAY_MS } from '@/stores/auth'
import { onboardingDataSource } from '@/data'
import { POLL_INTERVAL_MS, useImportTask } from '@/composables/useImportTask'

const actualAuth = await vi.importActual<typeof import('@/auth')>('@/auth')

vi.mock('@/auth', () => ({
  fetchCurrentUser: vi.fn(),
  updateLocale: vi.fn().mockResolvedValue(undefined),
  reauthenticate: vi.fn(),
}))

vi.mock('@/composables/useSessionKeepAlive', () => ({
  useSessionKeepAlive: vi.fn(() => ({ start: vi.fn(), stop: vi.fn() })),
}))

const ROUTED = { template: '<p data-testid="routed-screen">dashboard</p>' }

let pinia: Pinia
let router: Router

/** The admin routes, with the dashboard swapped for a marker so "has the routed screen mounted?" is one lookup. */
function testRouter() {
  const withMarker = routes.map((route) =>
    route.name === 'admin-dashboard' ? ({ ...route, component: ROUTED } as RouteRecordRaw) : route,
  )
  return createRouter({ history: createMemoryHistory(), routes: withMarker })
}

function deferredIdentity() {
  let resolve: (user: CurrentUser | 'unauthenticated') => void = () => {}
  vi.mocked(fetchCurrentUser).mockReturnValue(new Promise((settle) => (resolve = settle)))
  return (user: CurrentUser | 'unauthenticated') => resolve(user)
}

async function mountAt(path: string) {
  await router.push(path)
  return mount(AdminShell, { global: { plugins: [pinia, router, i18n, PrimeVue] } })
}

// On a fresh page load a guard that awaits the
// identity is a blank document for the whole round-trip. The shell paints
// first and resolves the identity itself.
describe('AdminShell', () => {
  beforeEach(() => {
    pinia = createPinia()
    setActivePinia(pinia)
    router = testRouter()
    i18n.global.locale.value = 'en-GB'
    vi.mocked(reauthenticate).mockClear()
    vi.mocked(fetchCurrentUser).mockClear()
    resetSessionRecovery()
  })

  it('resolves the first navigation without waiting for the identity', async () => {
    deferredIdentity()

    await router.push('/admin')

    expect(router.currentRoute.value.name).toBe('admin-dashboard')
    expect(fetchCurrentUser).not.toHaveBeenCalled()
  })

  it('paints the menu and a signing-in state while the identity is outstanding, but not the routed screen', async () => {
    deferredIdentity()

    const wrapper = await mountAt('/admin')
    await flushPromises()

    expect(wrapper.find('[data-testid="nav-brand"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="signing-in"]').exists()).toBe(true)
    expect(
      wrapper.find('[data-testid="routed-screen"]').exists(),
      'a screen mounted before the identity would fire its API calls on a session that may not exist',
    ).toBe(false)
  })

  it('mounts the routed screen once the admin is known', async () => {
    const identify = deferredIdentity()
    const wrapper = await mountAt('/admin')

    identify({ name: 'Anneke', roles: ['association-admin'] })
    await flushPromises()

    expect(wrapper.find('[data-testid="routed-screen"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="signing-in"]').exists()).toBe(false)
    expect(fetchCurrentUser, 'the shell and its menu share one identity round-trip').toHaveBeenCalledTimes(1)
  })

  // The import pill on every admin screen reads the caller's Background Tasks once when the page loads,
  // and not again while none runs (TDR-CORE-0085).
  describe('the background import notice', () => {
    afterEach(() => {
      useImportTask().reset()
      vi.useRealTimers()
    })

    it('reads the task list exactly once on load, and not again while nothing runs', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      const list = vi.spyOn(onboardingDataSource, 'listBackgroundTasks').mockResolvedValue([])
      const identify = deferredIdentity()
      await mountAt('/admin')

      identify({ name: 'Anneke', roles: ['association-admin'] })
      await flushPromises()
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 10)

      expect(list).toHaveBeenCalledTimes(1)
      list.mockRestore()
    })

    it('reads no task list for a caller without association-admin, whose every admin call is refused', async () => {
      const list = vi.spyOn(onboardingDataSource, 'listBackgroundTasks').mockResolvedValue([])
      const identify = deferredIdentity()
      await mountAt('/admin')

      identify({ name: 'Nieuw Account', roles: [] })
      await flushPromises()

      expect(list).not.toHaveBeenCalled()
      list.mockRestore()
    })
  })

  it('sends a caller without a session back through the login exactly once, to where they were going', async () => {
    const identify = deferredIdentity()
    await mountAt('/admin/settings')

    identify('unauthenticated')
    await flushPromises()

    expect(reauthenticate).toHaveBeenCalledTimes(1)
    expect(reauthenticate).toHaveBeenCalledWith('/admin/settings')
  })

  it('lands on the error card when the server answers the identity check with a failure', async () => {
    vi.mocked(fetchCurrentUser).mockRejectedValue(new Error('GET /api/me failed with 500'))
    vi.spyOn(console, 'error').mockImplementation(() => {})

    await mountAt('/admin')
    await flushPromises()

    expect(router.currentRoute.value.path).toBe(APP_ERROR_PATH)
  })

  // /api/me getting no response at all (a dropped connection, a restarting proxy) is not a verdict on
  // the session: the shell asks once more before it gives up. A server that ANSWERED with a failure is.
  describe('when /api/me gets no response', () => {
    const RETRY_DELAY_MS = IDENTITY_RETRY_DELAY_MS

    function stubMe(...answers: Array<TypeError | { status: number; body?: unknown }>) {
      const fetchStub = vi.fn()
      for (const answer of answers) {
        if (answer instanceof TypeError) fetchStub.mockRejectedValueOnce(answer)
        else
          fetchStub.mockResolvedValueOnce({
            status: answer.status,
            ok: answer.status >= 200 && answer.status < 300,
            json: () => Promise.resolve(answer.body),
          })
      }
      vi.stubGlobal('fetch', fetchStub)
      vi.mocked(fetchCurrentUser).mockImplementation(actualAuth.fetchCurrentUser)
      vi.spyOn(console, 'error').mockImplementation(() => {})
      return fetchStub
    }

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    })

    afterEach(() => {
      vi.useRealTimers()
      vi.unstubAllGlobals()
      vi.restoreAllMocks()
      vi.mocked(fetchCurrentUser).mockReset()
    })

    it('retries once and mounts the routed screen when the retry answers 200', async () => {
      const fetchStub = stubMe(new TypeError('Failed to fetch'), {
        status: 200,
        body: { name: 'Anneke', roles: ['association-admin'] },
      })
      const wrapper = await mountAt('/admin')

      await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS)
      await flushPromises()

      expect(fetchStub).toHaveBeenCalledTimes(2)
      expect(router.currentRoute.value.path).not.toBe(APP_ERROR_PATH)
      expect(wrapper.find('[data-testid="routed-screen"]').exists()).toBe(true)
    })

    it('lands on the error card when the retry gets no response either', async () => {
      const fetchStub = stubMe(new TypeError('Failed to fetch'), new TypeError('Failed to fetch'))
      await mountAt('/admin')

      await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS)
      await flushPromises()

      expect(fetchStub).toHaveBeenCalledTimes(2)
      expect(router.currentRoute.value.path).toBe(APP_ERROR_PATH)
    })

    it.each([500, 502, 503])('goes to the error card at once, with no retry, when the server answers %i', async (status) => {
      const fetchStub = stubMe({ status })
      await mountAt('/admin')

      await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS)
      await flushPromises()

      expect(fetchStub).toHaveBeenCalledTimes(1)
      expect(router.currentRoute.value.path).toBe(APP_ERROR_PATH)
    })
  })

  // The Admin Realm grants association-admin per account, so a signed-in caller
  // without it is a real case: every admin call would be refused.
  it('shows a caller without association-admin the no-access card, with sign-out and no menu', async () => {
    const queue = vi.spyOn(onboardingDataSource, 'listOnboardingRequests')
    const identify = deferredIdentity()
    const wrapper = await mountAt('/admin')

    identify({ name: 'Nieuw Account', roles: [] })
    await flushPromises()

    expect(wrapper.find('[data-testid="forbidden-card"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="forbidden-logout"]').attributes('href')).toBe('/logout')
    expect(wrapper.find('[data-testid="nav-brand"]').exists(), 'the menu would offer refused screens').toBe(false)
    expect(wrapper.find('[data-testid="routed-screen"]').exists()).toBe(false)
    expect(queue, 'no admin call is made for a caller who would be refused').not.toHaveBeenCalled()
    expect(reauthenticate).not.toHaveBeenCalled()
  })
})
