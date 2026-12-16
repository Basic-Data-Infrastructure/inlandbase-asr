import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import PrimeVue from 'primevue/config'

import SystemsListView from '@basic-data-infrastructure/admin-portal/views/admin/SystemsListView.vue'
import ServiceUnavailable from '@/components/ServiceUnavailable.vue'
import { routes } from '@/router'
import { i18n } from '@/i18n'
import { onboardingDataSource } from '@/data'
import type { SystemAuditEntry, SystemListItem } from '@/data'
import { resetMockOnboardingData } from '@/data/mock'
import { systemAuditPayload } from '@/lib/systemAuditPresentation'
import * as wire from '@/data/mock/wire'

const NORTH = '00000000-0000-4000-8000-0000000000a1'
const ANTWERP = '00000000-0000-4000-8000-0000000000a2'

const NAMES: Record<string, string> = {
  [NORTH]: 'North Sea Logistics B.V.',
  [ANTWERP]: 'Antwerp Freight Analytics BV',
}

function system(id: string, participantId: string, name: string, extra: Partial<SystemListItem> = {}): SystemListItem {
  const { kind = 'CLIENT', operatedByAssociation = false, ...rest } = extra
  const base = wire.system({
    id,
    participantId,
    participantName: NAMES[participantId] ?? null,
    name,
    clientId: `system-${id}`,
    status: 'ACTIVE',
    relationshipType: 'OWN',
    validFrom: '2026-03-02T10:00:00Z',
    ...rest,
  })
  return { ...base, kind, operatedByAssociation }
}

const ASSOCIATION = '00000000-0000-4000-8000-0000000000a3'
NAMES[ASSOCIATION] = 'BDI Association'

const SYSTEMS: SystemListItem[] = [
  system('s-live', NORTH, 'Logiflow'),
  system('s-suspended', ANTWERP, 'Freight Planner', { suspended: true, status: 'SUSPENDED', kind: 'GENERAL' }),
  system('s-archived', ANTWERP, 'Legacy Gateway', {
    archived: true,
    status: 'ARCHIVED',
    validUntil: '2026-07-20T09:00:00Z',
  }),
  system('s-ours', ASSOCIATION, 'Register sync', { kind: 'GENERAL', operatedByAssociation: true, validFrom: '2026-01-10T10:00:00Z' }),
]

let pinia: Pinia
let router: Router
let mounted: VueWrapper | undefined

/** Mounts the list as an admin opens it. The filters outlive the view, so a test starts by clearing them. */
async function mountView(path = '/admin/systems', { keepFilters = false } = {}) {
  router.push(path)
  await router.isReady()
  mounted = mount(SystemsListView, {
    global: { plugins: [pinia, router, i18n, PrimeVue], stubs: { transition: false } },
    attachTo: document.body,
  })
  await flushPromises()
  const clear = mounted.find('[data-testid="clear-all-filters"]')
  if (!keepFilters && clear.exists()) await clear.trigger('click')
  return mounted
}

/** Opens a filter menu and ticks the option whose text includes `label`. */
async function tick(wrapper: VueWrapper, filter: string, label: string) {
  const button = wrapper.get(`[data-testid="${filter}"] [data-testid="filter-button"]`)
  if (button.attributes('aria-expanded') !== 'true') await button.trigger('click')
  const option = wrapper.findAll('[data-testid="filter-option"]').find((candidate) => candidate.text().includes(label))
  if (!option) throw new Error(`No option ${label} in ${filter}`)
  await option.get('input').setValue(true)
}

function optionCounts(wrapper: VueWrapper): Record<string, string> {
  return Object.fromEntries(
    wrapper.findAll('[data-testid="filter-option"]').map((option) => {
      const [, label, count] = /^(.*?)\s*(\d+)$/.exec(option.text().trim())!
      return [label!, count!]
    }),
  )
}

function rowNames(wrapper: VueWrapper): string[] {
  return wrapper.findAll('[data-testid="system-row-name"]').map((cell) => cell.text())
}

