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
import * as wire from '@/data/mock/wire'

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

  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  const names = (wrapper: Awaited<ReturnType<typeof mountView>>) =>
    wrapper.findAll('[data-testid="participant-link"]').map((link) => link.text())

  async function clearFilters(wrapper: Awaited<ReturnType<typeof mountView>>) {
    const clear = wrapper.find('[data-testid="clear-all-filters"]')
    if (clear.exists()) await clear.trigger('click')
  }

  it('opens newest first, with each participant\'s identifier, status, users, systems and registration date', async () => {
    const wrapper = await mountView()
    await clearFilters(wrapper)

    expect(names(wrapper)).toEqual(['Antwerp Freight Analytics BV', 'North Sea Logistics B.V.'])
    const northSea = wrapper.findAll('[data-testid="participant-row"]')[1]!
    expect(northSea.get('[data-testid="participant-identifier"]').text()).toBe('KvK 54888085')
    expect(northSea.get('[data-testid="participant-status-chip"]').text()).toBe('Active')
    expect(northSea.get('[data-testid="participant-users"]').text()).toBe('2')
    expect(northSea.get('[data-testid="participant-systems"]').text()).toBe('4')
    expect(northSea.get('[data-testid="participant-registered-since"]').text()).not.toBe('')
  })

  it('shows a dash where the backend does not send a field yet, and says the identifier is not known', async () => {
    vi.spyOn(onboardingDataSource, 'listAllParticipants').mockResolvedValue([
      wire.participantSummary({ participantId: PARTICIPANT_ID, legalName: 'North Sea Logistics B.V.', status: 'Active', createdAt: '2026-01-04T09:00:00Z' }),
    ])
    const wrapper = await mountView()
    await clearFilters(wrapper)

    const row = wrapper.get('[data-testid="participant-row"]')
    expect(row.get('[data-testid="participant-users"]').text()).toBe('–')
    expect(row.get('[data-testid="participant-identifier"]').text()).toBe('Not known yet')
  })

  it('links the organisation name to the admin Participant detail screen', async () => {
    const wrapper = await mountView()
    await clearFilters(wrapper)

    const link = wrapper.findAll('[data-testid="participant-link"]').find((found) => found.text() === 'North Sea Logistics B.V.')!
    expect(link.attributes('href')).toBe(`/admin/participants/${PARTICIPANT_ID}`)
  })

  it('names its columns, and sorts by organisation on a click', async () => {
    const wrapper = await mountView()
    await clearFilters(wrapper)

    const headers = wrapper.findAll('[role="columnheader"]').map((header) => header.text().replace(/[↑↓].*$/, '').trim())
    expect(headers).toEqual(['Organisation', 'Signals', 'Location', 'Status', 'Users', 'Systems', 'Registered'])
    expect(wrapper.find('[data-testid="column-header-signals"] button').exists()).toBe(false)

    await wrapper.get('[data-testid="column-header-organisation"] button').trigger('click')
    expect(names(wrapper)).toEqual(['Antwerp Freight Analytics BV', 'North Sea Logistics B.V.'])
    await wrapper.get('[data-testid="column-header-organisation"] button').trigger('click')
    expect(names(wrapper)).toEqual(['North Sea Logistics B.V.', 'Antwerp Freight Analytics BV'])
  })

  it('searches as the admin types, on a linked user\'s name too, and says when nothing matches', async () => {
    const wrapper = await mountView()
    await clearFilters(wrapper)

    await wrapper.get('[data-testid="search-input"]').setValue('lotte')
    expect(names(wrapper)).toEqual(['Antwerp Freight Analytics BV'])
    expect(wrapper.get('[data-testid="result-count"]').text()).toBe('1 participant')

    await wrapper.get('[data-testid="search-input"]').setValue('nobody here')
    expect(wrapper.get('[data-testid="no-results"]').text()).toContain('No participants found')

    await wrapper.get('[data-testid="no-results"] button').trigger('click')
    expect(names(wrapper)).toHaveLength(2)
  })

  it('filters on country with a chip that switches it off again', async () => {
    const wrapper = await mountView()
    await clearFilters(wrapper)

    await wrapper.get('[data-testid="filter-country"] [data-testid="filter-button"]').trigger('click')
    const belgium = wrapper.findAll('[data-testid="filter-option"]').find((option) => option.text().includes('Belgium'))!
    expect(belgium.text()).toContain('1')
    await belgium.get('input').setValue(true)

    expect(names(wrapper)).toEqual(['Antwerp Freight Analytics BV'])
    const chip = wrapper.get('[data-testid="filter-chip"]')
    expect(chip.text()).toContain('Country: Belgium')

    await chip.get('button').trigger('click')
    expect(names(wrapper)).toHaveLength(2)
  })

  it('filters on status, and names the choice in a chip', async () => {
    const wrapper = await mountView()
    await clearFilters(wrapper)

    await wrapper.get('[data-testid="filter-status"] [data-testid="filter-button"]').trigger('click')
    const suspended = wrapper.findAll('[data-testid="filter-option"]').find((option) => option.text().includes('Suspended'))!
    expect(suspended.text()).toContain('1')
    await suspended.get('input').setValue(true)

    expect(names(wrapper)).toEqual(['Antwerp Freight Analytics BV'])
    expect(wrapper.get('[data-testid="filter-chip"]').text()).toContain('Status: Suspended')
  })

  it('shows a participant without a system in the Signals column, and filters on that signal', async () => {
    vi.spyOn(onboardingDataSource, 'listAllSystems').mockResolvedValue([])
    vi.spyOn(onboardingDataSource, 'listAllParticipants').mockResolvedValue([
      wire.participantSummary({ participantId: PARTICIPANT_ID, legalName: 'North Sea Logistics B.V.', status: 'Active', createdAt: '2026-01-04T09:00:00Z' }),
    ])
    const wrapper = await mountView()
    await clearFilters(wrapper)

    const row = wrapper.get('[data-testid="participant-row"]')
    expect(row.find('[data-testid="marker-no-system"]').exists()).toBe(true)

    await wrapper.get('[data-testid="filter-signals"] [data-testid="filter-button"]').trigger('click')
    const noSystem = wrapper.findAll('[data-testid="filter-option"]').find((option) => option.text().includes('No system yet'))!
    await noSystem.get('input').setValue(true)
    expect(names(wrapper)).toEqual(['North Sea Logistics B.V.'])
    expect(wrapper.get('[data-testid="filter-chip"]').text()).toContain('Signals: No system yet')
  })

  it('keeps a ticked country in the menu when no participant has it any more, so it can be unticked there', async () => {
    const wrapper = await mountView()
    await clearFilters(wrapper)
    await wrapper.get('[data-testid="filter-country"] [data-testid="filter-button"]').trigger('click')
    await wrapper.findAll('[data-testid="filter-option"]').find((option) => option.text().includes('Belgium'))!.get('input').setValue(true)
    wrapper.unmount()

    vi.spyOn(onboardingDataSource, 'listAllParticipants').mockResolvedValue([
      wire.participantSummary({ participantId: PARTICIPANT_ID, legalName: 'North Sea Logistics B.V.', status: 'Active', countryCode: 'NL', createdAt: '2026-01-04T09:00:00Z' }),
    ])
    const again = await mountView()
    await again.get('[data-testid="filter-country"] [data-testid="filter-button"]').trigger('click')

    const options = again.findAll('[data-testid="filter-option"]').map((option) => option.text())
    expect(options.some((text) => text.includes('Belgium'))).toBe(true)
    again.unmount()
  })

  it('switches the Suspended card on as a quick filter, and off again with a second click', async () => {
    const wrapper = await mountView()
    await clearFilters(wrapper)

    const card = wrapper.get('[data-testid="kpi-tile-suspended"]')
    expect(card.get('[data-testid="kpi-value"]').text()).toBe('1')
    await card.trigger('click')

    expect(card.attributes('aria-pressed')).toBe('true')
    expect(names(wrapper)).toEqual(['Antwerp Freight Analytics BV'])

    await card.trigger('click')
    expect(names(wrapper)).toHaveLength(2)
  })

  it('counts the participants without a connected system, and leaves the count out when the systems cannot be read', async () => {
    vi.spyOn(onboardingDataSource, 'listAllSystems').mockRejectedValueOnce(new Error('boom'))
    const wrapper = await mountView()

    const card = wrapper.get('[data-testid="kpi-tile-noSystems"]')
    expect(card.get('[data-testid="kpi-value"]').text()).toBe('–')
    expect(card.attributes('disabled')).toBeDefined()
    expect(wrapper.findAll('[data-testid="participant-systems"]').map((cell) => cell.text())).toEqual(['–', '–'])
  })

  it('marks a participant admitted in the last 30 days as new', async () => {
    vi.useFakeTimers({ now: new Date('2026-08-10T09:00:00Z'), toFake: ['Date'] })
    vi.spyOn(onboardingDataSource, 'listAllParticipants').mockResolvedValue([
      wire.participantSummary({ participantId: PARTICIPANT_ID, legalName: 'Old B.V.', status: 'Active', createdAt: '2026-01-04T09:00:00Z' }),
      wire.participantSummary({ participantId: SECOND_PARTICIPANT_ID, legalName: 'Fresh B.V.', status: 'Active', createdAt: '2026-08-01T09:00:00Z' }),
    ])
    const wrapper = await mountView()
    await clearFilters(wrapper)

    const rows = wrapper.findAll('[data-testid="participant-row"]')
    expect(rows[0]!.text()).toContain('Fresh B.V.')
    expect(rows[0]!.find('[data-testid="marker-new"]').exists()).toBe(true)
    expect(rows[1]!.find('[data-testid="marker-new"]').exists()).toBe(false)
  })

  it('renders an explicit empty state and no table when the register is empty', async () => {
    setMockAllParticipantSummaries([])

    const wrapper = await mountView()

    const emptyState = wrapper.find('[data-testid="empty-state"]')
    expect(emptyState.exists()).toBe(true)
    expect(emptyState.find('[data-testid="empty-state-icon-well"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="participants-table"]').exists()).toBe(false)
  })

  it('renders the shared ServiceUnavailable when the listing fails, and Retry loads again', async () => {
    const spy = vi
      .spyOn(onboardingDataSource, 'listAllParticipants')
      .mockRejectedValueOnce(new Error('boom'))

    const wrapper = await mountView()

    expect(wrapper.findComponent(ServiceUnavailable).exists()).toBe(true)
    expect(wrapper.find('[data-testid="empty-state"]').exists()).toBe(false)
    expect(wrapper.findAll('[data-testid="participant-row"]')).toHaveLength(0)

    spy.mockResolvedValueOnce([
      wire.participantSummary({ participantId: SECOND_PARTICIPANT_ID, legalName: 'Antwerp Freight Analytics BV', status: 'Suspended', createdAt: '2026-06-20T09:00:00Z' }),
    ])
    await wrapper.find('[data-testid="service-unavailable-retry"]').trigger('click')
    await flushPromises()
    await clearFilters(wrapper)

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
