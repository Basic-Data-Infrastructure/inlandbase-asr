import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import PrimeVue from 'primevue/config'

import App from '../App.vue'
import { routes } from '@/router'
import { i18n } from '@/i18n'
import { fetchCurrentUser } from '@/auth'

vi.mock('@/auth', () => ({
  fetchCurrentUser: vi.fn().mockResolvedValue({ name: 'Arda Yilmaz', roles: [] }),
  updateLocale: vi.fn().mockResolvedValue(undefined),
  reauthenticate: vi.fn(),
}))

let pinia: Pinia
let router: Router

async function mountApp(path: string) {
  router.push(path)
  await router.isReady()
  const wrapper = mount(App, {
    global: { plugins: [pinia, router, i18n, PrimeVue] },
  })
  await flushPromises()
  return wrapper
}

describe('App layout selection', () => {
  beforeEach(() => {
    vi.mocked(fetchCurrentUser).mockResolvedValue({ name: 'Arda Yilmaz', roles: [] })
    pinia = createPinia()
    setActivePinia(pinia)
    router = createRouter({ history: createMemoryHistory(), routes })
    i18n.global.locale.value = 'en-GB'
  })

  it('wraps the public landing in the public shell — no signed-in topbar', async () => {
    // A public VISITOR, which is what the public shell is for. The suite's
    // default identity is signed in, and the landing dispatches such a caller
    // to their own space rather than rendering the anonymous intake at all.
    vi.mocked(fetchCurrentUser).mockResolvedValue('unauthenticated')

    const wrapper = await mountApp('/')

    expect(wrapper.findComponent({ name: 'PublicShell' }).exists()).toBe(true)
    expect(wrapper.findComponent({ name: 'AppTopbar' }).exists()).toBe(false)
  })

  // Applicant and participant routes land in ONE shell.
  // The public surface is the only other frame left.
  it('wraps the applicant space in the signed-in shell', async () => {
    const wrapper = await mountApp('/my-requests')

    expect(wrapper.findComponent({ name: 'AppTopbar' }).exists()).toBe(true)
    expect(wrapper.find('[data-testid="applicant-shell"]').exists()).toBe(true)
  })

  it('wraps the participant space in that same shell, named for its audience', async () => {
    const wrapper = await mountApp('/participant/profile/00000000-0000-4000-8000-000000000f01')

    expect(wrapper.find('[data-testid="participant-shell"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="applicant-shell"]').exists()).toBe(false)
  })
})
