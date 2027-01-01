import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DOMWrapper, flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import PrimeVue from 'primevue/config'

import ParticipantDetailView from '@basic-data-infrastructure/admin-portal/views/admin/ParticipantDetailView.vue'
import ServiceUnavailable from '@/components/ServiceUnavailable.vue'
import { routes } from '@/router'
import { i18n } from '@/i18n'
import { onboardingDataSource } from '@/data'
import { formatDate } from '@/lib/format'
import { resetMockOnboardingData } from '@/data/mock'
import {
  PARTICIPANT_ID,
  PARTICIPANT_PROFILE_FIXTURE,
  SECOND_PARTICIPANT_ID,
} from '@/data/mock/participantFixtures'
import * as wire from '@/data/mock/wire'

/**
 * COMP-939: the admin-facing Participant detail base view. SECOND_PARTICIPANT_ID
 * is deliberately used throughout — it is NOT among the mock's default caller's
 * own participants, so a passing "loaded" case here is proof the screen reaches
 * through {@link onboardingDataSource.getParticipantProfileForAdmin}, the
 * admin-scoped read, rather than accidentally through the caller's-own-profile
 * {@link onboardingDataSource.getParticipantProfile}, which would 404 on it.
 */

let pinia: Pinia
let router: Router
// Each mounted view owns a real PrimeVue Dialog, which binds its own Escape
// listener straight onto `document` for as long as the component instance is
// alive — clearing `document.body` alone leaves that listener (and the dead
// instance behind it) registered, where it can shadow the very listener the
// next test's own dialog needs. Tracking and unmounting the wrapper is what
// actually tears that down between tests.
let mountedDetail: Awaited<ReturnType<typeof mount>> | null = null

async function mountDetail(participantId: string, query = '') {
  await router.push(`/admin/participants/${participantId}${query}`)
  await router.isReady()
  const wrapper = mount(ParticipantDetailView, {
    props: { participantId },
    global: { plugins: [pinia, router, i18n, PrimeVue], stubs: { transition: false } },
    attachTo: document.body,
  })
  mountedDetail = wrapper
  await flushPromises()
  return wrapper
}

// The Suspend/Reactivate modals are PrimeVue Dialogs: their open transition and
// Escape-listener binding settle over a real double requestAnimationFrame, not a
// single microtask flush (see StatusGuidePanel.spec.ts).
async function settle() {
  await flushPromises()
  await new Promise((resolve) => setTimeout(resolve, 50))
  await flushPromises()
}

/** Opens the header's More actions (⋮) menu, which holds Suspend and Reactivate. */
async function openHeaderMenu(wrapper: Awaited<ReturnType<typeof mount>>) {
  await wrapper.find('[data-testid="participant-header-menu-toggle"]').trigger('click')
}

/** Opens the header menu and picks one of its entries. */
async function chooseMenuAction(wrapper: Awaited<ReturnType<typeof mount>>, testId: string) {
  await openHeaderMenu(wrapper)
  await wrapper.find(`[data-testid="${testId}"]`).trigger('click')
}

// COMP-1182 rework: a fixed 50ms sleep assumes the Dialog's Escape-listener
// binding (which settles over its own double rAF) always wins the race against
// the wall clock. Under full-suite parallel load it sometimes does not, so
// dispatching Escape once and trusting a single settle() is flaky. Retry the
// dispatch until the modal is actually gone, bounded by a deadline, instead of
// gambling on one sleep being long enough.
async function pressEscapeUntilClosed(
  wrapper: Awaited<ReturnType<typeof mount>>,
  testId: string,
  deadlineMs = 2000,
) {
  const deadline = Date.now() + deadlineMs
  while (wrapper.find(`[data-testid="${testId}"]`).exists()) {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }))
    await settle()
    if (!wrapper.find(`[data-testid="${testId}"]`).exists()) {
      return
    }
    if (Date.now() > deadline) {
      return
    }
  }
}

