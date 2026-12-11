import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import PrimeVue from 'primevue/config'

import App from '../App.vue'
import { installAuthGuard, routes } from '@/router'
import { i18n } from '@/i18n'
import { fetchCurrentUser } from '@/auth'
import { onboardingDataSource } from '@/data'
import { resetMockOnboardingData } from '@/data/mock'

vi.mock('@/auth', () => ({
  fetchCurrentUser: vi.fn(),
  updateLocale: vi.fn().mockResolvedValue(undefined),
  reauthenticate: vi.fn(),
}))

/**
 * COMP-1094: a first page load of a guarded space paints before the caller is known.
 * An awaiting guard holds open the navigation App waits on, so only App, the real guard and outstanding round-trips together see it.
 */
describe('a first page load of a guarded space paints before the round-trips answer', () => {
  let pinia: Pinia

  /** A fresh page load at `path`: installing the router starts the first navigation, and nobody awaits it. */
  async function firstLoad(path: string) {
    const history = createMemoryHistory()
    history.replace(path)
    const router = createRouter({ history, routes })
    installAuthGuard(router)
    const wrapper = mount(App, { global: { plugins: [pinia, router, i18n, PrimeVue] } })
    await flushPromises()
    return wrapper
  }

  beforeEach(() => {
    pinia = createPinia()
    setActivePinia(pinia)
    i18n.global.locale.value = 'en-GB'
    resetMockOnboardingData()
    vi.mocked(fetchCurrentUser).mockReturnValue(new Promise(() => {}))
  })

  it('shows the applicant shell signing in while /api/me is outstanding', async () => {
    const wrapper = await firstLoad('/my-requests')

    expect(wrapper.find('[data-testid="applicant-shell"]').exists(), 'blank until /api/me answers').toBe(true)
    expect(wrapper.find('[data-testid="signing-in"]').exists()).toBe(true)
  })

  // The bare participant screen used to cost a second, sequential round-trip:
  // the single-participant bypass awaited the participants list in the guard.
  it('shows the participant shell signing in while /api/me and the participants list are outstanding', async () => {
    vi.spyOn(onboardingDataSource, 'listMyParticipants').mockReturnValue(new Promise(() => {}))

    const wrapper = await firstLoad('/participant/profile')

    expect(wrapper.find('[data-testid="participant-shell"]').exists(), 'blank until the round-trips answer').toBe(true)
    expect(wrapper.find('[data-testid="signing-in"]').exists()).toBe(true)
  })
})