describe('SystemsListView', () => {
  beforeEach(() => {
    resetMockOnboardingData()
    pinia = createPinia()
    setActivePinia(pinia)
    router = createRouter({ history: createMemoryHistory(), routes })
    i18n.global.locale.value = 'en-GB'
    vi.spyOn(onboardingDataSource, 'listAllSystems').mockResolvedValue(SYSTEMS)
  })

  afterEach(() => {
    mounted?.unmount()
    mounted = undefined
    document.body.innerHTML = ''
    vi.restoreAllMocks()
  })

  it('is reachable at /admin/systems', () => {
    expect(router.resolve('/admin/systems').name).toBe('admin-systems')
  })

  it('shows each system with its system ID, participant, type, status and start date', async () => {
    const wrapper = await mountView()

    const live = wrapper.get('[data-testid="system-row"][data-system-id="s-live"]')
    expect(live.get('[data-testid="system-row-client-id"]').attributes('title')).toBe('system-s-live')
    expect(live.get('[data-testid="system-row-participant"]').text()).toBe('North Sea Logistics B.V.')
    expect(live.get('[data-testid="system-row-type"]').text()).toBe('Client system')
    expect(live.get('[data-testid="system-row-status"]').text()).toBe('Active')
    expect(live.get('[data-testid="system-row-valid-from"]').text()).toBe('2 Mar 2026')

    const archived = wrapper.get('[data-testid="system-row"][data-system-id="s-archived"]')
    expect(archived.get('[data-testid="system-row-status"]').text()).toBe('Archived')
    expect(wrapper.find('[data-testid="column-header-validUntil"]').exists()).toBe(false)
  })

  it('opens with every system, active first and archived last, by name within a status', async () => {
    const wrapper = await mountView()

    expect(rowNames(wrapper)).toEqual(['Logiflow', 'Register sync', 'Freight Planner', 'Legacy Gateway'])
    expect(wrapper.get('[data-testid="result-count"]').text()).toBe('4 systems')
  })

  it("marks the association's own systems, and only those", async () => {
    const wrapper = await mountView()

    const tag = wrapper.get('[data-system-id="s-ours"] [data-testid="system-row-association"]')
    expect(tag.attributes('aria-label')).toBe('Operated by the association itself')
    expect(tag.text()).toMatch(/^Association/)
    expect(wrapper.find('[data-system-id="s-live"] [data-testid="system-row-association"]').exists()).toBe(false)
  })

  it('cuts a long system ID in the middle and keeps it whole on hover', async () => {
    const long = 'system-00000000-0000-4000-8000-0000000f3130'
    vi.spyOn(onboardingDataSource, 'listAllSystems').mockResolvedValue([system('s-long', NORTH, 'Long', { clientId: long })])
    const wrapper = await mountView()

    const id = wrapper.get('[data-testid="system-row-client-id"]')
    expect(id.text()).toBe('system-0000…0f3130')
    expect(id.attributes('title')).toBe(long)
  })

  it('copies the whole system ID', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    const wrapper = await mountView()

    await wrapper.get('[data-system-id="s-live"] [data-testid="system-row-copy-id"]').trigger('click')
    await flushPromises()

    expect(writeText).toHaveBeenCalledWith('system-s-live')
    expect(wrapper.get('[data-system-id="s-live"] [data-testid="system-row-copy-id"]').attributes('aria-label')).toBe('System ID copied')
  })

  describe('search', () => {
    it.each([
      ['a system name', 'logi', ['Logiflow']],
      ['a system ID', 'SYSTEM-S-ARCH', ['Legacy Gateway']],
      ["a participant's name", 'antwerp', ['Freight Planner', 'Legacy Gateway']],
    ])('finds systems by %s, ignoring case', async (_what, needle, expected) => {
      const wrapper = await mountView()

      await wrapper.get('[data-testid="search-input"]').setValue(needle)

      expect(rowNames(wrapper)).toEqual(expected)
    })

    it('says nothing was found, and offers to clear the search', async () => {
      const wrapper = await mountView()

      await wrapper.get('[data-testid="search-input"]').setValue('nothing like this')

      expect(wrapper.get('[data-testid="no-results"]').text()).toContain('No systems found')
      await wrapper.get('[data-testid="no-results"] button').trigger('click')
      expect(rowNames(wrapper)).toHaveLength(4)
    })
  })

  describe('filters', () => {
    it('narrows the list by status, and names it in a chip', async () => {
      const wrapper = await mountView()

      await tick(wrapper, 'filter-status', 'Suspended')
      await tick(wrapper, 'filter-status', 'Archived')

      expect(rowNames(wrapper)).toEqual(['Freight Planner', 'Legacy Gateway'])
      expect(wrapper.get('[data-testid="filter-chip"][data-filter-key="status"]').attributes('aria-label')).toBe(
        'Status: Suspended, Archived',
      )
    })

    it('shows which systems of one participant are active', async () => {
      const wrapper = await mountView()

      await tick(wrapper, 'filter-participant', 'Antwerp Freight')
      expect(rowNames(wrapper)).toEqual(['Freight Planner', 'Legacy Gateway'])

      await tick(wrapper, 'filter-status', 'Active')
      expect(rowNames(wrapper)).toEqual([])
      expect(wrapper.find('[data-testid="no-results"]').exists()).toBe(true)
    })

    it("tells the association's systems from the participants'", async () => {
      const wrapper = await mountView()

      await tick(wrapper, 'filter-owner', 'Association')

      expect(rowNames(wrapper)).toEqual(['Register sync'])
    })

    it('narrows the list by type', async () => {
      const wrapper = await mountView()

      await tick(wrapper, 'filter-type', 'General system')

      expect(rowNames(wrapper)).toEqual(['Register sync', 'Freight Planner'])
    })

    it("counts each option with every other filter on, but not the option's own", async () => {
      const wrapper = await mountView()
      await tick(wrapper, 'filter-participant', 'Antwerp Freight')
      await tick(wrapper, 'filter-status', 'Suspended')

      expect(optionCounts(wrapper)).toEqual({ Active: '0', Suspended: '1', Archived: '1' })
    })

    it('offers each participant that operates a listed system, by name', async () => {
      const wrapper = await mountView()

      await wrapper.get('[data-testid="filter-participant"] [data-testid="filter-button"]').trigger('click')

      expect(Object.keys(optionCounts(wrapper))).toEqual(['Antwerp Freight Analytics BV', 'BDI Association', 'North Sea Logistics B.V.'])
    })

    it("opens on one participant's systems from a link", async () => {
      const wrapper = await mountView(`/admin/systems?participant=${ANTWERP}`, { keepFilters: true })

      expect(rowNames(wrapper)).toEqual(['Freight Planner', 'Legacy Gateway'])
      expect(wrapper.get('[data-testid="filter-chip"][data-filter-key="participant"]').text()).toContain('Antwerp Freight Analytics BV')
    })

    it('keeps the filters on the way back after opening from a participant link', async () => {
      let wrapper = await mountView(`/admin/systems?participant=${ANTWERP}`, { keepFilters: true })
      await flushPromises()
      expect(router.currentRoute.value.query.participant).toBeUndefined()
      await tick(wrapper, 'filter-status', 'Archived')
      wrapper.unmount()

      wrapper = await mountView(router.currentRoute.value.fullPath, { keepFilters: true })

      expect(rowNames(wrapper)).toEqual(['Legacy Gateway'])
    })

    it('keeps the filters on the way back from a participant', async () => {
      let wrapper = await mountView()
      await tick(wrapper, 'filter-status', 'Archived')
      wrapper.unmount()

      wrapper = await mountView('/admin/systems', { keepFilters: true })

      expect(rowNames(wrapper)).toEqual(['Legacy Gateway'])
    })
  })

  describe('KPI cards', () => {
    it('counts the active systems, then breaks them down by kind and owner', async () => {
      const wrapper = await mountView()

      expect(wrapper.get('[data-testid="kpi-active"] [data-testid="kpi-value"]').text()).toBe('2')
      expect(wrapper.get('[data-testid="kpi-rest"]').text()).toContain('1 suspended')
      expect(wrapper.get('[data-testid="kpi-rest"]').text()).toContain('1 archived')
      expect(wrapper.get('[data-testid="kpi-tile-client"] [data-testid="kpi-value"]').text()).toBe('1')
      expect(wrapper.get('[data-testid="kpi-tile-general"] [data-testid="kpi-value"]').text()).toBe('1')
      expect(wrapper.get('[data-testid="kpi-tile-association"] [data-testid="kpi-value"]').text()).toBe('1')
    })

    it('switches a slice on as a quick filter, puts the other filters aside, and brings them back', async () => {
      const wrapper = await mountView()
      await tick(wrapper, 'filter-status', 'Archived')

      await wrapper.get('[data-testid="kpi-tile-general"]').trigger('click')
      expect(rowNames(wrapper)).toEqual(['Register sync'])
      expect(wrapper.get('[data-testid="kpi-tile-general"]').attributes('aria-pressed')).toBe('true')

      await wrapper.get('[data-testid="kpi-tile-general"]').trigger('click')
      expect(rowNames(wrapper)).toEqual(['Legacy Gateway'])
    })
  })

  it('links each participant to its admin detail screen', async () => {
    const wrapper = await mountView()

    const link = wrapper.get('[data-system-id="s-live"] [data-testid="system-row-participant"] a')
    expect(link.attributes('href')).toBe(`/admin/participants/${NORTH}`)
  })

  it('shows the id, still linked, for a participant with no legal name recorded', async () => {
    const unnamed = '00000000-0000-4000-8000-0000000000ff'
    vi.spyOn(onboardingDataSource, 'listAllSystems').mockResolvedValue([system('s-unnamed', unnamed, 'Unnamed')])
    const wrapper = await mountView()

    const cell = wrapper.get('[data-system-id="s-unnamed"] [data-testid="system-row-participant"]')
    expect(cell.text()).toBe(unnamed)
    expect(cell.get('a').attributes('href')).toBe(`/admin/participants/${unnamed}`)
  })

  it('reads every system once, without a participants read', async () => {
    const participantsRead = vi.spyOn(onboardingDataSource, 'listAllParticipants')
    await mountView()

    expect(onboardingDataSource.listAllSystems).toHaveBeenCalledTimes(1)
    expect(participantsRead).not.toHaveBeenCalled()
  })

  it('shows the relationship type while the backend sends no kind', async () => {
    vi.spyOn(onboardingDataSource, 'listAllSystems').mockResolvedValue([{ ...system('s-plain', NORTH, 'Plain'), kind: undefined }])
    const wrapper = await mountView()

    expect(wrapper.get('[data-testid="system-row-type"]').text()).toBe('Own system')
  })

  it("follows a link to another participant's systems while the list is open", async () => {
    const wrapper = await mountView(`/admin/systems?participant=${NORTH}`, { keepFilters: true })
    expect(rowNames(wrapper)).toEqual(['Logiflow'])

    await router.push(`/admin/systems?participant=${ANTWERP}`)
    await flushPromises()

    expect(rowNames(wrapper)).toEqual(['Freight Planner', 'Legacy Gateway'])
  })

  it("opens a system's activity from its audit trail", async () => {
    const trail: SystemAuditEntry[] = [
      wire.systemAuditEntry({ performedByAdmin: true,
        id: 'r2',
        createdAt: '2026-05-04T08:00:00Z',
        entityType: 'System',
        entityKey: 's-live',
        action: 'Suspended',
        performedByName: 'Jane Admin',
        payload: { reason: 'Secret may have leaked' } as unknown as SystemAuditEntry['payload'],
      }),
      wire.systemAuditEntry({ performedByAdmin: false, id: 'r1', createdAt: '2026-03-02T10:00:00Z', entityType: 'System', entityKey: 's-live', action: 'Added' }),
    ]
    const read = vi.spyOn(onboardingDataSource, 'getSystemAuditTrail').mockResolvedValue(trail)
    const wrapper = await mountView()

    await wrapper.get('[data-system-id="s-live"] [data-testid="system-row-activity"]').trigger('click')
    await flushPromises()

    expect(read).toHaveBeenCalledWith('s-live')
    const dialog = wrapper.get('[data-testid="system-activity-dialog"]')
    expect(dialog.text()).toContain('Logiflow')
    const entries = dialog.findAll('[data-testid="system-activity-entry"]')
    expect(entries.map((entry) => entry.get('[data-testid="system-activity-action"]').text())).toEqual([
      'System suspended',
      'System registered',
    ])
    expect(entries[0]!.text()).toContain('Secret may have leaked')
    expect(entries[0]!.get('[data-testid="system-activity-actor"]').text()).toBe('by Jane Admin')
    expect(entries[1]!.find('[data-testid="system-activity-actor"]').exists()).toBe(false)
  })

  it.each([
    ['FormerUser', 'by former user (d1e2f3a4)'],
    ['Unavailable', 'by name currently unavailable (d1e2f3a4)'],
  ] as const)("names an actor who did not resolve in the activity as %s", async (resolution, expected) => {
    vi.spyOn(onboardingDataSource, 'getSystemAuditTrail').mockResolvedValue([
      wire.systemAuditEntry({ performedByAdmin: true,
        id: 'r1',
        createdAt: '2026-05-04T08:00:00Z',
        entityType: 'System',
        entityKey: 's-live',
        action: 'Suspended',
        performedBy: 'd1e2f3a4',
        performedByResolution: resolution,
      }),
    ])
    const wrapper = await mountView()

    await wrapper.get('[data-system-id="s-live"] [data-testid="system-row-activity"]').trigger('click')
    await flushPromises()

    expect(wrapper.get('[data-testid="system-activity-actor"]').text()).toBe(expected)
  })

  it('names an edit in the activity by the field it changed', async () => {
    vi.spyOn(onboardingDataSource, 'getSystemAuditTrail').mockResolvedValue([
      wire.systemAuditEntry({ performedByAdmin: false,
        id: 'm1',
        createdAt: '2026-05-05T08:00:00Z',
        entityType: 'System',
        entityKey: 's-live',
        action: 'Modified',
        payload: systemAuditPayload({ note: { from: null, to: 'PO-42' } }),
      }),
    ])
    const wrapper = await mountView()

    await wrapper.get('[data-system-id="s-live"] [data-testid="system-row-activity"]').trigger('click')
    await flushPromises()

    expect(wrapper.get('[data-testid="system-activity-action"]').text()).toBe('Note updated')
  })

  it("keeps the open system's activity when an earlier system's slower trail arrives late", async () => {
    let resolveFirst: (trail: SystemAuditEntry[]) => void = () => {}
    vi.spyOn(onboardingDataSource, 'getSystemAuditTrail').mockImplementation((systemId) =>
      systemId === 's-live'
        ? new Promise((resolve) => (resolveFirst = resolve))
        : Promise.resolve([
            wire.systemAuditEntry({ performedByAdmin: false, id: 'b1', createdAt: '2026-04-01T08:00:00Z', entityKey: systemId, action: 'Suspended' }),
          ]),
    )
    const wrapper = await mountView()

    await wrapper.get('[data-system-id="s-live"] [data-testid="system-row-activity"]').trigger('click')
    await wrapper.get('[data-system-id="s-suspended"] [data-testid="system-row-activity"]').trigger('click')
    await flushPromises()
    resolveFirst([wire.systemAuditEntry({ performedByAdmin: false, id: 'a1', createdAt: '2026-03-02T10:00:00Z', entityType: 'System', entityKey: 's-live', action: 'Added' })])
    await flushPromises()

    const dialog = wrapper.get('[data-testid="system-activity-dialog"]')
    expect(dialog.text()).toContain('Freight Planner')
    expect(dialog.findAll('[data-testid="system-activity-action"]').map((action) => action.text())).toEqual([
      'System suspended',
    ])
  })

  it('says there are no systems yet, without a filter bar', async () => {
    vi.spyOn(onboardingDataSource, 'listAllSystems').mockResolvedValue([])
    const wrapper = await mountView()

    expect(wrapper.find('[data-testid="system-row"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="empty-state"]').text()).toContain('No systems yet')
    expect(wrapper.find('[data-testid="filter-bar"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="kpi-tile-client"]').attributes('disabled')).toBeDefined()
  })

  it('offers a retry when the list fails to load', async () => {
    const listing = vi.spyOn(onboardingDataSource, 'listAllSystems').mockRejectedValueOnce(new Error('boom'))
    const wrapper = await mountView()

    const unavailable = wrapper.getComponent(ServiceUnavailable)
    unavailable.vm.$emit('retry')
    await flushPromises()

    expect(listing).toHaveBeenCalledTimes(2)
    expect(rowNames(wrapper)).toEqual(['Logiflow', 'Register sync', 'Freight Planner', 'Legacy Gateway'])
  })
})