describe('ParticipantDetailView', () => {
  beforeEach(() => {
    resetMockOnboardingData()
    pinia = createPinia()
    setActivePinia(pinia)
    router = createRouter({ history: createMemoryHistory(), routes })
    i18n.global.locale.value = 'en-GB'
  })

  afterEach(() => {
    vi.restoreAllMocks()
    document.body.innerHTML = ''
  })

  it("renders the participant's legal name, identifiers and status", async () => {
    const wrapper = await mountDetail(SECOND_PARTICIPANT_ID)

    expect(wrapper.find('[data-testid="participant-detail-legal-name"]').text()).toBe(
      'Antwerp Freight Analytics BV',
    )
    expect(wrapper.find('[data-testid="participant-detail-status-chip"]').text()).toBe('Suspended')
    await wrapper.find('[data-testid="participant-detail-tab-identifiers"]').trigger('click')
    expect(wrapper.findAll('[data-testid="participant-identifier-row"]').length).toBeGreaterThan(0)
  })

  it('exposes an actions area beside the status chip, for COMP-937/COMP-938 to extend', async () => {
    const wrapper = await mountDetail(SECOND_PARTICIPANT_ID)

    expect(wrapper.find('[data-testid="participant-actions"]').exists()).toBe(true)
  })

  it('renders the shared ServiceUnavailable when the load fails, and Retry loads again', async () => {
    const spy = vi
      .spyOn(onboardingDataSource, 'getParticipantProfileForAdmin')
      .mockRejectedValueOnce(new Error('boom'))

    const wrapper = await mountDetail(SECOND_PARTICIPANT_ID)

    expect(wrapper.findComponent(ServiceUnavailable).exists()).toBe(true)
    expect(wrapper.find('[data-testid="participant-detail"]').exists()).toBe(false)

    await wrapper.find('[data-testid="service-unavailable-retry"]').trigger('click')
    await flushPromises()

    expect(spy).toHaveBeenCalledTimes(2)
    expect(wrapper.findComponent(ServiceUnavailable).exists()).toBe(false)
    expect(wrapper.find('[data-testid="participant-detail-legal-name"]').text()).toBe(
      'Antwerp Freight Analytics BV',
    )
  })

  it('shows a not-found state, without Retry or Service unavailable, when the id resolves to no participant', async () => {
    vi.spyOn(onboardingDataSource, 'getParticipantProfileForAdmin').mockResolvedValueOnce(undefined)

    const wrapper = await mountDetail(SECOND_PARTICIPANT_ID)

    const notFound = wrapper.get('[data-testid="participant-detail-not-found"]')
    expect(notFound.get('h1').text()).toBe('This participant is not available')
    expect(wrapper.findComponent(ServiceUnavailable).exists()).toBe(false)
    expect(wrapper.find('[data-testid="service-unavailable-retry"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="participant-detail"]').exists()).toBe(false)
  })

  it.each([
    ['nl-NL', 'Deze deelnemer is niet beschikbaar'],
    ['de-DE', 'Dieser Teilnehmer ist nicht verfügbar'],
  ])('words the not-found state in %s', async (locale, title) => {
    i18n.global.locale.value = locale as 'nl-NL' | 'de-DE'
    vi.spyOn(onboardingDataSource, 'getParticipantProfileForAdmin').mockResolvedValueOnce(undefined)

    try {
      const wrapper = await mountDetail(SECOND_PARTICIPANT_ID)

      expect(wrapper.get('[data-testid="participant-detail-not-found"] h1').text()).toBe(title)
    } finally {
      i18n.global.locale.value = 'en-GB'
    }
  })

  it('renders the header block as a card, per the 2026-08-31 admin-portal drop', async () => {
    const wrapper = await mountDetail(PARTICIPANT_ID)

    const card = wrapper.find('[data-testid="participant-detail-header-card"]')
    expect(card.exists()).toBe(true)
    expect(card.classes()).toEqual(
      expect.arrayContaining(['bg-white', 'border', 'border-line', 'rounded-card', 'px-[22px]', 'py-[18px]']),
    )
  })

  it('renders the detail-header status chip at the large size, distinct from the list-row chip', async () => {
    const wrapper = await mountDetail(PARTICIPANT_ID)

    const headerChip = wrapper.find('[data-testid="participant-detail-status-chip"]')
    expect(headerChip.classes()).toEqual(expect.arrayContaining(['h-[34px]', 'px-[14px]', 'text-[11px]']))
    expect(headerChip.classes()).not.toContain('py-[3px]')
  })

  it('shows a breadcrumb: a Participants link to the list, then the participant name', async () => {
    const wrapper = await mountDetail(SECOND_PARTICIPANT_ID)

    const nav = wrapper.get('nav[aria-label="Breadcrumb"]')
    const link = nav.get('[data-testid="participant-detail-back"]')
    expect(link.text()).toBe('Participants')
    expect(link.attributes('href')).toBe('/admin/participants')
    expect(nav.text()).toBe('Participants / Antwerp Freight Analytics BV')

    await link.trigger('click')
    await flushPromises()

    expect(router.currentRoute.value.name).toBe('admin-participants')
  })

  it('sublines the name with the Registered since date the profile carries, without reading the list', async () => {
    const listAll = vi.spyOn(onboardingDataSource, 'listAllParticipants')
    const wrapper = await mountDetail(PARTICIPANT_ID)

    expect(PARTICIPANT_PROFILE_FIXTURE.createdAt).toBeTruthy()
    expect(wrapper.get('[data-testid="participant-detail-registered-since"]').text()).toBe(
      `Registered since ${formatDate(PARTICIPANT_PROFILE_FIXTURE.createdAt!, 'en-GB')}`,
    )
    expect(listAll).not.toHaveBeenCalled()
  })

  it('uses the shared status chip, reading ACTIVE, in the same parent as the kebab', async () => {
    const wrapper = await mountDetail(PARTICIPANT_ID)

    const chip = wrapper.get('[data-testid="participant-detail-status-chip"]')
    expect(chip.text()).toBe('Active')
    expect(chip.classes()).toContain('uppercase')
    // The kebab is wrapped by its MoreActionsMenu, so "same parent" is the actions area.
    const actions = wrapper.get('[data-testid="participant-actions"]').element
    const toggle = wrapper.get('[data-testid="participant-header-menu-toggle"]')
    expect(chip.element.parentElement).toBe(actions)
    expect(toggle.element.closest('[data-testid="participant-actions"]')).toBe(actions)
  })

  it('draws each Details group as a bordered inner card with a bold title and undivided rows', async () => {
    const wrapper = await mountDetail(PARTICIPANT_ID)

    const groups = wrapper.findAll('[data-testid="participant-basics-section"]')
    expect(groups.map((group) => group.attributes('data-section-key'))).toEqual(['general', 'address', 'other'])
    for (const group of groups) {
      expect(group.classes()).toEqual(expect.arrayContaining(['rounded-card', 'border']))
      const title = group.get('h3')
      expect(title.classes()).toContain('font-semibold')
      expect(title.classes()).not.toContain('font-mono')
      for (const row of group.findAll('[data-testid="participant-basics-row"]')) {
        expect(row.classes().some((token) => token.startsWith('border-b'))).toBe(false)
      }
    }
  })
})

/**
 * COMP-976 (2026-08-31 design drop): the previously always-visible identifiers
 * block is restructured into a tab strip — Company details/Documents/Contact/
 * Systems — each tab a thin read view over already-available participant
 * data. PARTICIPANT_ID (not SECOND_PARTICIPANT_ID) is used for the
 * content-bearing assertions below because it is the fixture with non-empty
 * documents/contacts/linkedSystems.
 */
