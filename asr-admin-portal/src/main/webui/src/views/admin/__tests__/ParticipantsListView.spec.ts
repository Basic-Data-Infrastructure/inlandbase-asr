import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'

import ParticipantsListView from '@basic-data-infrastructure/admin-portal/views/admin/ParticipantsListView.vue'
import ServiceUnavailable from '@/components/ServiceUnavailable.vue'
import { routes } from '@/router'
import { i18n } from '@/i18n'
import { onboardingDataSource } from '@/data'
import { resetMockOnboardingData, setMockAllParticipantSummaries } from '@/data/mock'
import { PARTICIPANT_ID, SECOND_PARTICIPANT_ID } from '@/data/mock/participantFixtures'

let pinia: Pinia
let router: Router

async function mountView() {
  router.push('/admin/participants')
  await router.isReady()
  const wrapper = mount(ParticipantsListView, {
    global: { plugins: [pinia, router, i18n] },
  })
  await flushPromises()
  return wrapper
}

describe('ParticipantsListView copy', () => {
  beforeEach(() => {
    resetMockOnboardingData()
    pinia = createPinia()
    setActivePinia(pinia)
    router = createRouter({ history: createMemoryHistory(), routes })
    i18n.global.locale.value = 'en-GB'
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('leads with what the list is and what suspending does', async () => {
    const wrapper = await mountView()

    expect(wrapper.text()).toContain(
      'Organisations admitted to the network. Suspending a participant pauses its access and that of its connected systems.',
    )
  })

  it('explains an empty list by pointing at Onboarding requests', async () => {
    vi.spyOn(onboardingDataSource, 'listAllParticipants').mockResolvedValue([])
    const wrapper = await mountView()

    const empty = wrapper.get('[data-testid="empty-state"]')
    expect(empty.text()).toContain('No participants yet')
    expect(empty.text()).toContain('Organisations appear here once their onboarding request is approved in Onboarding requests.')
  })
})

describe('ParticipantsListView', () => {
  beforeEach(() => {
    resetMockOnboardingData()
    pinia = createPinia()
    setActivePinia(pinia)
    router = createRouter({ history: createMemoryHistory(), routes })
    i18n.global.locale.value = 'en-GB'
  })

  it('renders one row per participant, in server order, with legal name and status', async () => {
    const wrapper = await mountView()

    const rows = wrapper.findAll('[data-testid="participant-row"]')
    expect(rows).toHaveLength(2)
    expect(rows[0]!.text()).toContain('North Sea Logistics B.V.')
    expect(rows[1]!.text()).toContain('Antwerp Freight Analytics BV')
    expect(wrapper.findAll('[data-testid="participant-status-chip"]')[0]!.text()).toBe('Active')
    expect(wrapper.findAll('[data-testid="participant-status-chip"]')[1]!.text()).toBe('Suspended')
  })

  it('navigates to the admin Participant detail screen for the clicked row (COMP-939)', async () => {
    const wrapper = await mountView()

    const row = wrapper.findAll('[data-testid="participant-row"]')[0]!
    await row.trigger('click')
    await flushPromises()

    expect(router.currentRoute.value.name).toBe('admin-participant-detail')
    expect(router.currentRoute.value.params.participantId).toBe(PARTICIPANT_ID)
  })

  it('renders all four columns per the 2026-08-31 admin-portal drop: Organisation, Location, Status, Registered since', async () => {
    const wrapper = await mountView()

    const headers = wrapper.findAll('[role="columnheader"]').map((h) => h.text())
    expect(headers).toEqual(['Organisation', 'Location', 'Status', 'Registered since'])
  })

  it('renders each row\'s location (city, country) and registered-since date from the participant summary', async () => {
    const wrapper = await mountView()

    const locations = wrapper.findAll('[data-testid="participant-location"]')
    expect(locations[0]!.text()).toBe('Rotterdam, Netherlands')
    expect(locations[1]!.text()).toBe('Antwerpen, Belgium')

    const since = wrapper.findAll('[data-testid="participant-registered-since"]')
    expect(since).toHaveLength(2)
    expect(since[0]!.text()).not.toBe('')
  })

  it('renders column headers with the mono table-header treatment (2026-08-31 admin-portal drop)', async () => {
    const wrapper = await mountView()

    const headerRow = wrapper.find('[role="row"]')
    expect(headerRow.classes()).toEqual(
      expect.arrayContaining(['font-mono', 'text-[10.5px]', 'uppercase', 'tracking-[0.06em]']),
    )
  })

  it('keeps participant rows as real <button> elements with a canvas hover background, and tints a Suspended row', async () => {
    const wrapper = await mountView()

    const rows = wrapper.findAll('[data-testid="participant-row"]')
    expect(rows).toHaveLength(2)
    rows.forEach((row) => expect(row.element.tagName).toBe('BUTTON'))
    rows.forEach((row) => expect(row.classes()).toContain('hover:bg-canvas'))

    // First fixture is Active, second is Suspended (see the ordering assertion above).
    expect(rows[0]!.classes()).not.toContain('bg-[#fffdf8]')
    expect(rows[1]!.classes()).toContain('bg-[#fffdf8]')
  })

  it('renders an explicit empty state and no rows when the register is empty', async () => {
    setMockAllParticipantSummaries([])

    const wrapper = await mountView()

    const emptyState = wrapper.find('[data-testid="empty-state"]')
    expect(emptyState.exists()).toBe(true)
    // Renders through the shared EmptyStateCard.
    expect(emptyState.find('[data-testid="empty-state-icon-well"]').exists()).toBe(true)
    expect(wrapper.findAll('[data-testid="participant-row"]')).toHaveLength(0)
    expect(wrapper.find('table').exists()).toBe(false)
  })

  it('renders the shared ServiceUnavailable when the listing fails, and Retry loads again', async () => {
    const spy = vi
      .spyOn(onboardingDataSource, 'listAllParticipants')
      .mockRejectedValueOnce(new Error('boom'))

    const wrapper = await mountView()

    expect(wrapper.findComponent(ServiceUnavailable).exists()).toBe(true)
    expect(wrapper.find('[data-testid="load-error"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="empty-state"]').exists()).toBe(false)
    expect(wrapper.findAll('[data-testid="participant-row"]')).toHaveLength(0)

    spy.mockResolvedValueOnce([
      { participantId: SECOND_PARTICIPANT_ID, legalName: 'Antwerp Freight Analytics BV', status: 'Suspended' },
    ])
    await wrapper.find('[data-testid="service-unavailable-retry"]').trigger('click')
    await flushPromises()

    expect(spy).toHaveBeenCalledTimes(2)
    expect(wrapper.findComponent(ServiceUnavailable).exists()).toBe(false)
    expect(wrapper.findAll('[data-testid="participant-row"]')).toHaveLength(1)
  })

  it('shows only the Service unavailable card, with exactly one h1, when the listing fails', async () => {
    vi.spyOn(onboardingDataSource, 'listAllParticipants').mockRejectedValueOnce(new Error('boom'))

    const wrapper = await mountView()

    const headings = wrapper.findAll('h1')
    expect(headings).toHaveLength(1)
    expect(headings[0]!.text()).toBe('Service unavailable')
    expect(wrapper.text()).not.toContain('Organisations admitted to the network')
  })
})
