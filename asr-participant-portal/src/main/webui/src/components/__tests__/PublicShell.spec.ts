import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import PrimeVue from 'primevue/config'

import PublicShell from '../PublicShell.vue'
import { routes } from '@/router'
import { i18n } from '@/i18n'
import { useAuthStore } from '@/stores/auth'

let pinia: Pinia
let router: Router

async function mountShell(path = '/') {
  router.push(path)
  await router.isReady()
  const wrapper = mount(PublicShell, {
    global: { plugins: [pinia, router, i18n, PrimeVue] },
  })
  await flushPromises()
  return wrapper
}

describe('PublicShell', () => {
  beforeEach(() => {
    pinia = createPinia()
    setActivePinia(pinia)
    useAuthStore().status = 'unauthenticated'
    router = createRouter({ history: createMemoryHistory(), routes })
    i18n.global.locale.value = 'en-GB'
  })

  afterEach(() => {
    i18n.global.locale.value = 'en-GB'
  })

  it('renders a minimal header with no admin sidebar', async () => {
    const wrapper = await mountShell('/')

    expect(wrapper.find('header').exists()).toBe(true)
    expect(wrapper.findComponent({ name: 'AppTopbar' }).exists()).toBe(false)
  })

  it('renders the routed public screen inside its content zone', async () => {
    const wrapper = await mountShell('/')

    expect(wrapper.find('main').text()).toContain('Join the association register')
  })

  // The switcher is production-visible here, not behind a localhost-only
  // affordance on one view.
  it('offers the language switcher in its header', async () => {
    const wrapper = await mountShell('/')

    const selector = wrapper.findComponent({ name: 'LocaleSelector' })
    expect(selector.exists()).toBe(true)
    expect(wrapper.find('header').findComponent({ name: 'LocaleSelector' }).exists()).toBe(true)
  })

  it('switches the rendered copy when the visitor picks another language', async () => {
    const wrapper = await mountShell('/')
    expect(wrapper.find('main').text()).toContain('Join the association register')

    await wrapper
      .findComponent({ name: 'LocaleSelector' })
      .findComponent({ name: 'Select' })
      .setValue('de-DE')

    expect(i18n.global.locale.value).toBe('de-DE')
  })
})