describe('Tab strip (COMP-976)', () => {
  beforeEach(() => {
    resetMockOnboardingData()
    pinia = createPinia()
    setActivePinia(pinia)
    router = createRouter({ history: createMemoryHistory(), routes })
    i18n.global.locale.value = 'en-GB'
  })

  afterEach(() => {
    // Unmounting first, while URL.revokeObjectURL is still whatever a test stubbed it to,
    // is what lets DocumentPreviewModal's own teardown call it safely — restoring the real
    // globals before disposing the component (the previous order here) leaves that call
    // hitting jsdom's real, missing revokeObjectURL instead, and leaves the instance's own
    // pending effects to fire that same failing call later, during an unrelated test.
    mountedDetail?.unmount()
    mountedDetail = null
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })

  it('renders the Details/Documents/Identifiers/Contact/Users/Systems/Activities tab strip', async () => {
    const wrapper = await mountDetail(PARTICIPANT_ID)

    const labels = wrapper.findAll('[role="tab"]').map((tab) => tab.text())
    expect(labels).toEqual(['Details', 'Documents', 'Identifiers', 'Contact', 'Users', 'Systems', 'Activities'])
    expect(wrapper.find('[data-testid="participant-detail-tab-identifiers"]').text()).toBe('Identifiers')
    expect(wrapper.find('[data-testid="participant-detail-tab-activities"]').text()).toBe('Activities')
  })

  it('Details is the default tab, and the identifiers live behind their own tab, not always visible', async () => {
    const wrapper = await mountDetail(PARTICIPANT_ID)

    expect(wrapper.find('[data-testid="participant-detail-panel-details"]').exists()).toBe(true)
    expect(wrapper.findAll('[data-testid="participant-identifier-row"]').length).toBe(0)
    expect(wrapper.find('[data-testid="participant-detail-panel-documents"]').exists()).toBe(false)

    await wrapper.find('[data-testid="participant-detail-tab-identifiers"]').trigger('click')

    expect(wrapper.find('[data-testid="participant-detail-panel-identifiers"]').exists()).toBe(true)
    expect(wrapper.findAll('[data-testid="participant-identifier-row"]').length).toBeGreaterThan(0)
  })

  it('Details groups the profile into General, Address and Other with their values', async () => {
    const wrapper = await mountDetail(PARTICIPANT_ID)

    const panel = wrapper.get('[data-testid="participant-detail-panel-details"]')
    const titles = panel.findAll('[data-testid="participant-basics-section"] h3').map((title) => title.text())
    expect(titles).toEqual(['General', 'Address', 'Other'])
    const general = panel.get('[data-testid="participant-basics-section"][data-section-key="general"]')
    expect(general.text()).toContain('North Sea Logistics B.V.')
    expect(general.text()).toContain('KvK number')
    const address = panel.get('[data-testid="participant-basics-section"][data-section-key="address"]')
    expect(address.text()).toContain('Rotterdam')
    expect(address.text()).toContain('Postcode')
    const other = panel.get('[data-testid="participant-basics-section"][data-section-key="other"]')
    expect(other.text()).toContain('Website')
    expect(other.text()).toContain('https://northsea.nl')
  })

  it('Activities tab lists the participant events the data source returns', async () => {
    vi.spyOn(onboardingDataSource, 'listParticipantActivity').mockResolvedValue([
      wire.participantActivity({ kind: 'suspended', actor: 'sub-1', actorName: 'Annelies Admin', occurredAt: '2026-09-01T10:00:00Z', reason: 'Unpaid fees' }),
      wire.participantActivity({ kind: 'reactivated', actor: 'sub-1', actorName: 'Annelies Admin', occurredAt: '2026-09-05T10:00:00Z', reason: 'Fees paid' }),
    ])
    const wrapper = await mountDetail(PARTICIPANT_ID)

    await wrapper.find('[data-testid="participant-detail-tab-activities"]').trigger('click')

    const panel = wrapper.get('[data-testid="participant-detail-panel-activities"]')
    const events = panel.findAll('[data-testid="participant-activity-event"]')
    expect(events).toHaveLength(2)
    expect(events[0]!.text()).toContain('Participant suspended')
    expect(events[0]!.text()).toContain('Unpaid fees')
    expect(events[0]!.text()).toContain('Annelies Admin')
    expect(events[1]!.text()).toContain('Participant reactivated')
  })

  it('Activities tab shows a reactivation motivation beside its reason, and none for a suspend', async () => {
    vi.spyOn(onboardingDataSource, 'listParticipantActivity').mockResolvedValue([
      wire.participantActivity({
        kind: 'reactivated',
        actor: 'sub-1',
        actorName: 'Annelies Admin',
        occurredAt: '2026-09-05T10:00:00Z',
        reason: 'Fees paid',
        motivation: 'Payment plan honoured for three months',
      }),
      wire.participantActivity({ kind: 'suspended', actor: 'sub-1', actorName: 'Annelies Admin', occurredAt: '2026-09-01T10:00:00Z', reason: 'Unpaid fees' }),
    ])
    const wrapper = await mountDetail(PARTICIPANT_ID)

    await wrapper.find('[data-testid="participant-detail-tab-activities"]').trigger('click')

    const events = wrapper.findAll('[data-testid="participant-activity-event"]')
    expect(events[0]!.text()).toContain('Fees paid')
    expect(events[0]!.get('[data-testid="participant-activity-motivation"]').text()).toContain(
      'Payment plan honoured for three months',
    )
    expect(events[1]!.find('[data-testid="participant-activity-motivation"]').exists()).toBe(false)
  })

  it('Activities tab says so when nothing was recorded', async () => {
    const wrapper = await mountDetail(PARTICIPANT_ID)

    await wrapper.find('[data-testid="participant-detail-tab-activities"]').trigger('click')

    expect(wrapper.get('[data-testid="participant-detail-panel-activities"]').text()).toContain(
      'No activity recorded yet.',
    )
  })

  it('renders the active tab at font-weight 700 on ink, and inactive tabs at 500 on ink-muted', async () => {
    const wrapper = await mountDetail(PARTICIPANT_ID)

    const activeTab = wrapper.get('[data-testid="participant-detail-tab-details"]')
    expect(activeTab.classes()).toEqual(expect.arrayContaining(['font-bold', 'text-ink']))

    const inactiveTab = wrapper.get('[data-testid="participant-detail-tab-documents"]')
    expect(inactiveTab.classes()).toEqual(expect.arrayContaining(['font-medium', 'text-ink-muted']))
  })

  it('clicking a tab swaps the visible content without refetching', async () => {
    const spy = vi.spyOn(onboardingDataSource, 'getParticipantProfileForAdmin')
    const wrapper = await mountDetail(PARTICIPANT_ID)
    const callsAfterLoad = spy.mock.calls.length

    await wrapper.find('[data-testid="participant-detail-tab-documents"]').trigger('click')

    expect(wrapper.find('[data-testid="participant-detail-panel-documents"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="participant-detail-panel-details"]').exists()).toBe(false)
    expect(spy.mock.calls.length).toBe(callsAfterLoad)
  })

  it('Documents tab lists the identifiers Document evidence plus the signed T&C', async () => {
    const wrapper = await mountDetail(PARTICIPANT_ID)

    await wrapper.find('[data-testid="participant-detail-tab-documents"]').trigger('click')

    // 1 identifier Document evidence entry + 1 T&C signature evidence entry. Not the fixture's
    // KvkCheck/RegisterExtract/OnboardingApproval/LeiCheck/SanctionScreening entries, none of
    // which carry a stored document.
    expect(wrapper.findAll('[data-testid="document-row"]').length).toBe(2)
  })

  it('a document row shows the document type, not the identifier value', async () => {
    const wrapper = await mountDetail(PARTICIPANT_ID)
    await wrapper.find('[data-testid="participant-detail-tab-documents"]').trigger('click')

    const rows = wrapper.findAll('[data-testid="document-row"]')
    expect(rows[0]!.text()).toContain('Type: Uploaded document')
    for (const row of rows) {
      expect(row.text()).not.toContain('54888085')
    }
  })

  it('a document row with a stored document offers View and Download; one without offers neither', async () => {
    vi.spyOn(onboardingDataSource, 'getParticipantProfileForAdmin').mockResolvedValue({
      ...PARTICIPANT_PROFILE_FIXTURE,
      identifiers: [
        {
          ...PARTICIPANT_PROFILE_FIXTURE.identifiers![1],
          evidence: [
            PARTICIPANT_PROFILE_FIXTURE.identifiers![1].evidence![1], // the Document evidence, with a documentId
            wire.evidence({ createdAt: '2026-07-01T09:00:00Z', id: 'no-doc', type: 'Mandate', validationStatus: 'Pending', source: 'ByParticipant' }),
          ],
        },
      ],
      termsAndConditions: null,
    })

    const wrapper = await mountDetail(PARTICIPANT_ID)
    await wrapper.find('[data-testid="participant-detail-tab-documents"]').trigger('click')

    const rows = wrapper.findAll('[data-testid="document-row"]')
    expect(rows).toHaveLength(2)
    expect(rows[0].find('[data-testid="document-view-button"]').exists()).toBe(true)
    expect(rows[0].find('[data-testid="document-download-button"]').exists()).toBe(true)
    expect(rows[1].find('[data-testid="document-view-button"]').exists()).toBe(false)
    expect(rows[1].find('[data-testid="document-download-button"]').exists()).toBe(false)
  })

  it('View opens the document preview modal for the clicked row', async () => {
    vi.stubGlobal('URL', { ...URL, createObjectURL: vi.fn(() => 'blob:mock-doc'), revokeObjectURL: vi.fn() })
    const wrapper = await mountDetail(PARTICIPANT_ID)
    await wrapper.find('[data-testid="participant-detail-tab-documents"]').trigger('click')

    await wrapper.find('[data-testid="document-view-button"]').trigger('click')
    await flushPromises()

    expect(document.querySelector('[data-testid="document-preview-modal"]')).not.toBeNull()
  })

  it('Download calls onboardingDataSource.downloadDocument for the clicked row, without opening the preview modal', async () => {
    vi.stubGlobal('URL', { ...URL, createObjectURL: vi.fn(() => 'blob:mock-doc'), revokeObjectURL: vi.fn() })
    const downloadSpy = vi
      .spyOn(onboardingDataSource, 'downloadDocument')
      .mockResolvedValue(new Blob(['pdf-bytes'], { type: 'application/pdf' }))
    const wrapper = await mountDetail(PARTICIPANT_ID)
    await wrapper.find('[data-testid="participant-detail-tab-documents"]').trigger('click')

    await wrapper.find('[data-testid="document-download-button"]').trigger('click')
    await flushPromises()
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(downloadSpy).toHaveBeenCalledWith('00000000-0000-4000-8000-000000000101')
    expect(document.querySelector('[data-testid="document-preview-modal"]')).toBeNull()
  })

  it('opens contact details for a person without an account', async () => {
    const wrapper = await mountDetail(PARTICIPANT_ID)
    const people = wrapper.get('[data-testid="participant-people"]')
    const rows = people.findAll('[data-testid="user-row"]')
    expect(rows.map((row) => row.get('[data-testid="user-row-name"]').text())).toContain('Arda Yilmaz')
    // North Sea's technical contact has only an email on file, its billing contact only a phone: together they cover both.
    for (const [name, role, detail] of [
      ['Joost de Wit', 'Technical contact', 'joost.de.wit@north.nl'],
      ['Peter Jansen', 'Billing contact', '010 555 1234'],
    ] as const) {
      const contact = rows.find((row) => row.get('[data-testid="user-row-name"]').text() === name)!

      expect(contact.get('[data-testid="user-row-status"]').text()).toBe('—')
      expect(contact.find('[data-testid="user-menu-trigger"]').exists()).toBe(false)
      await contact.get('[data-testid="user-row-name"]').trigger('click')

      await settle()
      const modal = new DOMWrapper(document.body).get('[data-testid="user-details"]')
      expect(modal.get('h2').text()).toBe(name)
      expect(modal.get('dl').text()).toContain(role)
      expect(modal.get('dl').text()).toContain(detail)
      await modal.get('[data-testid="user-details-close"]').trigger('click')
      await settle()
      expect(document.querySelector('[data-testid="user-details"]')).toBeNull()
    }
  })

  it('Systems tab shows a status chip per system, and labels an archived system Archived', async () => {
    const base = PARTICIPANT_PROFILE_FIXTURE.linkedSystems!.m2mClients!
    vi.spyOn(onboardingDataSource, 'getParticipantProfileForAdmin').mockResolvedValue({
      ...PARTICIPANT_PROFILE_FIXTURE,
      linkedSystems: { endpoints: [], m2mClients: [base[0]!, { ...base[1]!, archived: true, status: 'ARCHIVED' }] },
    })
    const wrapper = await mountDetail(PARTICIPANT_ID)

    await wrapper.find('[data-testid="participant-detail-tab-systems"]').trigger('click')

    const rows = wrapper.findAll('[data-testid="participant-detail-system-row"]')
    expect(rows).toHaveLength(2)
    expect(rows[0]!.get('[data-testid="participant-detail-system-status"]').text()).toBe('Active')
    expect(rows[1]!.get('[data-testid="participant-detail-system-status"]').text()).toBe('Archived')
  })

  it("Systems tab renders linkedSystems read-only: its only buttons open a system's activity", async () => {
    const wrapper = await mountDetail(PARTICIPANT_ID)

    await wrapper.find('[data-testid="participant-detail-tab-systems"]').trigger('click')

    const panel = wrapper.find('[data-testid="participant-detail-panel-systems"]')
    expect(panel.text()).toContain('Logiflow')
    expect(panel.text()).toContain('Logiflow Backup')
    expect(panel.text()).toContain('system-00000000-0000-4000-8000-000000000c01')
    expect(panel.text()).toContain('system-00000000-0000-4000-8000-000000000c02')
    expect(panel.text()).toContain('Logiflow Sandbox')
    const buttons = panel.findAll('button')
    expect(buttons.map((button) => button.attributes('data-testid'))).toEqual([
      'participant-detail-system-activity',
      'participant-detail-system-activity',
      'participant-detail-system-activity',
    ])
    expect(panel.findAll('a').length).toBe(0)
  })

  it("Systems tab opens a system's activity from its audit trail", async () => {
    const read = vi.spyOn(onboardingDataSource, 'getSystemAuditTrail').mockResolvedValue([
      wire.systemAuditEntry({ performedByAdmin: false,
        id: 'r1',
        createdAt: '2026-03-02T10:00:00Z',
        entityType: 'System',
        entityKey: '00000000-0000-4000-8000-000000000c01',
        action: 'Added',
      }),
    ])
    const wrapper = await mountDetail(PARTICIPANT_ID)
    await wrapper.find('[data-testid="participant-detail-tab-systems"]').trigger('click')

    await wrapper.findAll('[data-testid="participant-detail-system-activity"]')[0]!.trigger('click')
    await flushPromises()

    expect(read).toHaveBeenCalledWith('00000000-0000-4000-8000-000000000c01')
    const dialog = wrapper.get('[data-testid="system-activity-dialog"]')
    expect(dialog.text()).toContain('Logiflow')
    expect(dialog.get('[data-testid="system-activity-action"]').text()).toBe('System registered')
  })

  it('Systems tab shows an admin-appropriate empty message when the participant has no systems', async () => {
    vi.spyOn(onboardingDataSource, 'getParticipantProfileForAdmin').mockResolvedValue({
      ...PARTICIPANT_PROFILE_FIXTURE,
      linkedSystems: { endpoints: [], m2mClients: [] },
    })
    const wrapper = await mountDetail(PARTICIPANT_ID)

    await wrapper.find('[data-testid="participant-detail-tab-systems"]').trigger('click')

    const panel = wrapper.find('[data-testid="participant-detail-panel-systems"]')
    expect(panel.text()).toContain('This participant has no connected systems yet.')
    expect(panel.text()).not.toContain('Add your first system')
  })
})

