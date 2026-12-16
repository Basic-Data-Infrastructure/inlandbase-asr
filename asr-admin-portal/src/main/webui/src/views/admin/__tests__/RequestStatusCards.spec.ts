import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import PrimeVue from 'primevue/config'
import RequestsListView from '@basic-data-infrastructure/admin-portal/views/admin/RequestsListView.vue'
import { i18n } from '@/i18n'
import { resetMockOnboardingData } from '@/data/mock'

let wrapper: VueWrapper | undefined
async function mountList() {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/admin/requests', component: RequestsListView }, { path: '/:pathMatch(.*)*', component: { template: '<div />' } }] })
  await router.push('/admin/requests')
  wrapper = mount(RequestsListView, { global: { plugins: [createPinia(), router, i18n, PrimeVue] } })
  await flushPromises()
  // Filters are retained across mounts; each test starts by toggling any active status off.
  for (const card of wrapper.findAll('[data-testid^="kpi-tile-"]')) {
    if (card.attributes('aria-pressed') === 'true') await card.trigger('click')
  }
  return wrapper
}

beforeEach(() => { resetMockOnboardingData(); i18n.global.locale.value = 'en-GB' })
afterEach(() => { wrapper?.unmount(); wrapper = undefined })

describe('request status cards', () => {
  it('shows the four open statuses with counts, never check outcomes', async () => {
    const view = await mountList()
    expect(view.findAll('[data-testid^="kpi-tile-"]')).toHaveLength(4)
    expect(view.get('[data-testid="kpi-tile-NeedsReview"]').text()).toContain('3')
    expect(view.text()).not.toContain('Ready to approve')
    expect(view.find('[data-testid="kpi-tile-Created"]').exists()).toBe(true)
    expect(view.find('[data-testid="kpi-tile-InProgress"]').exists()).toBe(true)
    expect(view.find('[data-testid="kpi-tile-SentBack"]').exists()).toBe(true)
  })

  it('uses the Status filter and toggles back to the full list', async () => {
    const view = await mountList()
    const count = view.findAll('[data-testid="request-row"]').length
    const card = view.get('[data-testid="kpi-tile-NeedsReview"]')
    await card.trigger('click')
    expect(card.attributes('aria-pressed')).toBe('true')
    expect(view.get('[data-testid="filter-status"]').text()).toContain('1')
    expect(view.findAll('[data-testid="request-row"]')).toHaveLength(3)
    await card.trigger('click')
    expect(card.attributes('aria-pressed')).toBe('false')
    expect(view.findAll('[data-testid="request-row"]')).toHaveLength(count)
  })

  it('switches stages without keeping a second hidden KPI filter', async () => {
    const view = await mountList()
    await view.get('[data-testid="kpi-tile-NeedsReview"]').trigger('click')
    await view.get('[data-testid="kpi-tile-SentBack"]').trigger('click')
    expect(view.get('[data-testid="kpi-tile-NeedsReview"]').attributes('aria-pressed')).toBe('false')
    expect(view.get('[data-testid="kpi-tile-SentBack"]').attributes('aria-pressed')).toBe('true')
    expect(view.findAll('[data-testid="request-row"]')).toHaveLength(1)
  })
})
