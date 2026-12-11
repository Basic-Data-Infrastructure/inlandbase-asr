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
import type { System, SystemAuditEntry } from '@/data'
import { resetMockOnboardingData } from '@/data/mock'
import { systemAuditPayload } from '@/lib/systemAuditPresentation'

const NORTH = '00000000-0000-4000-8000-0000000000a1'
const ANTWERP = '00000000-0000-4000-8000-0000000000a2'

const NAMES: Record<string, string> = {
  [NORTH]: 'North Sea Logistics B.V.',
  [ANTWERP]: 'Antwerp Freight Analytics BV',
}

function system(id: string, participantId: string, name: string, extra: Partial<System> = {}): System {
  return {
    id,
    participantId,
    participantName: NAMES[participantId],
    name,
    clientId: `system-${id}`,
    archived: false,
    suspended: false,
    status: 'ACTIVE',
    relationshipType: 'OWN',
    validFrom: '2026-03-02T10:00:00Z',
    ...extra,
  }
}

const SYSTEMS: System[] = [
  system('s-live', NORTH, 'Logiflow'),
  system('s-suspended', ANTWERP, 'Freight Planner', { suspended: true, status: 'SUSPENDED' }),
  system('s-archived', ANTWERP, 'Legacy Gateway', {
    archived: true,
    status: 'ARCHIVED',
    validUntil: '2026-07-20T09:00:00Z',
  }),
]

let pinia: Pinia
let router: Router
let mounted: VueWrapper | undefined

async function mountView() {
  router.push('/admin/systems')
  await router.isReady()
  mounted = mount(SystemsListView, {
    global: { plugins: [pinia, router, i18n, PrimeVue], stubs: { transition: false } },
    attachTo: document.body,
  })
  await flushPromises()
  return mounted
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

  it('shows each system with its participant, own-system type, status and validity', async () => {
    const wrapper = await mountView()

    const live = wrapper.get('[data-testid="system-row"][data-system-id="s-live"]')
    expect(live.get('[data-testid="system-row-participant"]').text()).toBe('North Sea Logistics B.V.')
    expect(live.get('[data-testid="system-row-type"]').text()).toBe('Own system')
    expect(live.get('[data-testid="system-row-status"]').text()).toBe('Active')
    expect(live.get('[data-testid="system-row-valid-from"]').text()).toBe('2 Mar 2026')
    expect(live.get('[data-testid="system-row-valid-until"]').text()).toBe('—')

    const suspended = wrapper.get('[data-testid="system-row"][data-system-id="s-suspended"]')
    expect(suspended.get('[data-testid="system-row-status"]').text()).toBe('Suspended')
    expect(suspended.get('[data-testid="system-row-valid-until"]').text()).toBe('—')
  })

  it('hides archived systems until the status filter asks for them', async () => {
    const wrapper = await mountView()
    expect(rowNames(wrapper)).toEqual(['Freight Planner', 'Logiflow'])

    await wrapper.get('[data-testid="systems-status-filter"]').setValue('archived')

    expect(rowNames(wrapper)).toEqual(['Legacy Gateway'])
    const archived = wrapper.get('[data-testid="system-row"][data-system-id="s-archived"]')
    expect(archived.get('[data-testid="system-row-status"]').text()).toBe('Archived')
    expect(archived.get('[data-testid="system-row-valid-until"]').text()).toBe('20 Jul 2026')

    await wrapper.get('[data-testid="systems-status-filter"]').setValue('all')
    expect(rowNames(wrapper)).toEqual(['Freight Planner', 'Legacy Gateway', 'Logiflow'])
  })

  it('narrows the list to one participant', async () => {
    const wrapper = await mountView()

    await wrapper.get('[data-testid="systems-participant-filter"]').setValue(ANTWERP)

    expect(rowNames(wrapper)).toEqual(['Freight Planner'])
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

  it('reads names and status from the systems listing alone, without a participants read', async () => {
    const participantsRead = vi.spyOn(onboardingDataSource, 'listAllParticipants')
    await mountView()

    expect(participantsRead).not.toHaveBeenCalled()
  })

  it("opens a system's activity from its audit trail", async () => {
    const trail: SystemAuditEntry[] = [
      {
        id: 'r2',
        createdAt: '2026-05-04T08:00:00Z',
        entityType: 'System',
        entityKey: 's-live',
        action: 'Suspended',
        performedByName: 'Jane Admin',
        payload: { reason: 'Secret may have leaked' } as unknown as SystemAuditEntry['payload'],
      },
      { id: 'r1', createdAt: '2026-03-02T10:00:00Z', entityType: 'System', entityKey: 's-live', action: 'Added' },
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
      {
        id: 'r1',
        createdAt: '2026-05-04T08:00:00Z',
        entityType: 'System',
        entityKey: 's-live',
        action: 'Suspended',
        performedBy: 'd1e2f3a4',
        performedByResolution: resolution,
      },
    ])
    const wrapper = await mountView()

    await wrapper.get('[data-system-id="s-live"] [data-testid="system-row-activity"]').trigger('click')
    await flushPromises()

    expect(wrapper.get('[data-testid="system-activity-actor"]').text()).toBe(expected)
  })

  it('names an edit in the activity by the field it changed', async () => {
    vi.spyOn(onboardingDataSource, 'getSystemAuditTrail').mockResolvedValue([
      {
        id: 'm1',
        createdAt: '2026-05-05T08:00:00Z',
        entityType: 'System',
        entityKey: 's-live',
        action: 'Modified',
        payload: systemAuditPayload({ note: { from: null, to: 'PO-42' } }),
      },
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
            { id: 'b1', createdAt: '2026-04-01T08:00:00Z', entityType: 'System', entityKey: systemId, action: 'Suspended' },
          ]),
    )
    const wrapper = await mountView()

    await wrapper.get('[data-system-id="s-live"] [data-testid="system-row-activity"]').trigger('click')
    await wrapper.get('[data-system-id="s-suspended"] [data-testid="system-row-activity"]').trigger('click')
    await flushPromises()
    resolveFirst([{ id: 'a1', createdAt: '2026-03-02T10:00:00Z', entityType: 'System', entityKey: 's-live', action: 'Added' }])
    await flushPromises()

    const dialog = wrapper.get('[data-testid="system-activity-dialog"]')
    expect(dialog.text()).toContain('Freight Planner')
    expect(dialog.findAll('[data-testid="system-activity-action"]').map((action) => action.text())).toEqual([
      'System suspended',
    ])
  })

  it('says so when no system matches the filters', async () => {
    vi.spyOn(onboardingDataSource, 'listAllSystems').mockResolvedValue([])
    const wrapper = await mountView()

    expect(wrapper.find('[data-testid="system-row"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="empty-state"]').text()).toContain('No systems to show')
  })

  it('offers a retry when the list fails to load', async () => {
    const listing = vi.spyOn(onboardingDataSource, 'listAllSystems').mockRejectedValueOnce(new Error('boom'))
    const wrapper = await mountView()

    const unavailable = wrapper.getComponent(ServiceUnavailable)
    unavailable.vm.$emit('retry')
    await flushPromises()

    expect(listing).toHaveBeenCalledTimes(2)
    expect(rowNames(wrapper)).toEqual(['Freight Planner', 'Logiflow'])
  })
})