/**
 * Suspend/Reactivate on the admin participant-detail header, behind its
 * More actions (⋮) menu. PARTICIPANT_ID is used here (rather than
 * SECOND_PARTICIPANT_ID) because it is the fixture whose default status is
 * Active — getParticipantProfileForAdmin resolves either id, unlike the
 * caller-scoped getParticipantProfile the self-service page uses.
 */
describe('Suspend / Reactivate', () => {
  beforeEach(() => {
    resetMockOnboardingData()
    pinia = createPinia()
    setActivePinia(pinia)
    router = createRouter({ history: createMemoryHistory(), routes })
    i18n.global.locale.value = 'en-GB'
  })

  afterEach(() => {
    vi.restoreAllMocks()
    mountedDetail?.unmount()
    mountedDetail = null
    document.body.innerHTML = ''
  })

  it('offers neither action in the header until the More actions trigger is clicked', async () => {
    const wrapper = await mountDetail(PARTICIPANT_ID)

    expect(wrapper.find('[data-testid="suspend-participant-button"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="reactivate-participant-button"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="participant-header-menu-toggle"]').attributes('aria-label')).toBe(
      'More actions',
    )
  })

  it('an Active participant\'s menu offers only "Suspend participant"', async () => {
    const wrapper = await mountDetail(PARTICIPANT_ID)

    await openHeaderMenu(wrapper)

    expect(wrapper.find('[data-testid="suspend-participant-button"]').text()).toBe('Suspend participant')
    expect(wrapper.find('[data-testid="reactivate-participant-button"]').exists()).toBe(false)
  })

  it('a Suspended participant\'s menu offers only "Reactivate participant"', async () => {
    vi.spyOn(onboardingDataSource, 'getParticipantProfileForAdmin').mockResolvedValue({
      ...PARTICIPANT_PROFILE_FIXTURE,
      status: 'Suspended',
    })

    const wrapper = await mountDetail(PARTICIPANT_ID)

    await openHeaderMenu(wrapper)

    expect(wrapper.find('[data-testid="reactivate-participant-button"]').text()).toBe('Reactivate participant')
    expect(wrapper.find('[data-testid="suspend-participant-button"]').exists()).toBe(false)
  })

  describe('dismissing the More actions menu', () => {
    const menu = (wrapper: Awaited<ReturnType<typeof mount>>) =>
      wrapper.find('[data-testid="participant-header-menu-panel"]')

    it('closes on an outside click', async () => {
      const wrapper = await mountDetail(PARTICIPANT_ID)
      await openHeaderMenu(wrapper)
      expect(menu(wrapper).exists()).toBe(true)

      document.body.click()
      await flushPromises()

      expect(menu(wrapper).exists()).toBe(false)
    })

    it('closes on Escape', async () => {
      const wrapper = await mountDetail(PARTICIPANT_ID)
      await openHeaderMenu(wrapper)

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      await flushPromises()

      expect(menu(wrapper).exists()).toBe(false)
    })

    it('stays open on a click inside the menu panel', async () => {
      const wrapper = await mountDetail(PARTICIPANT_ID)
      await openHeaderMenu(wrapper)

      await menu(wrapper).trigger('click')

      expect(menu(wrapper).exists()).toBe(true)
    })

    it('closes once an entry is chosen', async () => {
      const wrapper = await mountDetail(PARTICIPANT_ID)

      await chooseMenuAction(wrapper, 'suspend-participant-button')

      expect(menu(wrapper).exists()).toBe(false)
    })
  })

  it('opens a Suspend confirmation naming the cascade-to-systems and email-notification consequences', async () => {
    const wrapper = await mountDetail(PARTICIPANT_ID)

    await chooseMenuAction(wrapper, 'suspend-participant-button')

    const modal = wrapper.find('[data-testid="suspend-participant-modal"]')
    expect(modal.exists()).toBe(true)
    expect(modal.text()).toContain('its connected systems are suspended')
    expect(modal.text()).toContain('notified by email')
  })

  it('closes the Suspend modal on Escape', async () => {
    const wrapper = await mountDetail(PARTICIPANT_ID)
    await chooseMenuAction(wrapper, 'suspend-participant-button')
    await settle()
    expect(wrapper.find('[data-testid="suspend-participant-modal"]').exists()).toBe(true)

    await pressEscapeUntilClosed(wrapper, 'suspend-participant-modal')

    expect(wrapper.find('[data-testid="suspend-participant-modal"]').exists()).toBe(false)
  })

  it('closes the Reactivate modal on Escape', async () => {
    vi.spyOn(onboardingDataSource, 'getParticipantProfileForAdmin').mockResolvedValue({
      ...PARTICIPANT_PROFILE_FIXTURE,
      status: 'Suspended',
    })
    const wrapper = await mountDetail(PARTICIPANT_ID)
    await chooseMenuAction(wrapper, 'reactivate-participant-button')
    await settle()
    expect(wrapper.find('[data-testid="reactivate-participant-modal"]').exists()).toBe(true)

    await pressEscapeUntilClosed(wrapper, 'reactivate-participant-modal')

    expect(wrapper.find('[data-testid="reactivate-participant-modal"]').exists()).toBe(false)
  })

  it('uses the shared confirmation width, spacing, shadow and action buttons for Suspend and Reactivate', async () => {
    const wrapper = await mountDetail(PARTICIPANT_ID)
    await chooseMenuAction(wrapper, 'suspend-participant-button')
    await settle()

    const suspendModal = wrapper.get('[data-testid="suspend-participant-modal"]')
    expect(suspendModal.classes()).toEqual(
      expect.arrayContaining(['max-w-modal', 'p-8', 'shadow-modal']),
    )
    const suspendMask = wrapper.get('[data-testid="suspend-participant-modal-mask"]')
    expect(suspendMask.classes()).toEqual(
      expect.arrayContaining(['px-4']),
    )
    expect(suspendModal.get('[data-testid="suspend-participant-confirm"]').classes()).toContain('h-10.5')

    await pressEscapeUntilClosed(wrapper, 'suspend-participant-modal')
    vi.spyOn(onboardingDataSource, 'getParticipantProfileForAdmin').mockResolvedValue({
      ...PARTICIPANT_PROFILE_FIXTURE,
      status: 'Suspended',
    })
    const suspendedWrapper = await mountDetail(PARTICIPANT_ID)
    await chooseMenuAction(suspendedWrapper, 'reactivate-participant-button')
    await settle()

    const reactivateModal = suspendedWrapper.get('[data-testid="reactivate-participant-modal"]')
    expect(reactivateModal.classes()).toEqual(
      expect.arrayContaining(['max-w-modal', 'p-8', 'shadow-modal']),
    )
    const reactivateMask = suspendedWrapper.get('[data-testid="reactivate-participant-modal-mask"]')
    expect(reactivateMask.classes()).toEqual(
      expect.arrayContaining(['px-4']),
    )
    expect(reactivateModal.get('[data-testid="reactivate-participant-confirm"]').classes()).toContain('h-10.5')
  })

  it('renders all three Suspend/Reactivate textareas with the line-strong input border', async () => {
    const wrapper = await mountDetail(PARTICIPANT_ID)
    await chooseMenuAction(wrapper, 'suspend-participant-button')
    await settle()
    expect(wrapper.get('[data-testid="suspend-reason-input"]').classes()).toContain('border-line-strong')
    await pressEscapeUntilClosed(wrapper, 'suspend-participant-modal')

    vi.spyOn(onboardingDataSource, 'getParticipantProfileForAdmin').mockResolvedValue({
      ...PARTICIPANT_PROFILE_FIXTURE,
      status: 'Suspended',
    })
    const suspendedWrapper = await mountDetail(PARTICIPANT_ID)
    await chooseMenuAction(suspendedWrapper, 'reactivate-participant-button')
    await settle()
    expect(suspendedWrapper.get('[data-testid="reactivate-reason-input"]').classes()).toContain('border-line-strong')
    expect(suspendedWrapper.get('[data-testid="reactivate-motivation-input"]').classes()).toContain(
      'border-line-strong',
    )
  })

  // The Dialog migration dropped the previous `@click.self` backdrop handler;
  // dismissable-mask (index.mjs onMaskMouseDown/onMaskMouseUp) restores it —
  // PrimeVue judges by where the mousedown originated, not by a plain `click`.
  it('closes the Suspend modal on a click on the mask itself', async () => {
    const wrapper = await mountDetail(PARTICIPANT_ID)
    await chooseMenuAction(wrapper, 'suspend-participant-button')
    await settle()
    expect(wrapper.find('[data-testid="suspend-participant-modal"]').exists()).toBe(true)

    const mask = wrapper.find('[data-testid="suspend-participant-modal-mask"]').element
    mask.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    mask.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
    await settle()

    expect(wrapper.find('[data-testid="suspend-participant-modal"]').exists()).toBe(false)
  })

  it('closes the Reactivate modal on a click on the mask itself', async () => {
    vi.spyOn(onboardingDataSource, 'getParticipantProfileForAdmin').mockResolvedValue({
      ...PARTICIPANT_PROFILE_FIXTURE,
      status: 'Suspended',
    })
    const wrapper = await mountDetail(PARTICIPANT_ID)
    await chooseMenuAction(wrapper, 'reactivate-participant-button')
    await settle()
    expect(wrapper.find('[data-testid="reactivate-participant-modal"]').exists()).toBe(true)

    const mask = wrapper.find('[data-testid="reactivate-participant-modal-mask"]').element
    mask.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    mask.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
    await settle()

    expect(wrapper.find('[data-testid="reactivate-participant-modal"]').exists()).toBe(false)
  })

  // COMP-788: the Suspend/Reactivate modal titles carry the named
  // `text-modal-title` token, not the arbitrary `text-[18px]` literal swept
  // off this file.
  it('renders the Suspend and Reactivate modal titles with text-modal-title, not the arbitrary literal', async () => {
    const wrapper = await mountDetail(PARTICIPANT_ID)
    await chooseMenuAction(wrapper, 'suspend-participant-button')

    const suspendTitle = wrapper.get('[data-testid="suspend-participant-modal"] h2')
    expect(suspendTitle.classes()).toContain('text-modal-title')
    expect(suspendTitle.classes()).not.toContain('text-[18px]')

    vi.spyOn(onboardingDataSource, 'getParticipantProfileForAdmin').mockResolvedValue({
      ...PARTICIPANT_PROFILE_FIXTURE,
      status: 'Suspended',
    })
    const suspendedWrapper = await mountDetail(PARTICIPANT_ID)
    await chooseMenuAction(suspendedWrapper, 'reactivate-participant-button')

    const reactivateTitle = suspendedWrapper.get('[data-testid="reactivate-participant-modal"] h2')
    expect(reactivateTitle.classes()).toContain('text-modal-title')
    expect(reactivateTitle.classes()).not.toContain('text-[18px]')
  })

  it('a successful suspend updates the status chip and removes the Suspend action', async () => {
    const suspendSpy = vi.spyOn(onboardingDataSource, 'suspendParticipant').mockResolvedValue()
    const wrapper = await mountDetail(PARTICIPANT_ID)

    await chooseMenuAction(wrapper, 'suspend-participant-button')
    await wrapper.find('[data-testid="suspend-reason-input"]').setValue('Repeated compliance failures.')
    await wrapper.find('[data-testid="suspend-participant-confirm"]').trigger('click')
    await settle()

    expect(suspendSpy).toHaveBeenCalledWith(PARTICIPANT_ID, 'Repeated compliance failures.')
    expect(wrapper.find('[data-testid="participant-detail-status-chip"]').text()).toBe('Suspended')
    await openHeaderMenu(wrapper)
    expect(wrapper.find('[data-testid="suspend-participant-button"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="reactivate-participant-button"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="suspend-participant-modal"]').exists()).toBe(false)
  })

  it('a successful reactivate shows the participant active since today on the Details tab', async () => {
    await onboardingDataSource.suspendParticipant(PARTICIPANT_ID, 'Repeated compliance failures.')
    const wrapper = await mountDetail(PARTICIPANT_ID)

    await chooseMenuAction(wrapper, 'reactivate-participant-button')
    await wrapper.find('[data-testid="reactivate-reason-input"]').setValue('Issue resolved.')
    await wrapper.find('[data-testid="reactivate-motivation-input"]').setValue('No further concerns.')
    await wrapper.find('[data-testid="reactivate-participant-confirm"]').trigger('click')
    await settle()

    const today = formatDate(new Date().toISOString(), 'en-GB')
    expect(wrapper.text()).toContain(`Active participant since ${today}`)
    expect(wrapper.text()).not.toContain(formatDate(PARTICIPANT_PROFILE_FIXTURE.admittedAt!, 'en-GB'))
  })

  it('a reactivate whose follow-up profile read fails still closes as a success', async () => {
    await onboardingDataSource.suspendParticipant(PARTICIPANT_ID, 'Repeated compliance failures.')
    const wrapper = await mountDetail(PARTICIPANT_ID)
    vi.spyOn(onboardingDataSource, 'getParticipantProfileForAdmin').mockRejectedValue(new Error('boom'))

    await chooseMenuAction(wrapper, 'reactivate-participant-button')
    await wrapper.find('[data-testid="reactivate-reason-input"]').setValue('Issue resolved.')
    await wrapper.find('[data-testid="reactivate-motivation-input"]').setValue('No further concerns.')
    await wrapper.find('[data-testid="reactivate-participant-confirm"]').trigger('click')
    await settle()

    expect(wrapper.find('[data-testid="reactivate-participant-modal"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="participant-detail-status-chip"]').text()).toBe('Active')
  })

  it('a failed suspend shows an inline "Action failed" error and leaves the status at Active', async () => {
    vi.spyOn(onboardingDataSource, 'suspendParticipant').mockRejectedValue(new Error('boom'))
    const wrapper = await mountDetail(PARTICIPANT_ID)

    await chooseMenuAction(wrapper, 'suspend-participant-button')
    await wrapper.find('[data-testid="suspend-reason-input"]').setValue('Repeated compliance failures.')
    await wrapper.find('[data-testid="suspend-participant-confirm"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="suspend-action-failed"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="participant-detail-status-chip"]').text()).toBe('Active')
  })

  /**
   * COMP-975 (2026-08-31 design drop): a mandatory Reason field (plus a
   * required Motivation for Reactivate), with inline validation blocking
   * submit while blank, and entered text preserved through a failed API call
   * so the admin never has to retype it.
   */
  describe('mandatory Reason / Motivation (COMP-975)', () => {
    it('Suspend confirm stays disabled while the Reason is blank, and enables once one is entered', async () => {
      const wrapper = await mountDetail(PARTICIPANT_ID)

      await chooseMenuAction(wrapper, 'suspend-participant-button')
      const confirmButton = wrapper.find('[data-testid="suspend-participant-confirm"]')
      expect((confirmButton.element as HTMLButtonElement).disabled).toBe(true)

      await wrapper.find('[data-testid="suspend-reason-input"]').setValue('A reason.')
      expect((confirmButton.element as HTMLButtonElement).disabled).toBe(false)
    })

    it('a failed suspend leaves the entered Reason text intact in the still-open modal', async () => {
      vi.spyOn(onboardingDataSource, 'suspendParticipant').mockRejectedValue(new Error('boom'))
      const wrapper = await mountDetail(PARTICIPANT_ID)

      await chooseMenuAction(wrapper, 'suspend-participant-button')
      await wrapper.find('[data-testid="suspend-reason-input"]').setValue('Repeated compliance failures.')
      await wrapper.find('[data-testid="suspend-participant-confirm"]').trigger('click')
      await flushPromises()

      expect(wrapper.find('[data-testid="suspend-participant-modal"]').exists()).toBe(true)
      expect((wrapper.find('[data-testid="suspend-reason-input"]').element as HTMLTextAreaElement).value).toBe(
        'Repeated compliance failures.',
      )
    })

    it('Reactivate confirm requires both Reason and Motivation', async () => {
      vi.spyOn(onboardingDataSource, 'getParticipantProfileForAdmin').mockResolvedValue({
        ...PARTICIPANT_PROFILE_FIXTURE,
        status: 'Suspended',
      })
      const wrapper = await mountDetail(PARTICIPANT_ID)

      await chooseMenuAction(wrapper, 'reactivate-participant-button')
      const confirmButton = wrapper.find('[data-testid="reactivate-participant-confirm"]')
      expect((confirmButton.element as HTMLButtonElement).disabled).toBe(true)

      await wrapper.find('[data-testid="reactivate-reason-input"]').setValue('Issue resolved.')
      expect((confirmButton.element as HTMLButtonElement).disabled).toBe(true)

      await wrapper.find('[data-testid="reactivate-motivation-input"]').setValue('No further concerns.')
      expect((confirmButton.element as HTMLButtonElement).disabled).toBe(false)
    })

    it('a failed reactivate leaves the entered Reason and Motivation text intact in the still-open modal', async () => {
      vi.spyOn(onboardingDataSource, 'getParticipantProfileForAdmin').mockResolvedValue({
        ...PARTICIPANT_PROFILE_FIXTURE,
        status: 'Suspended',
      })
      vi.spyOn(onboardingDataSource, 'reactivateParticipant').mockRejectedValue(new Error('boom'))
      const wrapper = await mountDetail(PARTICIPANT_ID)

      await chooseMenuAction(wrapper, 'reactivate-participant-button')
      await wrapper.find('[data-testid="reactivate-reason-input"]').setValue('Issue resolved.')
      await wrapper.find('[data-testid="reactivate-motivation-input"]').setValue('No further concerns.')
      await wrapper.find('[data-testid="reactivate-participant-confirm"]').trigger('click')
      await flushPromises()

      expect(wrapper.find('[data-testid="reactivate-participant-modal"]').exists()).toBe(true)
      expect(
        (wrapper.find('[data-testid="reactivate-reason-input"]').element as HTMLTextAreaElement).value,
      ).toBe('Issue resolved.')
      expect(
        (wrapper.find('[data-testid="reactivate-motivation-input"]').element as HTMLTextAreaElement).value,
      ).toBe('No further concerns.')
    })
  })

  it('a Reactivate confirmation does not claim connected systems will be reactivated', async () => {
    vi.spyOn(onboardingDataSource, 'getParticipantProfileForAdmin').mockResolvedValue({
      ...PARTICIPANT_PROFILE_FIXTURE,
      status: 'Suspended',
    })
    const wrapper = await mountDetail(PARTICIPANT_ID)

    await chooseMenuAction(wrapper, 'reactivate-participant-button')

    const modal = wrapper.find('[data-testid="reactivate-participant-modal"]')
    expect(modal.exists()).toBe(true)
    // The checklist's negative requirement: no claim that connected systems
    // WILL be reactivated. Mentioning them to say the opposite is fine — and
    // is what this copy does — so the assertion targets the claim, not the
    // topic.
    expect(modal.text().toLowerCase()).not.toContain('systems are reactivated')
    expect(modal.text().toLowerCase()).toContain('stay suspended')
  })

  it('a successful reactivate flips the status chip to Active and swaps the action to Suspend', async () => {
    vi.spyOn(onboardingDataSource, 'getParticipantProfileForAdmin').mockResolvedValue({
      ...PARTICIPANT_PROFILE_FIXTURE,
      status: 'Suspended',
    })
    const reactivateSpy = vi.spyOn(onboardingDataSource, 'reactivateParticipant').mockResolvedValue()
    const wrapper = await mountDetail(PARTICIPANT_ID)

    await chooseMenuAction(wrapper, 'reactivate-participant-button')
    await wrapper.find('[data-testid="reactivate-reason-input"]').setValue('Issue resolved.')
    await wrapper.find('[data-testid="reactivate-motivation-input"]').setValue('No further concerns.')
    await wrapper.find('[data-testid="reactivate-participant-confirm"]').trigger('click')
    await flushPromises()

    expect(reactivateSpy).toHaveBeenCalledWith(PARTICIPANT_ID, 'Issue resolved.', 'No further concerns.')
    expect(wrapper.find('[data-testid="participant-detail-status-chip"]').text()).toBe('Active')
    await openHeaderMenu(wrapper)
    expect(wrapper.find('[data-testid="suspend-participant-button"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="reactivate-participant-button"]').exists()).toBe(false)
  })

  it('a failed reactivate shows an inline "Action failed" error and leaves the status at Suspended', async () => {
    vi.spyOn(onboardingDataSource, 'getParticipantProfileForAdmin').mockResolvedValue({
      ...PARTICIPANT_PROFILE_FIXTURE,
      status: 'Suspended',
    })
    vi.spyOn(onboardingDataSource, 'reactivateParticipant').mockRejectedValue(new Error('boom'))
    const wrapper = await mountDetail(PARTICIPANT_ID)

    await chooseMenuAction(wrapper, 'reactivate-participant-button')
    await wrapper.find('[data-testid="reactivate-reason-input"]').setValue('Issue resolved.')
    await wrapper.find('[data-testid="reactivate-motivation-input"]').setValue('No further concerns.')
    await wrapper.find('[data-testid="reactivate-participant-confirm"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="reactivate-action-failed"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="participant-detail-status-chip"]').text()).toBe('Suspended')
  })
})

