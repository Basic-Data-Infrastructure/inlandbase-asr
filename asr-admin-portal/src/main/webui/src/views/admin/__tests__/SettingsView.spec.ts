import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'

import SettingsView from '../SettingsView.vue'
import { i18n } from '@/i18n'
import { resetMockOnboardingData } from '@/data/mock'

async function mountView() {
  const wrapper = mount(SettingsView, { global: { plugins: [createPinia(), i18n] } })
  await flushPromises()
  return wrapper
}

describe('SettingsView locale reactivity', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    resetMockOnboardingData()
    i18n.global.locale.value = 'en-GB'
  })

  afterEach(() => {
    i18n.global.locale.value = 'en-GB'
  })

  it('labels the tab navigation from the nl catalog', async () => {
    i18n.global.locale.value = 'nl-NL'

    const wrapper = await mountView()

    expect(wrapper.get('nav').attributes('aria-label')).toBe('Onderdelen van instellingen')
  })

  it('relabels the tabs on a locale switch without a remount', async () => {
    const wrapper = await mountView()
    expect(wrapper.get('nav button').text()).toBe('Terms & conditions')

    i18n.global.locale.value = 'nl-NL'
    await nextTick()

    expect(wrapper.get('nav button').text()).toBe('Algemene voorwaarden')
  })
})
