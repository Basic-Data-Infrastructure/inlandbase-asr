import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'

import ParticipantOverviewView from '@basic-data-infrastructure/participant-portal/views/participant/ParticipantOverviewView.vue'
import { expectLayoutTiers, expectWideSet, STOCK_PREFIX } from '@/__tests__/responsiveContract'
import { onboardingDataSource } from '@/data'
import type { ParticipantSummary } from '@/data'
import { i18n } from '@/i18n'
import { useParticipantsStore } from '@/stores/participants'
import * as wire from '@/data/mock/wire'

const ACME: ParticipantSummary = wire.participantSummary({ createdAt: '2026-01-04T09:00:00Z', participantId: 'p-1', legalName: 'Acme Logistics B.V.', status: 'Active' })

interface MountOptions {
  /** The caller's participations; defaults to the one active Acme row. */
  summaries?: ParticipantSummary[]
  /** Leave the store untouched (idle) so the view has to load what it reads. */
  idle?: boolean
}

async function mountOverview({ summaries = [ACME], idle = false }: MountOptions = {}) {
  const pinia = createPinia()
  setActivePinia(pinia)
  if (!idle) {
    // 'ready' too: an idle status would let the view's own ensureLoaded replace the seeded rows.
    const participants = useParticipantsStore()
    participants.summaries = summaries
    participants.status = 'ready'
  }
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/participant', name: 'participant-overview', component: { template: '<div/>' } },
      { path: '/participant/profile', name: 'participant-profile', component: { template: '<div/>' } },
      { path: '/participant/systems', name: 'participant-systems', component: { template: '<div/>' } },
    ],
  })
  await router.push('/participant')
  await router.isReady()
  return mount(ParticipantOverviewView, { global: { plugins: [i18n, pinia, router] } })
}

const withStatus = (status: 'Active' | 'Suspended') => ({ summaries: [{ ...ACME, status }] })

describe('ParticipantOverviewView', () => {
  beforeEach(() => {
    i18n.global.locale.value = 'en-GB'
  })

  afterEach(() => {
    i18n.global.locale.value = 'en-GB'
    vi.restoreAllMocks()
  })

  it('renders a landing screen, distinct from the profile', async () => {
    const wrapper = await mountOverview()

    expect(wrapper.find('[data-testid="participant-overview"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="participant-profile"]').exists()).toBe(false)
  })

  it('welcomes the active participant back by name, with the active lead', async () => {
    const wrapper = await mountOverview(withStatus('Active'))

    expect(wrapper.get('h1').text()).toBe('Welcome back, Acme Logistics B.V.')
    expect(wrapper.get('[data-testid="participant-overview-lead"]').text()).toBe(
      'Your organisation is an active participant in the Connected Trade Network.',
    )
  })

  it('shows the suspended lead for a suspended participant', async () => {
    const wrapper = await mountOverview(withStatus('Suspended'))

    expect(wrapper.get('h1').text()).toBe('Welcome back, Acme Logistics B.V.')
    expect(wrapper.get('[data-testid="participant-overview-lead"]').text()).toBe(
      "Your organisation's participation in the Connected Trade Network is currently suspended.",
    )
  })

  it('offers two tiles linking to the organisation and systems routes', async () => {
    const wrapper = await mountOverview()

    const org = wrapper.get('[data-testid="participant-overview-tile-profile"]')
    const systems = wrapper.get('[data-testid="participant-overview-tile-systems"]')
    expect(org.element.tagName).toBe('A')
    expect(org.attributes('href')).toBe('/participant/profile')
    expect(org.text()).toContain('Organisation')
    expect(systems.attributes('href')).toBe('/participant/systems')
    expect(systems.text()).toContain('Systems')
    expect(wrapper.findAll('[data-testid^="participant-overview-tile-"]')).toHaveLength(2)
  })

  it('stacks the tiles below the desktop breakpoint and sits them two-up from it', async () => {
    const wrapper = await mountOverview()

    const grid = wrapper.get('[data-testid="participant-overview-tiles"]')
    expect(grid.classes()).toContain('grid')
    expect(grid.classes()).toContain('desktop:grid-cols-2')
    expect(grid.classes()).not.toContain('grid-cols-2')
    expect(wrapper.html()).not.toMatch(STOCK_PREFIX)
  })

  // The drop sets the Landing h1 at 26px: the named `text-page-title` token,
  // not `text-detail-title` and not the arbitrary `text-[22px]` literal.
  it('renders the title with the page-title token, not the detail-title one', async () => {
    const title = (await mountOverview()).get('h1')

    expect(title.classes()).toContain('text-page-title')
    expect(title.classes()).not.toContain('text-detail-title')
    expect(title.classes()).not.toContain('text-[22px]')
  })

  it('gives each tile the 13px card corner, not the tile corner', async () => {
    const tiles = (await mountOverview()).findAll('[data-testid^="participant-overview-tile-"]')

    expect(tiles).toHaveLength(2)
    for (const tile of tiles) {
      expect(tile.classes()).toContain('rounded-card')
      expect(tile.classes()).not.toContain('rounded-tile')
    }
  })

  const noLeadRows: Array<[string, ParticipantSummary[]]> = [
    ['no summaries', []],
    [
      'two summaries',
      [
        wire.participantSummary({ createdAt: '2026-01-04T09:00:00Z', participantId: 'p-1', legalName: 'Acme B.V.', status: 'Active' }),
        wire.participantSummary({ createdAt: '2026-01-04T09:00:00Z', participantId: 'p-2', legalName: 'Beta B.V.', status: 'Active' }),
      ],
    ],
  ]

  it.each(noLeadRows)('renders no lead for %s', async (_name, summaries) => {
    const wrapper = await mountOverview({ summaries })
    await flushPromises()

    expect(wrapper.find('[data-testid="participant-overview-lead"]').exists()).toBe(false)
  })

  it.each([
    ['nl-NL', 'Welkom terug, Acme Logistics B.V.'],
    ['de-DE', 'Willkommen zurück, Acme Logistics B.V.'],
  ] as const)('translates the heading in %s', async (locale, heading) => {
    i18n.global.locale.value = locale

    expect((await mountOverview()).get('h1').text()).toBe(heading)
  })
})

describe('ParticipantOverviewView loading', () => {
  afterEach(() => vi.restoreAllMocks())

  it('loads what it reads: an idle store triggers one listMyParticipants call on mount', async () => {
    const list = vi.spyOn(onboardingDataSource, 'listMyParticipants').mockResolvedValue([ACME])

    const wrapper = await mountOverview({ idle: true })
    await flushPromises()

    expect(list).toHaveBeenCalledTimes(1)
    expect(wrapper.get('h1').text()).toBe('Welcome back, Acme Logistics B.V.')
  })

  it('prints no router warning when mounted on a matching route', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    await mountOverview()

    expect(warn.mock.calls.filter(([m]) => String(m).includes('[Vue Router warn]'))).toHaveLength(0)
  })
})

describe('ParticipantOverviewView responsive layout', () => {
  it('pads 20px on mobile, 28px from tablet, and keeps its desktop 40px by 32px at wide', async () => {
    const wrapper = await mountOverview()

    const root = wrapper.get('[data-testid="participant-overview"]')
    expectLayoutTiers(root.classes(), {
      mobile: ['px-5', 'py-5'],
      tablet: ['px-7', 'py-7'],
      wide: ['px-10', 'py-8'],
    })
    expectWideSet(root.classes(), ['px-10', 'py-8'], { shadowed: ['px-5', 'py-5', 'px-7', 'py-7'] })
    expect(wrapper.html()).not.toMatch(STOCK_PREFIX)
  })
})