describe('Suspended banner facts card (COMP-978)', () => {
  beforeEach(() => {
    resetMockOnboardingData()
    pinia = createPinia()
    setActivePinia(pinia)
    router = createRouter({ history: createMemoryHistory(), routes })
    i18n.global.locale.value = 'en-GB'
  })

  afterEach(() => {
    vi.restoreAllMocks()
    document.body.innerHTML = ''
  })

  it('shows the facts card (reason / effective date / by) for a Suspended participant', async () => {
    const wrapper = await mountDetail(SECOND_PARTICIPANT_ID)

    const card = wrapper.find('[data-testid="participant-suspended-banner"]')
    expect(card.exists()).toBe(true)
    expect(card.find('[data-testid="suspended-banner-reason"]').text()).toBe(
      'Repeated late settlement of connectivity fees.',
    )
    expect(card.find('[data-testid="suspended-banner-effective-date"]').text()).not.toBe('')
    expect(card.find('[data-testid="suspended-banner-decided-by"]').text()).toBe('Admin User')
  })

  it.each([
    ['en-GB', 'FormerUser', 'former user (00000000-0000-4000-8000-000000000002)'],
    ['en-GB', 'Unavailable', 'name currently unavailable (00000000-0000-4000-8000-000000000002)'],
    ['nl-NL', 'FormerUser', 'voormalige gebruiker (00000000-0000-4000-8000-000000000002)'],
  ] as const)('names an unresolved actor as %s %s on the facts card and the activity feed', async (locale, resolution, wording) => {
    i18n.global.locale.value = locale
    vi.spyOn(onboardingDataSource, 'listParticipantActivity').mockResolvedValue([
      wire.participantActivity({
        kind: 'suspended',
        actor: '00000000-0000-4000-8000-000000000002',
        actorResolution: resolution,
        occurredAt: '2026-07-05T12:00:00Z',
        reason: 'Late fees.',
      }),
    ])
    const wrapper = await mountDetail(SECOND_PARTICIPANT_ID)

    expect(wrapper.get('[data-testid="suspended-banner-decided-by"]').text()).toBe(wording)
    expect(wrapper.text()).not.toMatch(/(?<!\()00000000-0000-4000-8000-000000000002/)
  })

  it('shows no facts card for an Active participant', async () => {
    const wrapper = await mountDetail(PARTICIPANT_ID)

    expect(wrapper.find('[data-testid="participant-suspended-banner"]').exists()).toBe(false)
  })

  it('uses the amber status-review family, not status-rejected, for the Suspended banner', async () => {
    const wrapper = await mountDetail(SECOND_PARTICIPANT_ID)

    const card = wrapper.get('[data-testid="participant-suspended-banner"]')
    expect(card.classes()).toEqual(
      expect.arrayContaining(['border-status-review/40', 'bg-status-review-soft']),
    )
    expect(card.classes().join(' ')).not.toMatch(/status-rejected/)

    const title = card.find('p')
    expect(title.classes()).toContain('text-status-review')
    expect(title.classes()).not.toContain('text-status-rejected')
  })

  it('renders the Suspended-banner fact labels mono, uppercase, 0.08em tracking, in the banner accent colour', async () => {
    const wrapper = await mountDetail(SECOND_PARTICIPANT_ID)

    const card = wrapper.get('[data-testid="participant-suspended-banner"]')
    const labels = card.findAll('dt')
    expect(labels.length).toBe(3)
    labels.forEach((label) => {
      expect(label.classes()).toEqual(
        expect.arrayContaining(['font-mono', 'text-[10px]', 'uppercase', 'tracking-[0.08em]', 'text-status-review']),
      )
    })
  })
})


describe('Suspend / Reactivate modal copy', () => {
  beforeEach(() => {
    resetMockOnboardingData()
    pinia = createPinia()
    setActivePinia(pinia)
    router = createRouter({ history: createMemoryHistory(), routes })
    i18n.global.locale.value = 'en-GB'
  })

  afterEach(() => {
    vi.restoreAllMocks()
    document.body.innerHTML = ''
  })

  it('names the participant in the suspend modal title', async () => {
    const wrapper = await mountDetail(PARTICIPANT_ID)

    await chooseMenuAction(wrapper, 'suspend-participant-button')
    await settle()

    expect(wrapper.get('[data-testid="suspend-participant-modal"] h2').text()).toBe('Suspend North Sea Logistics B.V.?')
  })

  it('names the participant in the reactivate modal title and explains the motivation', async () => {
    const wrapper = await mountDetail(SECOND_PARTICIPANT_ID)

    await chooseMenuAction(wrapper, 'reactivate-participant-button')
    await settle()

    const modal = wrapper.get('[data-testid="reactivate-participant-modal"]')
    expect(modal.get('h2').text()).toBe('Reactivate Antwerp Freight Analytics BV?')
    expect(modal.get('[data-testid="reactivate-motivation-hint"]').text()).toBe(
      'A substantiated motivation is required. It is stored with the log entry.',
    )
  })
})

describe('People section', () => {
  beforeEach(() => {
    resetMockOnboardingData()
    pinia = createPinia()
    setActivePinia(pinia)
    router = createRouter({ history: createMemoryHistory(), routes })
    i18n.global.locale.value = 'en-GB'
  })

  afterEach(() => {
    mountedDetail?.unmount()
    mountedDetail = null
    vi.restoreAllMocks()
    document.body.innerHTML = ''
  })

  it('shows the participant’s users and roles when opened from the users page', async () => {
    const wrapper = await mountDetail(PARTICIPANT_ID, '?tab=users')
    const people = wrapper.get('[data-testid="participant-people"]')
    const rows = people.findAll('[data-testid="user-row"][data-status]')
    expect(rows.map((row) => row.get('[data-testid="user-row-roles"]').text())).toEqual([
      'Participant admin, Signatory, Primary contact',
      'IT responsible',
    ])
    expect(people.get('[data-testid="participant-users-page-link"]').attributes('href')).toBe(
      `/admin/users?participant=${PARTICIPANT_ID}`,
    )
  })

  it('leaves inactive users to the users page and shows the empty state when nobody else is present', async () => {
    const [arda] = (await onboardingDataSource.listAllUsers())!
    vi.spyOn(onboardingDataSource, 'listAllUsers').mockResolvedValue([{ ...arda!, status: 'INACTIVE' }])
    vi.spyOn(onboardingDataSource, 'getParticipantProfileForAdmin').mockResolvedValue({
      ...PARTICIPANT_PROFILE_FIXTURE,
      contacts: [],
    })
    const wrapper = await mountDetail(PARTICIPANT_ID)
    const people = wrapper.get('[data-testid="participant-people"]')

    expect(people.get('[data-testid="participant-people-empty"]').text()).toBe('No users yet.')
    expect(people.findAll('[data-testid="user-row"]')).toHaveLength(0)
    expect(people.get('[data-testid="participant-users-page-link"]').attributes('href')).toBe(
      `/admin/users?participant=${PARTICIPANT_ID}`,
    )
  })

  it('keeps contacts and company details when the users endpoint is unavailable', async () => {
    vi.spyOn(onboardingDataSource, 'listAllUsers').mockResolvedValue(undefined)
    const wrapper = await mountDetail(PARTICIPANT_ID, '?tab=users')
    const people = wrapper.get('[data-testid="participant-people"]')

    expect(people.find('[data-testid="participant-users-page-link"]').exists()).toBe(false)
    expect(people.findAll('[data-testid="user-row"]')).toHaveLength(2)
    expect(wrapper.get('[data-testid="participant-company"]').text()).toContain('North Sea Logistics B.V.')
  })
})
