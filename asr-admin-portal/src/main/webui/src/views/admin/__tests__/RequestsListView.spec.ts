import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import PrimeVue from 'primevue/config'

import RequestsListView from '@basic-data-infrastructure/admin-portal/views/admin/RequestsListView.vue'
import QueueLoadError from '@/components/QueueLoadError.vue'
import ServiceUnavailable from '@/components/ServiceUnavailable.vue'
import { routes } from '@/router'
import { i18n } from '@/i18n'
import {
  ApiError,
  ConflictError,
  UpstreamTimeoutError,
  onboardingDataSource,
  type AdminOnboardingRequest,
  type BackgroundTask,
} from '@/data'
import { resetMockOnboardingData } from '@/data/mock'
import { useImportTask } from '@/composables/useImportTask'
import { useToasts } from '@/composables/useToasts'
import { useOnboardingRequestsStore } from '@/stores/onboardingRequests'
import { TAB_KEYS } from '@/lib/requestQueue'
import * as wire from '@/data/mock/wire'

const UNREACHABLE_DETAIL = 'The backend is unreachable'
const TIMEOUT_DETAIL = 'The backend did not answer in time'
const UNREACHABLE_NL = 'De server is op dit moment niet bereikbaar. Probeer het later opnieuw.'
const TIMEOUT_EN =
  'The server did not answer in time. Your action may still have been processed; check before you try again.'

let pinia: Pinia
let router: Router
let currentWrapper: Awaited<ReturnType<typeof mount>> | null = null

async function mountList(path = '/admin/requests') {
  router.push(path)
  await router.isReady()
  // attachTo: the Status guide panel teleports to <body>, and
  // `document.activeElement` is only meaningful once the tree is really in
  // the document — needed for the focus-restore assertions below.
  const wrapper = mount(RequestsListView, {
    global: { plugins: [pinia, router, i18n, PrimeVue], stubs: { transition: false } },
    attachTo: document.body,
  })
  currentWrapper = wrapper
  await flushPromises()
  return wrapper
}

/** Acme sits in Needs action, Frostgate in Archived: an import that created both spans two tabs. */
const ACME = '11111111-1111-1111-1111-111111111111'
const FROSTGATE = '77777777-7777-7777-7777-777777777777'

function importTaskOf(state: BackgroundTask['state'], created: string[] = [ACME, FROSTGATE]): BackgroundTask {
  const outcome: BackgroundTask['outcome'] =
    state === 'SUCCEEDED'
      ? { key: 'bulkImport.succeeded', created, warnings: [] }
      : state === 'FAILED_UNKNOWN'
        ? { key: 'backgroundTask.outcomeUnknown' }
        : { key: 'backgroundTask.failed' }
  const finishedAt = state === 'RUNNING' || state === 'FAILED_UNKNOWN' ? null : '2026-08-10T10:05:00Z'
  return { id: 'import-1', kind: 'BULK_IMPORT', label: 'rows.xlsx', total: 2, startedAt: '2026-08-10T10:00:00Z', finishedAt, state, outcome }
}

async function mountFilteredBy(task: BackgroundTask, importId = task.id) {
  vi.spyOn(onboardingDataSource, 'listBackgroundTasks').mockResolvedValue([task])
  return mountList(`/admin/requests?import=${importId}`)
}

const rowsOf = (wrapper: Awaited<ReturnType<typeof mountList>>) =>
  wrapper.findAll('[data-testid="request-row"]')

// A row's [data-testid="request-row"] cell sits two DOM levels below its
// role=row container, alongside the [data-testid="row-select"] cell — hence
// the two-hop walk. Kept as one helper so a future DOM reshape only needs
// updating here.
type Row = ReturnType<typeof rowsOf>[number]
const rowSelectCheckbox = (row: Row) =>
  row.element.parentElement!.parentElement!.querySelector<HTMLInputElement>('[data-testid="row-select"]')!

function selectRowByName(wrapper: Awaited<ReturnType<typeof mountList>>, legalName: string) {
  const row = rowsOf(wrapper).find((candidate) => candidate.text().includes(legalName))
  if (!row) throw new Error(`No row for ${legalName}`)
  rowSelectCheckbox(row).dispatchEvent(new Event('change'))
}

describe('RequestsListView', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-08-10T12:00:00Z'))
    resetMockOnboardingData()
    pinia = createPinia()
    setActivePinia(pinia)
    router = createRouter({ history: createMemoryHistory(), routes })
    i18n.global.locale.value = 'en-GB'
    // useToasts's queue is module-level state, shared by every mount in this file —
    // drained here (not only in the toast-specific describe below) so a row action's
    // confirmation toast from an EARLIER, unrelated test never leaks into a later
    // one's wrapper.text() assertion.
    const { toasts, dismiss } = useToasts()
    ;[...toasts].forEach((toast) => dismiss(toast.id))
  })

  afterEach(() => {
    vi.useRealTimers()
    currentWrapper?.unmount()
    currentWrapper = null
  })

  // DELTA-2026086 §5's four tabs, matching the mock fixtures: 3 NeedsReview
  // (needs action), 1 fresh SentBack (open), 2 freshly closed (recently
  // closed), 3 archived-or-old-closed (archived).
  it('shows the Needs action tab by default, with every tab count summing to the register', async () => {
    const wrapper = await mountList()

    expect(rowsOf(wrapper)).toHaveLength(3)
    expect(wrapper.find('[data-testid="tab-needsAction"]').text()).toContain('3')
    expect(wrapper.find('[data-testid="tab-open"]').text()).toContain('1')
    expect(wrapper.find('[data-testid="tab-recentlyClosed"]').text()).toContain('4')
    expect(wrapper.find('[data-testid="tab-archived"]').text()).toContain('3')
  })

  // The four RENDERED tab counts sum to the whole fetched register. requestQueue.spec
  // proves the partition is total over arbitrary mixes; this proves the four
  // numbers an admin actually reads ARE that partition, rather than four
  // independently-derived counts that could double-count or drop a request.
  it('renders four tab counts that sum to the whole fetched register', async () => {
    const wrapper = await mountList()
    const store = useOnboardingRequestsStore()

    const rendered = (tab: string) =>
      Number(wrapper.find(`[data-testid="tab-${tab}"]`).text().replace(/\D+/g, '') || '0')

    expect(store.requests.length).toBeGreaterThan(0)
    expect(
      rendered('needsAction') + rendered('open') + rendered('recentlyClosed') + rendered('archived'),
    ).toBe(store.requests.length)
  })

  // COMP-1016: the back-link from an OBR detail page unmounts and remounts
  // this view. Before this ticket the active tab was view-local state, so
  // that round trip always reset the queue to Needs action, discarding
  // whatever tab the admin had been reading.
  it('restores the tab that was active before an unmount/remount (detail-page back-link)', async () => {
    const wrapper = await mountList()
    await wrapper.find('[data-testid="tab-recentlyClosed"]').trigger('click')
    expect(wrapper.find('[data-testid="tab-recentlyClosed"]').attributes('aria-selected')).toBe(
      'true',
    )

    wrapper.unmount()
    currentWrapper = null
    const reopened = await mountList()

    expect(reopened.find('[data-testid="tab-recentlyClosed"]').attributes('aria-selected')).toBe(
      'true',
    )
    expect(rowsOf(reopened).length).toBeGreaterThan(0)
    expect(reopened.find('[data-testid="tab-needsAction"]').attributes('aria-selected')).toBe(
      'false',
    )
  })

  // An overdue open-tab request is promoted OUT of Open and INTO Needs action in the
  // rendered tabs. requestQueue.spec proves the predicate and the Overdue-marker
  // test below proves the marker renders — neither proves the row moves into
  // the other tab's row set.
  it('lists a backdated SENT_BACK request under Needs action, never under Open', async () => {
    const stale: AdminOnboardingRequest = wire.adminOnboardingRequest({
      id: '99999999-9999-9999-9999-999999999991',
      status: 'SentBack',
      legalName: 'Stale Freight B.V.',
      intakeCountry: 'NL',
      createdAt: '2026-07-31T00:00:00Z',
      submittedAt: '2026-07-31T00:00:00Z',
      updatedAt: '2026-07-31T00:00:00Z',
    })
    const fresh: AdminOnboardingRequest = wire.adminOnboardingRequest({
      id: '99999999-9999-9999-9999-999999999992',
      status: 'SentBack',
      legalName: 'Fresh Freight B.V.',
      intakeCountry: 'NL',
      createdAt: '2026-08-10T10:00:00Z',
      submittedAt: '2026-08-10T10:00:00Z',
      updatedAt: '2026-08-10T10:00:00Z',
    })
    vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockResolvedValueOnce([stale, fresh])

    const wrapper = await mountList()

    await wrapper.find('[data-testid="tab-needsAction"]').trigger('click')
    expect(rowsOf(wrapper).map((row) => row.text())).toEqual([
      expect.stringContaining('Stale Freight B.V.'),
    ])

    await wrapper.find('[data-testid="tab-open"]').trigger('click')
    expect(rowsOf(wrapper).map((row) => row.text())).toEqual([
      expect.stringContaining('Fresh Freight B.V.'),
    ])
  })

  it('shows the Sent back request under Open, not Needs action (DESIGN-FEEDBACK #2)', async () => {
    const wrapper = await mountList()

    await wrapper.find('[data-testid="tab-open"]').trigger('click')
    expect(rowsOf(wrapper)).toHaveLength(1)
    expect(wrapper.text()).toContain('港口物流 Harbourside NV')

    await wrapper.find('[data-testid="tab-needsAction"]').trigger('click')
    expect(wrapper.text()).not.toContain('港口物流 Harbourside NV')
  })

  it('lists the archived fixtures under the Archived tab, admin-set and auto-archived alike', async () => {
    const wrapper = await mountList()

    await wrapper.find('[data-testid="tab-archived"]').trigger('click')
    const text = wrapper.text()
    expect(text).toContain('Frostgate Terminals BV')
    expect(text).toContain('Old Harbour Traders NV')
    expect(text).toContain('Ghost Carrier Ltd')
  })

  // bdi-core/portal-shared/design/DESIGN.md § Tabs distinguishes the TAB from the
  // STATUS -- "Archive" is the tab, `ARCHIVED` is the status. The pairing below
  // is the point: renaming the tab must not drag the status label with it.
  it('labels the tab "Archive" while an archived row still reads "Archived"', async () => {
    const wrapper = await mountList()

    expect(wrapper.find('[data-testid="tab-archived"]').text()).toContain('Archive')
    expect(wrapper.find('[data-testid="tab-archived"]').text()).not.toContain('Archived')

    await wrapper.find('[data-testid="tab-archived"]').trigger('click')
    const frostgate = rowsOf(wrapper).find((row) => row.text().includes('Frostgate Terminals BV'))
    expect(frostgate).toBeDefined()
    expect(frostgate!.text()).toContain('Archived')
  })

  it('shows the UUID short form as the monospace reference (DESIGN-FEEDBACK #3)', async () => {
    const wrapper = await mountList()

    const reference = wrapper.find('[data-testid="request-row"] [data-testid="request-ref"]')
    expect(reference.text()).toBe('11111111')
    expect(reference.classes()).toContain('font-mono')
  })

  // Counts the header cells rather than probing a testid that never
  // existed, so a re-added Open / Details column makes this fail. The whole row is the link.
  it('has exactly the select column plus seven named columns, and no Open → link in any row', async () => {
    const wrapper = await mountList()

    const headers = wrapper.findAll('[role="columnheader"]')
    // Select-all checkbox cell + Organisation, Country, Reference, Status, Created, Last update, Actions.
    expect(headers).toHaveLength(8)
    const named = headers.slice(1).map((header) => header.text())
    expect(named.slice(0, 6)).toEqual([
      'Organisation',
      'Country',
      'Reference',
      'Status',
      'Created',
      'Last update',
    ])
    expect(named[6]).toMatch(/actions/i)
    const rows = wrapper.findAll('[data-testid="request-list-row"]')
    expect(rows.length).toBeGreaterThan(0)
    rows.forEach((row) => expect(row.text()).not.toContain('Open →'))
    expect(wrapper.text()).not.toContain('Open →')
    expect(wrapper.find('[data-testid="request-action"]').exists()).toBe(false)
    expect(rowsOf(wrapper)[0].attributes('href')).toBe(
      '/admin/requests/11111111-1111-1111-1111-111111111111',
    )
  })

  describe('first load', () => {
    const listSpies: { mockRestore: () => void }[] = []
    afterEach(() => listSpies.splice(0).forEach((spy) => spy.mockRestore()))

    it('shows a loading state and no empty-tab message while the first load is pending and there are no rows', async () => {
      listSpies.push(vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockReturnValue(new Promise(() => {})))
      const wrapper = await mountList()

      expect(wrapper.find('[data-testid="queue-loading"]').exists()).toBe(true)
      expect(wrapper.find('[data-testid="empty-state"]').exists()).toBe(false)
    })

    it('shows a loading state, not the empty tab message, when the store holds only a row of another tab and the first list is pending', async () => {
      listSpies.push(vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockReturnValue(new Promise(() => {})))
      listSpies.push(
        vi.spyOn(onboardingDataSource, 'getOnboardingRequest').mockResolvedValue({
          id: '99999999-9999-9999-9999-999999999999',
          legalName: 'Fresh BV',
          status: 'Draft',
        } as never),
      )
      const store = useOnboardingRequestsStore(pinia)
      store.activeTab = 'needsAction'
      await store.refreshOne('99999999-9999-9999-9999-999999999999').catch(() => undefined)
      const wrapper = await mountList()

      expect(store.requests.length).toBe(1)
      expect(wrapper.find('[data-testid="queue-loading"]').exists()).toBe(true)
      expect(wrapper.find('[data-testid="empty-state"]').exists()).toBe(false)
    })

    it('shows a loading state, not the row, tab counts or KPI numbers, when the store holds only a single-row read of the active tab and the first list is pending', async () => {
      listSpies.push(vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockReturnValue(new Promise(() => {})))
      listSpies.push(
        vi.spyOn(onboardingDataSource, 'getOnboardingRequest').mockResolvedValue({
          id: '99999999-9999-9999-9999-999999999999',
          legalName: 'Fresh BV',
          status: 'NeedsReview',
        } as never),
      )
      const store = useOnboardingRequestsStore(pinia)
      store.activeTab = 'needsAction'
      await store.refreshOne('99999999-9999-9999-9999-999999999999')
      const wrapper = await mountList()

      expect(store.requests.length).toBe(1)
      expect(store.loaded).toBe(false)
      expect(wrapper.find('[data-testid="queue-loading"]').exists()).toBe(true)
      expect(rowsOf(wrapper).length).toBe(0)
      expect(wrapper.text()).not.toContain('Fresh BV')
      expect(wrapper.find('[data-testid="empty-state"]').exists()).toBe(false)
      for (const tab of TAB_KEYS) expect(wrapper.find(`[data-testid="tab-count-${tab}"]`).exists()).toBe(false)
      expect(wrapper.findAll('[data-testid="kpi-value"]').map((value) => value.text())).toEqual(['–', '–', '–', '–'])
    })

    it('shows the load error and no empty-tab message, tab counts or KPI numbers when the first read fails', async () => {
      listSpies.push(
        vi
          .spyOn(onboardingDataSource, 'listOnboardingRequests')
          .mockRejectedValue(new ApiError(502, UNREACHABLE_DETAIL, 'upstream-unreachable')),
      )
      const wrapper = await mountList()

      expect(wrapper.find('[data-testid="load-error"]').exists()).toBe(true)
      expect(wrapper.find('[data-testid="queue-loading"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="empty-state"]').exists()).toBe(false)
      expect(wrapper.text()).not.toContain('Nothing needs action right now.')
      for (const tab of TAB_KEYS) expect(wrapper.find(`[data-testid="tab-count-${tab}"]`).exists()).toBe(false)
      expect(wrapper.findAll('[data-testid="kpi-value"]').map((value) => value.text())).toEqual(['–', '–', '–', '–'])
    })

    it('shows the tab empty message once loaded with no rows', async () => {
      listSpies.push(vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockResolvedValue([]))
      const wrapper = await mountList()

      expect(wrapper.find('[data-testid="queue-loading"]').exists()).toBe(false)
      expect(wrapper.get('[data-testid="empty-state"]').text()).toBe('Nothing needs action right now.')
    })

    it('shows the rows the store already holds during a forced reload, not a loading state', async () => {
      useOnboardingRequestsStore(pinia).activeTab = 'open'
      const wrapper = await mountList()
      expect(rowsOf(wrapper).length).toBeGreaterThan(0)
      listSpies.push(vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockReturnValue(new Promise(() => {})))
      void useOnboardingRequestsStore(pinia).load({ force: true })
      await flushPromises()

      expect(wrapper.find('[data-testid="queue-loading"]').exists()).toBe(false)
      expect(rowsOf(wrapper).length).toBeGreaterThan(0)
    })
  })

  describe('2026-09-21 admin drop: lead, KPI tiles and Created / Last update columns', () => {
    afterEach(() => {
      vi.restoreAllMocks()
    })

    const stubRow = (overrides: Partial<AdminOnboardingRequest>): AdminOnboardingRequest => wire.adminOnboardingRequest({
      id: 'aaaaaaaa-0000-4000-8000-000000000000',
      status: 'NeedsReview',
      legalName: 'Stub Org',
      applicantName: 'Test',
      applicantEmail: 'test@example.com',
      intakeCountry: 'NL',
      createdAt: '2026-08-01T09:00:00Z',
      submittedAt: '2026-08-02T09:00:00Z',
      updatedAt: '2026-08-09T09:00:00Z',
      ...overrides,
    })

    it('leads with the status guide link inside the lead sentence', async () => {
      const wrapper = await mountList()

      const lead = wrapper.get('[data-testid="requests-lead"]')
      expect(lead.text()).toContain('Review and process incoming onboarding requests.')
      expect(lead.get('[data-testid="status-guide-open"]').text()).toBe('View status guide')
    })

    it('shows four KPI tiles counted over the stubbed register: newly added, needs review, overdue, flagged', async () => {
      vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockResolvedValue([
        stubRow({
          id: 'aaaaaaaa-0000-4000-8000-000000000001',
          status: 'Created',
          legalName: 'Stale Created Org',
          updatedAt: undefined,
          submittedAt: undefined,
          createdAt: '2026-08-08T08:00:00Z',
        }),
        stubRow({
          id: 'aaaaaaaa-0000-4000-8000-000000000002',
          legalName: 'Review Org',
          createdAt: '2026-08-10T11:30:00Z',
        }),
        stubRow({
          id: 'aaaaaaaa-0000-4000-8000-000000000003',
          status: 'SentBack',
          legalName: 'Overdue Org',
          updatedAt: '2026-07-01T09:00:00Z',
        }),
        stubRow({
          id: 'aaaaaaaa-0000-4000-8000-000000000004',
          legalName: 'Flagged Org',
          flaggedAt: '2026-08-09T10:00:00Z',
          flaggedReason: 'Check this',
        }),
      ])

      const wrapper = await mountList()

      const tile = (key: string) => wrapper.get(`[data-testid="kpi-tile-${key}"]`)
      expect(wrapper.findAll('[data-testid^="kpi-tile-"]')).toHaveLength(4)
      expect(tile('newlyAdded').text()).toContain('Newly added')
      expect(tile('newlyAdded').get('[data-testid="kpi-value"]').text()).toBe('1')
      expect(tile('needsReview').text()).toContain('Needs review')
      expect(tile('needsReview').get('[data-testid="kpi-value"]').text()).toBe('2')
      expect(tile('overdue').text()).toContain('Overdue')
      expect(tile('overdue').get('[data-testid="kpi-value"]').text()).toBe('1')
      expect(tile('flagged').text()).toContain('Flagged')
      expect(tile('flagged').get('[data-testid="kpi-value"]').text()).toBe('1')
    })

    it('shows a Created column with each request creation date', async () => {
      vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockResolvedValue([
        stubRow({ createdAt: '2026-03-02T09:00:00Z' }),
      ])

      const wrapper = await mountList()

      expect(wrapper.get('[data-testid="column-header-created"]').text()).toContain('Created')
      expect(wrapper.get('[data-testid="request-created"]').text()).toBe('2 Mar 2026')
    })

    it('sorts the Last update column both ways on click', async () => {
      vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockResolvedValue([
        stubRow({ id: 'aaaaaaaa-0000-4000-8000-00000000000b', legalName: 'Middle', updatedAt: '2026-08-05T09:00:00Z' }),
        stubRow({ id: 'aaaaaaaa-0000-4000-8000-00000000000a', legalName: 'Oldest', updatedAt: '2026-08-01T09:00:00Z' }),
        stubRow({ id: 'aaaaaaaa-0000-4000-8000-00000000000c', legalName: 'Newest', updatedAt: '2026-08-09T09:00:00Z' }),
      ])

      const wrapper = await mountList()
      const header = wrapper.get('[data-testid="column-header-lastActivity"]')
      expect(header.text()).toContain('Last update')
      const names = () => rowsOf(wrapper).map((row) => row.text().match(/Oldest|Middle|Newest/)![0])

      await header.trigger('click')
      expect(names()).toEqual(['Oldest', 'Middle', 'Newest'])

      await header.trigger('click')
      expect(names()).toEqual(['Newest', 'Middle', 'Oldest'])
    })

    it('sorts the Created column ascending then descending on click', async () => {
      vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockResolvedValue([
        stubRow({ id: 'aaaaaaaa-0000-4000-8000-00000000000b', legalName: 'Middle', createdAt: '2026-08-05T09:00:00Z' }),
        stubRow({ id: 'aaaaaaaa-0000-4000-8000-00000000000a', legalName: 'Oldest', createdAt: '2026-08-01T09:00:00Z' }),
        stubRow({ id: 'aaaaaaaa-0000-4000-8000-00000000000c', legalName: 'Newest', createdAt: '2026-08-09T09:00:00Z' }),
      ])

      const wrapper = await mountList()
      const header = wrapper.get('[data-testid="column-header-created"]')
      const names = () => wrapper.findAll('[data-testid="request-name"]').map((name) => name.text())

      await header.trigger('click')
      expect(names()).toEqual(['Oldest', 'Middle', 'Newest'])

      await header.trigger('click')
      expect(names()).toEqual(['Newest', 'Middle', 'Oldest'])
    })

    it('keeps the markers inline after the truncating name, leaving the Status cell to a non-wrapping chip', async () => {
      vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockResolvedValue([
        stubRow({
          legalName: 'Flagged Overdue Org',
          updatedAt: '2026-06-01T09:00:00Z',
          flaggedAt: '2026-08-09T10:00:00Z',
          flaggedReason: 'Check this',
        }),
      ])

      const wrapper = await mountList()
      const row = wrapper.get('[data-testid="request-list-row"]')
      const name = row.get('[data-testid="request-name"]')
      const markers = row.get('[data-testid="request-markers"]')

      const nameRow = name.element.parentElement!
      expect(nameRow.classList).toContain('flex')
      expect(nameRow.classList).toContain('min-w-0')
      expect(name.classes()).toEqual(expect.arrayContaining(['truncate', 'min-w-0']))
      expect(markers.element.parentElement).toBe(nameRow)
      expect(markers.classes()).toContain('shrink-0')
      expect(markers.find('[data-testid="marker-flagged"]').exists()).toBe(true)
      expect(markers.find('[data-testid="marker-overdue"]').exists()).toBe(true)

      const statusCell = row.get('[data-testid="request-status-cell"]')
      expect(statusCell.find('[data-testid="request-markers"]').exists()).toBe(false)
      expect(statusCell.find('[data-testid="marker-overdue"]').exists()).toBe(false)
      expect(statusCell.find('[data-testid="marker-flagged"]').exists()).toBe(false)
      expect(statusCell.classes()).toContain('whitespace-nowrap')
      expect(statusCell.text()).toBe('Needs review')
    })

    it('truncates a long organisation name instead of wrapping it', async () => {
      vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockResolvedValue([
        stubRow({ legalName: 'A very long organisation name that must not push the columns around' }),
      ])

      const wrapper = await mountList()

      expect(wrapper.get('[data-testid="request-name"]').classes()).toContain('truncate')
    })
  })

  it('links each row to its details screen', async () => {
    const wrapper = await mountList()

    expect(rowsOf(wrapper)[0].attributes('href')).toBe(
      '/admin/requests/11111111-1111-1111-1111-111111111111',
    )
  })

  it('renders a status chip for every status the fixtures carry, including Sent back', async () => {
    const wrapper = await mountList()

    expect(wrapper.text()).toContain('Needs review')

    await wrapper.find('[data-testid="tab-open"]').trigger('click')
    expect(wrapper.text()).toContain('Sent back')

    await wrapper.find('[data-testid="tab-recentlyClosed"]').trigger('click')
    const closedText = wrapper.text()
    expect(closedText).toContain('Approved')
    expect(closedText).toContain('Cancelled')
  })

  it('offers the New request button routed to the intake form', async () => {
    const wrapper = await mountList()

    expect(wrapper.find('[data-testid="new-request"]').attributes('href')).toBe(
      '/admin/requests/new',
    )
  })

  it('shows the Overdue marker on a live row with no recent activity, beside its status pill', async () => {
    const overdue: AdminOnboardingRequest = wire.adminOnboardingRequest({
      id: '77777777-7777-7777-7777-777777777779',
      status: 'NeedsReview',
      legalName: 'Stale Freight B.V.',
      intakeCountry: 'NL',
      createdAt: '2026-07-25T00:00:00Z',
      submittedAt: '2026-07-25T00:00:00Z',
      updatedAt: '2026-07-25T00:00:00Z',
    })
    const fresh: AdminOnboardingRequest = wire.adminOnboardingRequest({
      id: '88888888-8888-8888-8888-888888888889',
      status: 'NeedsReview',
      legalName: 'Fresh Freight B.V.',
      intakeCountry: 'NL',
      createdAt: '2026-08-10T10:00:00Z',
      submittedAt: '2026-08-10T10:00:00Z',
      updatedAt: '2026-08-10T10:00:00Z',
    })
    vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockResolvedValueOnce([overdue, fresh])

    const wrapper = await mountList()

    const rows = rowsOf(wrapper)
    expect(rows[0].find('[data-testid="marker-overdue"]').exists()).toBe(true)
    // the marker sits beside the status pill, which is still there — never replaced
    expect(rows[0].text()).toContain('Needs review')
    expect(rows[1].find('[data-testid="marker-overdue"]').exists()).toBe(false)
  })

  // Tier-2 equivalent of the old browser E2E's third assertion: a
  // closed request never renders Overdue however old, proven at the rendered
  // list rather than only at the pure isOpenStatus predicate.
  it('renders no Overdue marker on an aged closed (APPROVED) row, however old', async () => {
    const agedApproved: AdminOnboardingRequest = wire.adminOnboardingRequest({
      id: '99999999-9999-9999-9999-999999999999',
      status: 'Approved',
      legalName: 'Approved Long Ago B.V.',
      intakeCountry: 'NL',
      createdAt: '2026-07-20T00:00:00Z',
      submittedAt: '2026-07-20T00:00:00Z',
      updatedAt: '2026-07-20T00:00:00Z',
    })
    vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockResolvedValueOnce([agedApproved])

    const wrapper = await mountList()
    await wrapper.find('[data-testid="tab-archived"]').trigger('click')

    const rows = rowsOf(wrapper)
    expect(rows).toHaveLength(1)
    expect(rows[0].find('[data-testid="marker-overdue"]').exists()).toBe(false)
  })

  // The Overdue chip is driven by the settings store's fetched
  // threshold, not a frontend constant — a row 5 days stale is NOT overdue at
  // the default 7-day threshold, but IS overdue once the backend answers a
  // tighter 3-day threshold.
  it('re-decides the Overdue marker when the backend settings answer a tighter threshold', async () => {
    const fiveDaysStale: AdminOnboardingRequest = wire.adminOnboardingRequest({
      id: '77777777-7777-7777-7777-777777777780',
      status: 'NeedsReview',
      legalName: 'Five Days Stale B.V.',
      intakeCountry: 'NL',
      createdAt: '2026-08-05T12:00:00Z',
      submittedAt: '2026-08-05T12:00:00Z',
      updatedAt: '2026-08-05T12:00:00Z',
    })
    vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockResolvedValueOnce([fiveDaysStale])
    vi.spyOn(onboardingDataSource, 'getOnboardingSettings').mockResolvedValueOnce({
      overdueThresholdDays: 3,
      overdueThresholdDaysByStatus: {},
    })

    const wrapper = await mountList()

    expect(rowsOf(wrapper)[0].find('[data-testid="marker-overdue"]').exists()).toBe(true)
  })

  it('shows the New marker on a Created row nobody has touched yet, beside its status pill', async () => {
    const untouched: AdminOnboardingRequest = wire.adminOnboardingRequest({
      id: '66666666-6666-6666-6666-666666666669',
      status: 'Created',
      legalName: 'Blank Slate B.V.',
      intakeCountry: 'NL',
      createdAt: '2026-08-10T10:00:00Z',
    })
    const touched: AdminOnboardingRequest = wire.adminOnboardingRequest({
      id: '55555555-5555-5555-5555-555555555559',
      status: 'Created',
      legalName: 'Already Poked B.V.',
      intakeCountry: 'NL',
      createdAt: '2026-08-10T10:00:00Z',
      updatedAt: '2026-08-11T10:00:00Z',
    })
    vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockResolvedValueOnce([untouched, touched])

    const wrapper = await mountList()
    await wrapper.find('[data-testid="tab-open"]').trigger('click')

    const rows = rowsOf(wrapper)
    expect(rows[0].find('[data-testid="marker-new"]').exists()).toBe(true)
    expect(rows[0].text()).toContain('Created')
    expect(rows[1].find('[data-testid="marker-new"]').exists()).toBe(false)
  })

  it('says why the queue could not be fetched instead of showing an empty list', async () => {
    vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockRejectedValueOnce(
      new ApiError(502, UNREACHABLE_DETAIL, 'upstream-unreachable'),
    )

    const wrapper = await mountList()

    const banner = wrapper.find('[data-testid="load-error"]')
    expect(banner.text()).toContain('The onboarding queue could not be loaded')
    expect(banner.text()).toContain('The server cannot be reached right now.')
    expect(banner.text()).not.toContain(UNREACHABLE_DETAIL)
    // The queue keeps its own inline banner; the full-screen ServiceUnavailable is for the participant screens.
    expect(wrapper.findComponent(QueueLoadError).exists()).toBe(true)
    expect(wrapper.findComponent(ServiceUnavailable).exists()).toBe(false)
  })

  it('shows an unreachable backend in Dutch and a timed-out one in English, never the backend\'s detail', async () => {
    vi.spyOn(onboardingDataSource, 'listOnboardingRequests')
      .mockRejectedValueOnce(new ApiError(502, UNREACHABLE_DETAIL, 'upstream-unreachable'))
      .mockRejectedValueOnce(new UpstreamTimeoutError(TIMEOUT_DETAIL))
    i18n.global.locale.value = 'nl-NL'

    const wrapper = await mountList()
    const unreachable = wrapper.get('[data-testid="load-error"]').text()
    expect(unreachable).toContain(UNREACHABLE_NL)
    expect(unreachable).not.toContain(UNREACHABLE_DETAIL)

    i18n.global.locale.value = 'en-GB'
    await useOnboardingRequestsStore().load({ force: true })
    await flushPromises()
    const timedOut = wrapper.get('[data-testid="load-error"]').text()
    expect(timedOut).toContain(TIMEOUT_EN)
    expect(timedOut).not.toContain(TIMEOUT_DETAIL)
  })

  describe('row menu — archive/delete', () => {
    async function openRowMenu(
      wrapper: Awaited<ReturnType<typeof mountList>>,
      tab: string,
      legalName: string,
    ) {
      await wrapper.find(`[data-testid="tab-${tab}"]`).trigger('click')
      const row = rowsOf(wrapper).find((candidate) => candidate.text().includes(legalName))
      if (!row) throw new Error(`No row for ${legalName}`)
      await row.element.parentElement!.parentElement!.querySelector<HTMLElement>('[data-testid="row-menu-trigger"]')!.click()
      await flushPromises()
    }

    // Archive is the soft reject, offered where the review decisions
    // are — and the row leaves Needs action for Archived when it lands.
    it('offers Archive on a row under review, behind its own confirm dialog', async () => {
      const wrapper = await mountList()
      await openRowMenu(wrapper, 'needsAction', 'Acme Logistics B.V.')

      expect(wrapper.find('[data-testid="row-menu-archive"]').exists()).toBe(true)
      expect(wrapper.find('[data-testid="row-menu-delete"]').exists()).toBe(false)

      await wrapper.find('[data-testid="row-menu-archive"]').trigger('click')
      expect(wrapper.text()).toContain('Soft-reject onboarding request')

      await wrapper.find('[data-testid="row-modal-confirm"]').trigger('click')
      await flushPromises()

      expect(wrapper.find('[data-testid="tab-needsAction"]').text()).toContain('2')
      expect(wrapper.find('[data-testid="tab-archived"]').text()).toContain('4')
    })

    // The soft-rejected fixture, whose status IS Archived — as opposed to a row
    // only aged into the tab, which is deletable by nobody: the backend's delete
    // guard reads the status, not the request's age.
    it('offers Delete and no Unarchive on a soft-rejected row, and deletes permanently', async () => {
      const wrapper = await mountList()
      await openRowMenu(wrapper, 'archived', 'Frostgate Terminals BV')

      expect(wrapper.find('[data-testid="row-menu-archive"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="row-menu-unarchive"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="row-menu-delete"]').exists()).toBe(true)

      await wrapper.find('[data-testid="row-menu-delete"]').trigger('click')
      const modalText = wrapper.text()
      expect(modalText).toContain('Delete onboarding request permanently')
      expect(modalText).toContain('cannot be undone')

      await wrapper.find('[data-testid="row-modal-confirm"]').trigger('click')
      await flushPromises()

      expect(wrapper.find('[data-testid="tab-archived"]').text()).toContain('2')
    })

    // An aged-but-never-soft-rejected row: it shows in the Archived tab, but its
    // own status is still Declined, so neither Archive nor Delete is offered —
    // both would be refused by the backend.
    it('offers neither Archive nor Delete on a row that merely aged past the look-back', async () => {
      const wrapper = await mountList()
      await openRowMenu(wrapper, 'archived', 'Ghost Carrier Ltd')

      expect(wrapper.find('[data-testid="row-menu-archive"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="row-menu-unarchive"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="row-menu-delete"]').exists()).toBe(false)
    })

    // The row menu resolves a real per-verb message rather than swallowing the
    // failure, and on already-applied refetches the row and the queue, since
    // another admin may have applied it first.
    //
    // Asserted on flag rather than archive: archive is a status transition, so
    // it refuses with neither marker code.
    it('shows the resolved already-applied message and refetches the row and queue', async () => {
      const wrapper = await mountList()
      await openRowMenu(wrapper, 'recentlyClosed', 'Rotterdam Freight Union B.V.')
      await wrapper.find('[data-testid="row-menu-flag"]').trigger('click')
      await wrapper.find('[data-testid="row-modal-reason"]').setValue('Needs a second look')

      vi.spyOn(onboardingDataSource, 'flag').mockRejectedValueOnce(
        new ConflictError('This request is already flagged.', [], 'marker-already-applied'),
      )
      const listSpy = vi.spyOn(onboardingDataSource, 'listOnboardingRequests')
      const callsBefore = listSpy.mock.calls.length

      await wrapper.find('[data-testid="row-modal-confirm"]').trigger('click')
      await flushPromises()

      expect(wrapper.find('[data-testid="row-action-error"]').text()).toBe(
        'This request is already flagged.',
      )
      expect(listSpy.mock.calls.length).toBeGreaterThan(callsBefore)
    })

    it('shows the resolved not-applicable message and does not refetch', async () => {
      const wrapper = await mountList()
      await openRowMenu(wrapper, 'archived', 'Frostgate Terminals BV')
      await wrapper.find('[data-testid="row-menu-delete"]').trigger('click')

      vi.spyOn(onboardingDataSource, 'deleteRequest').mockRejectedValueOnce(
        new ConflictError(
          'An onboarding request may only be permanently deleted once it has been archived.',
          [],
          'marker-not-applicable',
        ),
      )
      const listSpy = vi.spyOn(onboardingDataSource, 'listOnboardingRequests')
      const callsBefore = listSpy.mock.calls.length

      await wrapper.find('[data-testid="row-modal-confirm"]').trigger('click')
      await flushPromises()

      // The resolved LOCALE text, not the raw backend message the stub carried
      // — the i18n fallback chain is what the UI renders.
      expect(wrapper.find('[data-testid="row-action-error"]').text()).toBe(
        'This request cannot be permanently deleted until it is archived.',
      )
      expect(listSpy.mock.calls.length).toBe(callsBefore)
    })

    it('cancels the confirm dialog without changing anything', async () => {
      const wrapper = await mountList()
      await openRowMenu(wrapper, 'archived', 'Frostgate Terminals BV')

      await wrapper.find('[data-testid="row-menu-delete"]').trigger('click')
      await wrapper.find('[data-testid="row-modal-cancel"]').trigger('click')

      expect(wrapper.find('[data-testid="tab-archived"]').text()).toContain('3')
    })

    // dismissable-mask (index.mjs onMaskMouseDown/onMaskMouseUp): PrimeVue judges
    // by where the mousedown originated, not by a plain `click` — see
    // StatusGuidePanel.spec.ts for the same pattern.
    it('closes the confirm dialog on a click on the mask itself', async () => {
      const wrapper = await mountList()
      await openRowMenu(wrapper, 'archived', 'Frostgate Terminals BV')
      await wrapper.find('[data-testid="row-menu-delete"]').trigger('click')
      // The Dialog binds its mask mousedown/mouseup listeners only after its open
      // transition's double requestAnimationFrame, and unmounts only after the
      // leave transition's — both slower than any fixed sleep under a loaded
      // parallel run. So press the mask until the dialog is gone; nothing but
      // the mask press can close it.
      await vi.waitFor(async () => {
        const mask = wrapper.find('[data-testid="row-action-modal-mask"]')
        if (mask.exists()) {
          mask.element.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
          mask.element.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
        }
        await flushPromises()
        expect(wrapper.find('[data-testid="row-action-modal"]').exists()).toBe(false)
      })
    })
  })

  describe('row menu dismissal', () => {
    async function openRowMenu(
      wrapper: Awaited<ReturnType<typeof mountList>>,
      tab: string,
      legalName: string,
    ) {
      await wrapper.find(`[data-testid="tab-${tab}"]`).trigger('click')
      const row = rowsOf(wrapper).find((candidate) => candidate.text().includes(legalName))
      if (!row) throw new Error(`No row for ${legalName}`)
      const trigger = row.element.parentElement!.parentElement!.querySelector<HTMLElement>(
        '[data-testid="row-menu-trigger"]',
      )!
      trigger.click()
      await flushPromises()
      return trigger
    }

    it('closes the row menu on a click outside it', async () => {
      const wrapper = await mountList()
      await openRowMenu(wrapper, 'needsAction', 'Acme Logistics B.V.')
      expect(wrapper.find('[data-testid="row-menu"]').exists()).toBe(true)

      document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      await flushPromises()

      expect(wrapper.find('[data-testid="row-menu"]').exists()).toBe(false)
    })

    it('closes the row menu on Escape', async () => {
      const wrapper = await mountList()
      await openRowMenu(wrapper, 'needsAction', 'Acme Logistics B.V.')

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await flushPromises()

      expect(wrapper.find('[data-testid="row-menu"]').exists()).toBe(false)
    })

    it('closes without reopening when the same trigger is clicked again while open', async () => {
      const wrapper = await mountList()
      const trigger = await openRowMenu(wrapper, 'needsAction', 'Acme Logistics B.V.')
      expect(wrapper.find('[data-testid="row-menu"]').exists()).toBe(true)

      trigger.click()
      await flushPromises()

      expect(wrapper.find('[data-testid="row-menu"]').exists()).toBe(false)
    })

    it('opening a second row menu closes the first', async () => {
      const wrapper = await mountList()
      await wrapper.find('[data-testid="tab-needsAction"]').trigger('click')
      const rows = rowsOf(wrapper)
      const firstTrigger = rows[0]!.element.parentElement!.parentElement!.querySelector<HTMLElement>(
        '[data-testid="row-menu-trigger"]',
      )!
      const secondTrigger = rows[1]!.element.parentElement!.parentElement!.querySelector<HTMLElement>(
        '[data-testid="row-menu-trigger"]',
      )!

      firstTrigger.click()
      await flushPromises()
      expect(wrapper.findAll('[data-testid="row-menu"]')).toHaveLength(1)

      secondTrigger.click()
      await flushPromises()
      expect(wrapper.findAll('[data-testid="row-menu"]')).toHaveLength(1)
    })
  })

  /** COMP-1190: admin-portal 2026-08-31 interaction states for the review queue. */
  describe('design-drop interaction states', () => {
    const rowContainer = (row: Row) => row.element.parentElement!.parentElement! as HTMLElement

    it('tints a hovered row canvas across the full row', async () => {
      const wrapper = await mountList()
      await wrapper.find('[data-testid="tab-needsAction"]').trigger('click')

      const row = rowsOf(wrapper)[0]
      expect(rowContainer(row).className).toContain('hover:bg-canvas')
    })

    it('tints a selected row accent-soft, and clears it on deselect', async () => {
      const wrapper = await mountList()
      await wrapper.find('[data-testid="tab-needsAction"]').trigger('click')

      const legalName = 'Acme Logistics B.V.'
      const row = rowsOf(wrapper).find((candidate) => candidate.text().includes(legalName))!
      const container = rowContainer(row)
      expect(container.className).not.toContain('bg-accent-soft')

      rowSelectCheckbox(row).dispatchEvent(new Event('change'))
      await flushPromises()
      const selectedRow = rowsOf(wrapper).find((candidate) => candidate.text().includes(legalName))!
      expect(rowContainer(selectedRow).className).toContain('bg-accent-soft')

      rowSelectCheckbox(selectedRow).dispatchEvent(new Event('change'))
      await flushPromises()
      const deselectedRow = rowsOf(wrapper).find((candidate) => candidate.text().includes(legalName))!
      expect(rowContainer(deselectedRow).className).not.toContain('bg-accent-soft')
    })

    it('is keyboard-reachable, with a focus-visible treatment matching the hover tint', async () => {
      const wrapper = await mountList()
      await wrapper.find('[data-testid="tab-needsAction"]').trigger('click')

      const row = rowsOf(wrapper)[0]
      const container = rowContainer(row)
      expect(container.getAttribute('tabindex')).toBe('0')
      expect(container.className).toContain('focus-visible:bg-canvas')
    })

    it('gives every row-menu item a hover background, and Delete the soft-red one', async () => {
      const wrapper = await mountList()
      await wrapper.find('[data-testid="tab-archived"]').trigger('click')
      const row = rowsOf(wrapper).find((candidate) => candidate.text().includes('Frostgate Terminals BV'))!
      await row.element.parentElement!.parentElement!.querySelector<HTMLElement>('[data-testid="row-menu-trigger"]')!.click()
      await flushPromises()

      for (const testId of ['row-menu-view', 'row-menu-delete']) {
        const item = wrapper.get(`[data-testid="${testId}"]`)
        expect(item.classes().some((c) => c.startsWith('hover:bg-'))).toBe(true)
      }
      expect(wrapper.get('[data-testid="row-menu-delete"]').classes()).toContain(
        'hover:bg-status-rejected-soft',
      )
      expect(wrapper.get('[data-testid="row-menu-view"]').classes()).not.toContain(
        'hover:bg-status-rejected-soft',
      )
    })

    it('darkens an inactive tab to ink on hover', async () => {
      const wrapper = await mountList()

      const inactiveTab = wrapper.get('[data-testid="tab-open"]')
      expect(inactiveTab.classes()).toContain('hover:text-ink')
    })

    it('colours the tab counts accent and bold while a search term is active, and reverts when cleared', async () => {
      const wrapper = await mountList()
      const count = () => wrapper.get('[data-testid="tab-count-needsAction"]')

      expect(count().classes()).not.toContain('text-accent')
      expect(count().classes()).toContain('text-ink-faint')

      await wrapper.find('[data-testid="search-input"]').setValue('acme')
      expect(count().classes()).toContain('text-accent')
      expect(count().classes()).toContain('font-bold')

      await wrapper.find('[data-testid="search-input"]').setValue('')
      expect(count().classes()).not.toContain('text-accent')
      expect(count().classes()).toContain('text-ink-faint')
    })

    it('leads the row-action confirm modal with an icon well, using the soft-red trash treatment for delete', async () => {
      const wrapper = await mountList()
      await wrapper.find('[data-testid="tab-archived"]').trigger('click')
      const row = rowsOf(wrapper).find((candidate) => candidate.text().includes('Frostgate Terminals BV'))!
      await row.element.parentElement!.parentElement!.querySelector<HTMLElement>('[data-testid="row-menu-trigger"]')!.click()
      await flushPromises()
      await wrapper.find('[data-testid="row-menu-delete"]').trigger('click')

      const well = wrapper.get('[data-testid="row-modal-icon-well"]')
      expect(well.classes()).toContain('bg-status-rejected-soft')
      expect(well.classes()).toContain('text-status-rejected')
    })

    it('gives a non-destructive confirm modal a neutral icon well', async () => {
      const wrapper = await mountList()
      await wrapper.find('[data-testid="tab-needsAction"]').trigger('click')
      const row = rowsOf(wrapper).find((candidate) => candidate.text().includes('Acme Logistics B.V.'))!
      await row.element.parentElement!.parentElement!.querySelector<HTMLElement>('[data-testid="row-menu-trigger"]')!.click()
      await flushPromises()
      await wrapper.find('[data-testid="row-menu-archive"]').trigger('click')

      const well = wrapper.get('[data-testid="row-modal-icon-well"]')
      expect(well.classes()).toContain('bg-status-review-soft')
      expect(well.classes()).not.toContain('bg-status-rejected-soft')
    })
  })

  describe('row menu — flag/unflag', () => {
    async function openRowMenu(
      wrapper: Awaited<ReturnType<typeof mountList>>,
      tab: string,
      legalName: string,
    ) {
      await wrapper.find(`[data-testid="tab-${tab}"]`).trigger('click')
      const row = rowsOf(wrapper).find((candidate) => candidate.text().includes(legalName))
      if (!row) throw new Error(`No row for ${legalName}`)
      await row.element.parentElement!.parentElement!.querySelector<HTMLElement>('[data-testid="row-menu-trigger"]')!.click()
      await flushPromises()
    }

    it('flags a row through a mandatory-reason modal, rendering the marker beside the status pill and leaving the row in Open', async () => {
      const wrapper = await mountList()
      await openRowMenu(wrapper, 'open', '港口物流 Harbourside NV')

      expect(wrapper.find('[data-testid="row-menu-flag"]').exists()).toBe(true)
      expect(wrapper.find('[data-testid="row-menu-unflag"]').exists()).toBe(false)

      await wrapper.find('[data-testid="row-menu-flag"]').trigger('click')
      // Mandatory reason: confirm stays disabled until one is entered.
      expect(
        (wrapper.find('[data-testid="row-modal-confirm"]').element as HTMLButtonElement).disabled,
      ).toBe(true)

      await wrapper.find('[data-testid="row-modal-reason"]').setValue('Needs a second look')
      expect(
        (wrapper.find('[data-testid="row-modal-confirm"]').element as HTMLButtonElement).disabled,
      ).toBe(false)

      await wrapper.find('[data-testid="row-modal-confirm"]').trigger('click')
      await flushPromises()

      // Flagging annotates; it never moves the row between tabs.
      const flaggedRow = rowsOf(wrapper).find((candidate) =>
        candidate.text().includes('港口物流 Harbourside NV'),
      )
      expect(flaggedRow).toBeDefined()
      const marker = flaggedRow!.element.parentElement!.querySelector(
        '[data-testid="marker-flagged"]',
      )
      expect(marker).not.toBeNull()
      // The marker says who flagged it, not why: the reason is kept on the request.
      expect(marker!.getAttribute('title')).toBe(i18n.global.t('markers.flaggedByAdmin'))
      // The status pill is unchanged — flagging never touches status.
      expect(flaggedRow!.text()).toContain('Sent back')
      // And neither is the queue: the row is still counted under Open.
      await wrapper.find('[data-testid="tab-needsAction"]').trigger('click')
      expect(
        rowsOf(wrapper).some((candidate) => candidate.text().includes('港口物流 Harbourside NV')),
      ).toBe(false)
    })

    it('unflags a flagged row, removing the marker without changing status', async () => {
      const wrapper = await mountList()
      await openRowMenu(wrapper, 'open', '港口物流 Harbourside NV')
      await wrapper.find('[data-testid="row-menu-flag"]').trigger('click')
      await wrapper.find('[data-testid="row-modal-reason"]').setValue('Needs a second look')
      await wrapper.find('[data-testid="row-modal-confirm"]').trigger('click')
      await flushPromises()

      await openRowMenu(wrapper, 'open', '港口物流 Harbourside NV')
      expect(wrapper.find('[data-testid="row-menu-unflag"]').exists()).toBe(true)
      expect(wrapper.find('[data-testid="row-menu-flag"]').exists()).toBe(false)

      await wrapper.find('[data-testid="row-menu-unflag"]').trigger('click')
      await wrapper.find('[data-testid="row-modal-confirm"]').trigger('click')
      await flushPromises()

      await wrapper.find('[data-testid="tab-open"]').trigger('click')
      const revivedRow = rowsOf(wrapper).find((candidate) =>
        candidate.text().includes('港口物流 Harbourside NV'),
      )
      expect(revivedRow).toBeDefined()
      expect(
        revivedRow!.element.parentElement!.querySelector('[data-testid="marker-flagged"]'),
      ).toBeNull()
      expect(revivedRow!.text()).toContain('Sent back')
    })
  })

  describe('row menu and bulk — send reminder', () => {
    async function openRowMenu(
      wrapper: Awaited<ReturnType<typeof mountList>>,
      tab: string,
      legalName: string,
    ) {
      await wrapper.find(`[data-testid="tab-${tab}"]`).trigger('click')
      const row = rowsOf(wrapper).find((candidate) => candidate.text().includes(legalName))
      if (!row) throw new Error(`No row for ${legalName}`)
      await row.element.parentElement!.parentElement!.querySelector<HTMLElement>('[data-testid="row-menu-trigger"]')!.click()
      await flushPromises()
      return row
    }

    it('offers Send reminder from the row menu of a live request, and sends it without touching status', async () => {
      const wrapper = await mountList()
      await openRowMenu(wrapper, 'open', '港口物流 Harbourside NV')

      expect(wrapper.find('[data-testid="row-menu-remind"]').exists()).toBe(true)

      await wrapper.find('[data-testid="row-menu-remind"]').trigger('click')
      await wrapper.find('[data-testid="row-modal-confirm"]').trigger('click')
      await flushPromises()

      const remindedRow = rowsOf(wrapper).find((candidate) =>
        candidate.text().includes('港口物流 Harbourside NV'),
      )
      expect(remindedRow).toBeDefined()
      expect(remindedRow!.text()).toContain('Sent back')
    })

    it('withholds Send reminder from a closed request', async () => {
      const wrapper = await mountList()
      await openRowMenu(wrapper, 'archived', 'Frostgate Terminals BV')

      expect(wrapper.find('[data-testid="row-menu-remind"]').exists()).toBe(false)
    })

    it('sends a bulk reminder over exactly the selected rows, rendering per-row success and failure', async () => {
      const sendReminderSpy = vi.spyOn(onboardingDataSource, 'sendReminder')
      const wrapper = await mountList()
      await wrapper.find('[data-testid="tab-needsAction"]').trigger('click')
      const rows = rowsOf(wrapper)
      expect(rows.length).toBeGreaterThanOrEqual(2)

      // Select the two Needs-action rows, then make the second one's send fail.
      const checkboxes = rows.map(rowSelectCheckbox)
      const secondRequestId = checkboxes[1].dataset.requestId
      sendReminderSpy.mockImplementation((requestId: string) =>
        requestId === secondRequestId
          ? Promise.reject(new ApiError(409, 'Illegal transition'))
          : Promise.resolve(),
      )
      for (const checkbox of checkboxes.slice(0, 2)) {
        checkbox.dispatchEvent(new Event('change'))
      }
      await flushPromises()

      expect(wrapper.find('[data-testid="bulk-selection-count"]').text()).toBe(`2 of ${rows.length} selected`)

      await wrapper.find('[data-testid="bulk-send-reminder"]').trigger('click')
      await flushPromises()

      expect(sendReminderSpy).toHaveBeenCalledTimes(2)
      const results = wrapper.findAll('[data-testid^="bulk-reminder-result-"]')
      expect(results).toHaveLength(2)
      expect(results.some((result) => result.text().includes('sent'))).toBe(true)
      expect(results.some((result) => result.text().includes('failed'))).toBe(true)
    })

    it('names a bulk row\'s unreachable or timed-out backend in the reader\'s language', async () => {
      const sendReminderSpy = vi.spyOn(onboardingDataSource, 'sendReminder')
      const wrapper = await mountList()
      await wrapper.find('[data-testid="tab-needsAction"]').trigger('click')
      const checkboxes = rowsOf(wrapper).map(rowSelectCheckbox)
      const [firstId, secondId] = checkboxes.map((checkbox) => checkbox.dataset.requestId)
      sendReminderSpy.mockImplementation((requestId: string) =>
        Promise.reject(
          requestId === firstId
            ? new ApiError(502, UNREACHABLE_DETAIL, 'upstream-unreachable')
            : new UpstreamTimeoutError(TIMEOUT_DETAIL),
        ),
      )
      for (const checkbox of checkboxes.slice(0, 2)) {
        checkbox.dispatchEvent(new Event('change'))
      }
      await flushPromises()

      await wrapper.find('[data-testid="bulk-send-reminder"]').trigger('click')
      await flushPromises()

      i18n.global.locale.value = 'nl-NL'
      await flushPromises()
      const unreachable = wrapper.get(`[data-testid="bulk-reminder-result-${firstId}"]`).text()
      expect(unreachable).toContain(UNREACHABLE_NL)
      expect(unreachable).not.toContain(UNREACHABLE_DETAIL)

      i18n.global.locale.value = 'en-GB'
      await flushPromises()
      const timedOut = wrapper.get(`[data-testid="bulk-reminder-result-${secondId}"]`).text()
      expect(timedOut).toContain(TIMEOUT_EN)
      expect(timedOut).not.toContain(TIMEOUT_DETAIL)
    })
  })

  describe('sortable column headers', () => {
    it('sorts ascending on the first click and descending on the second, and exposes aria-sort', async () => {
      const wrapper = await mountList()
      await wrapper.find('[data-testid="tab-needsAction"]').trigger('click')

      const header = wrapper.find('[data-testid="column-header-organisation"]')
      expect(header.attributes('aria-sort')).toBe('none')

      await header.trigger('click')
      expect(header.attributes('aria-sort')).toBe('ascending')
      expect(rowsOf(wrapper).map((row) => row.text())).toEqual([
        expect.stringContaining('Acme Logistics B.V.'),
        expect.stringContaining('Nordwind Fracht GmbH'),
  expect.stringContaining('Polder Data Services B.V.'),
      ])

      await header.trigger('click')
      expect(header.attributes('aria-sort')).toBe('descending')
      expect(rowsOf(wrapper).map((row) => row.text())).toEqual([
        expect.stringContaining('Polder Data Services B.V.'),
        expect.stringContaining('Nordwind Fracht GmbH'),
        expect.stringContaining('Acme Logistics B.V.'),
      ])
    })

    it('keeps the same sort applied across a tab switch', async () => {
      const wrapper = await mountList()
      await wrapper.find('[data-testid="tab-needsAction"]').trigger('click')
      await wrapper.find('[data-testid="column-header-organisation"]').trigger('click')

      await wrapper.find('[data-testid="tab-recentlyClosed"]').trigger('click')

      expect(wrapper.find('[data-testid="column-header-organisation"]').attributes('aria-sort')).toBe(
        'ascending',
      )
    })

    it('keeps the sort applied after a search narrows the rows', async () => {
      const wrapper = await mountList()
      await wrapper.find('[data-testid="tab-needsAction"]').trigger('click')
      await wrapper.find('[data-testid="column-header-organisation"]').trigger('click')

      await wrapper.find('[data-testid="search-input"]').setValue('a')

      expect(wrapper.find('[data-testid="column-header-organisation"]').attributes('aria-sort')).toBe(
        'ascending',
      )
    })

    it('exposes an ARIA table/row/columnheader contract on the header row', async () => {
      const wrapper = await mountList()
      await wrapper.find('[data-testid="tab-needsAction"]').trigger('click')

      const table = wrapper.find('[role="table"]')
      expect(table.exists()).toBe(true)
      const headerRow = table.find('[role="row"]')
      expect(headerRow.exists()).toBe(true)

      const header = headerRow.find('[data-testid="column-header-organisation"]')
      expect(header.attributes('role')).toBe('columnheader')
      expect(header.attributes('aria-sort')).toBe('none')

      // Regression guard: role="columnheader" belongs on the
      // wrapping span/div, never on the interactive control itself — moving
      // it onto the <input> or the sortable <button> overrides that
      // control's own native (checkbox/button) role for assistive tech.
      const selectAllCheckbox = wrapper.find('[data-testid="select-all-rows"]')
      expect(selectAllCheckbox.attributes('role')).toBeUndefined()
      expect(selectAllCheckbox.element.parentElement?.getAttribute('role')).toBe('columnheader')

      const sortButton = header.find('button')
      expect(sortButton.attributes('role')).toBeUndefined()

      // Data rows/cells expose the same table-role structure.
      const dataRow = rowsOf(wrapper)[0]!.element.parentElement!.parentElement!
      expect(dataRow.getAttribute('role')).toBe('row')
      const rowCheckbox = rowSelectCheckbox(rowsOf(wrapper)[0]!)
      expect(rowCheckbox.getAttribute('role')).toBeNull()
      expect(rowCheckbox.parentElement?.getAttribute('role')).toBe('cell')

      // The RouterLink itself is the row's OTHER cell of the row's role="row" grid —
      // its wrapping span must carry role="cell" too,
      // sibling to the row-select checkbox's cell above, both direct children
      // of the same role="row" div.
      const requestRow = rowsOf(wrapper)[0]!.element
      expect(requestRow.parentElement?.getAttribute('role')).toBe('cell')
      expect(requestRow.parentElement?.parentElement?.getAttribute('role')).toBe('row')

      // The header row's two trailing columnheaders have no visible
      // text (the action-indicator and row-menu columns have no header label
      // in the design), but must still carry a non-empty accessible name, and
      // the columnheader count must stay aligned with the header grid rather
      // than silently dropping to fewer than the body rows' column slots.
      const columnHeaders = headerRow.findAll('[role="columnheader"]')
      expect(columnHeaders).toHaveLength(8)
      const trailingHeaders = columnHeaders.slice(-2)
      for (const trailing of trailingHeaders) {
        expect(trailing.text().trim().length).toBeGreaterThan(0)
      }
    })

    it('keeps the empty-state message out of the table accessibility tree', async () => {
      const wrapper = await mountList()
      await wrapper.find('[data-testid="tab-needsAction"]').trigger('click')
      await wrapper.find('[data-testid="search-input"]').setValue('no such organisation anywhere')

      const emptyState = wrapper.find('[data-testid="empty-state"]')
      expect(emptyState.exists()).toBe(true)
      expect(emptyState.attributes('role')).toBe('presentation')
    })

    it('conveys the sort-direction glyph to assistive tech via the header accessible name, not just visually', async () => {
      const wrapper = await mountList()
      await wrapper.find('[data-testid="tab-needsAction"]').trigger('click')

      const header = wrapper.find('[data-testid="column-header-organisation"]')
      const indicator = () => wrapper.find('[data-testid="sort-indicator-organisation"]')

      await header.trigger('click')
      expect(indicator().attributes('aria-hidden')).toBe('true')
      expect(header.text()).toContain('sorted ascending')

      await header.trigger('click')
      expect(header.text()).toContain('sorted descending')
    })

    /** COMP-1190: the design drop's sort glyphs are plain arrows, not triangles. */
    it('renders the sort indicator as ↑/↓, not ▲/▼', async () => {
      const wrapper = await mountList()
      await wrapper.find('[data-testid="tab-needsAction"]').trigger('click')

      const header = wrapper.find('[data-testid="column-header-organisation"]')
      const indicator = () => wrapper.find('[data-testid="sort-indicator-organisation"]')

      await header.trigger('click')
      expect(indicator().text()).toBe('↑')

      await header.trigger('click')
      expect(indicator().text()).toBe('↓')
    })

    it('orders rows by the localized country label, not the raw ISO code, under the mounted i18n locale', async () => {
      i18n.global.locale.value = 'nl-NL'
      // Raw ISO order: CH < DE. Dutch region names invert it:
      // "Duitsland" (DE) < "Zwitserland" (CH). A comparator still keyed on
      // the raw code would put CH first here; the fix must put DE first.
      const rows: AdminOnboardingRequest[] = [
        wire.adminOnboardingRequest({
          createdAt: '2026-08-05T00:00:00Z',
          id: '33333333-3333-3333-3333-333333333331',
          status: 'NeedsReview',
          legalName: 'Helvetia Spedition AG',
          intakeCountry: 'CH',
          submittedAt: '2026-08-05T00:00:00Z',
          updatedAt: '2026-08-05T00:00:00Z',
        }),
        wire.adminOnboardingRequest({
          createdAt: '2026-08-05T00:00:00Z',
          id: '33333333-3333-3333-3333-333333333332',
          status: 'NeedsReview',
          legalName: 'Nordwind Fracht GmbH',
          intakeCountry: 'DE',
          submittedAt: '2026-08-05T00:00:00Z',
          updatedAt: '2026-08-05T00:00:00Z',
        }),
      ]
      vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockResolvedValueOnce(rows)

      const wrapper = await mountList()
      await wrapper.find('[data-testid="tab-needsAction"]').trigger('click')

      await wrapper.find('[data-testid="column-header-country"]').trigger('click')
      expect(rowsOf(wrapper).map((row) => row.text())).toEqual([
        expect.stringContaining('Nordwind Fracht GmbH'),
        expect.stringContaining('Helvetia Spedition AG'),
      ])
    })
  })

  describe('row menu — send back', () => {
    async function openRowMenu(
      wrapper: Awaited<ReturnType<typeof mountList>>,
      tab: string,
      legalName: string,
    ) {
      await wrapper.find(`[data-testid="tab-${tab}"]`).trigger('click')
      const row = rowsOf(wrapper).find((candidate) => candidate.text().includes(legalName))
      if (!row) throw new Error(`No row for ${legalName}`)
      await row.element.parentElement!.parentElement!.querySelector<HTMLElement>('[data-testid="row-menu-trigger"]')!.click()
      await flushPromises()
    }

    it('offers Send back only on a NeedsReview row, with an optional note', async () => {
      const sendBackSpy = vi.spyOn(onboardingDataSource, 'sendBack')
      const wrapper = await mountList()
      await openRowMenu(wrapper, 'needsAction', 'Acme Logistics B.V.')

      expect(wrapper.find('[data-testid="row-menu-send-back"]').exists()).toBe(true)

      await wrapper.find('[data-testid="row-menu-send-back"]').trigger('click')
      expect(wrapper.get('[data-testid="row-modal-reason"]').element.closest('label')?.textContent).toContain('(optional)')
      expect(
        (wrapper.find('[data-testid="row-modal-confirm"]').element as HTMLButtonElement).disabled,
      ).toBe(false)

      await wrapper.find('[data-testid="row-modal-reason"]').setValue('   ')
      await wrapper.find('[data-testid="row-modal-confirm"]').trigger('click')
      await flushPromises()

      await wrapper.find('[data-testid="tab-open"]').trigger('click')
      const sentBackRow = rowsOf(wrapper).find((candidate) => candidate.text().includes('Acme Logistics B.V.'))
      expect(sentBackRow).toBeDefined()
      expect(sentBackRow!.text()).toContain('Sent back')
      expect(sendBackSpy).toHaveBeenCalledWith(expect.any(String), undefined)
    })

    it('withholds Send back from a non-NeedsReview row', async () => {
      const wrapper = await mountList()
      await openRowMenu(wrapper, 'open', '港口物流 Harbourside NV')

      expect(wrapper.find('[data-testid="row-menu-send-back"]').exists()).toBe(false)
    })

    // A rejected identifier cannot be edited by the applicant, so a send-back
    // would ask for a fix no screen allows: Decline is the path.
    it('withholds Send back from a NeedsReview row with a rejected identifier', async () => {
      await onboardingDataSource.rejectIdentifier(
        '11111111-1111-1111-1111-111111111111',
        'aaaa1111-0000-0000-0000-000000000001',
        'Not the registered number',
      )
      const wrapper = await mountList()
      await openRowMenu(wrapper, 'needsAction', 'Acme Logistics B.V.')

      expect(wrapper.find('[data-testid="row-menu-send-back"]').exists()).toBe(false)
    })
  })

  describe('bulk Archive and Delete', () => {
    // The archivable rows are the ones under review, not the closed ones —
    // bulk Archive is a bulk soft reject.
    it('bulk-archives exactly the selected rows, reporting per-row outcomes', async () => {
      const wrapper = await mountList()
      await wrapper.find('[data-testid="tab-needsAction"]').trigger('click')
      const rows = rowsOf(wrapper)
      const checkboxes = rows.map(rowSelectCheckbox)
      for (const checkbox of checkboxes) {
        checkbox.dispatchEvent(new Event('change'))
      }
      await flushPromises()

      await wrapper.find('[data-testid="bulk-archive"]').trigger('click')
      await flushPromises()

      const results = wrapper.findAll('[data-testid^="bulk-archive-result-"]')
      expect(results.length).toBe(checkboxes.length)
      expect(results.every((result) => result.text().includes('Archived'))).toBe(true)
    })

    it("confirms bulk Delete separately, worded as permanent, and deletes only what's legal", async () => {
      const wrapper = await mountList()
      await wrapper.find('[data-testid="tab-archived"]').trigger('click')
      selectRowByName(wrapper, 'Frostgate Terminals BV')
      selectRowByName(wrapper, 'Ghost Carrier Ltd')
      await flushPromises()

      await wrapper.find('[data-testid="bulk-delete"]').trigger('click')
      const modalText = wrapper.text()
      expect(modalText).toContain('permanently')

      await wrapper.find('[data-testid="bulk-delete-modal-confirm"]').trigger('click')
      await flushPromises()

      const results = wrapper.findAll('[data-testid^="bulk-delete-result-"]')
      expect(results).toHaveLength(2)
      expect(results.some((result) => result.text().includes('Deleted'))).toBe(true)
      expect(results.some((result) => result.text().includes('failed'))).toBe(true)
      expect(wrapper.text()).not.toContain('Frostgate Terminals BV')
      expect(wrapper.text()).toContain('Ghost Carrier Ltd')
    })

    it('names a bulk-archive row\'s unreachable or timed-out backend in the reader\'s language', async () => {
      const archiveSpy = vi
        .spyOn(onboardingDataSource, 'archive')
        .mockRejectedValueOnce(new ApiError(502, UNREACHABLE_DETAIL, 'upstream-unreachable'))
        .mockRejectedValueOnce(new UpstreamTimeoutError(TIMEOUT_DETAIL))
      const wrapper = await mountList()
      await wrapper.find('[data-testid="tab-needsAction"]').trigger('click')
      for (const checkbox of rowsOf(wrapper).map(rowSelectCheckbox).slice(0, 2)) {
        checkbox.dispatchEvent(new Event('change'))
      }
      await flushPromises()

      await wrapper.find('[data-testid="bulk-archive"]').trigger('click')
      await flushPromises()

      const [[unreachableId], [timedOutId]] = archiveSpy.mock.calls
      i18n.global.locale.value = 'nl-NL'
      await flushPromises()
      const unreachable = wrapper.get(`[data-testid="bulk-archive-result-${unreachableId}"]`).text()
      expect(unreachable).toContain(UNREACHABLE_NL)
      expect(unreachable).not.toContain(UNREACHABLE_DETAIL)

      i18n.global.locale.value = 'en-GB'
      await flushPromises()
      const timedOut = wrapper.get(`[data-testid="bulk-archive-result-${timedOutId}"]`).text()
      expect(timedOut).toContain(TIMEOUT_EN)
      expect(timedOut).not.toContain(TIMEOUT_DETAIL)
    })

    it('names a bulk-delete row\'s unreachable or timed-out backend in the reader\'s language', async () => {
      const deleteSpy = vi
        .spyOn(onboardingDataSource, 'deleteRequest')
        .mockRejectedValueOnce(new ApiError(502, UNREACHABLE_DETAIL, 'upstream-unreachable'))
        .mockRejectedValueOnce(new UpstreamTimeoutError(TIMEOUT_DETAIL))
      const wrapper = await mountList()
      await wrapper.find('[data-testid="tab-archived"]').trigger('click')
      selectRowByName(wrapper, 'Frostgate Terminals BV')
      selectRowByName(wrapper, 'Ghost Carrier Ltd')
      await flushPromises()

      await wrapper.find('[data-testid="bulk-delete"]').trigger('click')
      await wrapper.find('[data-testid="bulk-delete-modal-confirm"]').trigger('click')
      await flushPromises()

      const [[unreachableId], [timedOutId]] = deleteSpy.mock.calls
      i18n.global.locale.value = 'nl-NL'
      await flushPromises()
      const unreachable = wrapper.get(`[data-testid="bulk-delete-result-${unreachableId}"]`).text()
      expect(unreachable).toContain(UNREACHABLE_NL)
      expect(unreachable).not.toContain(UNREACHABLE_DETAIL)

      i18n.global.locale.value = 'en-GB'
      await flushPromises()
      const timedOut = wrapper.get(`[data-testid="bulk-delete-result-${timedOutId}"]`).text()
      expect(timedOut).toContain(TIMEOUT_EN)
      expect(timedOut).not.toContain(TIMEOUT_DETAIL)
    })

    it('cancels the bulk Delete confirm without deleting anything', async () => {
      const wrapper = await mountList()
      await wrapper.find('[data-testid="tab-archived"]').trigger('click')
      selectRowByName(wrapper, 'Frostgate Terminals BV')
      await flushPromises()

      await wrapper.find('[data-testid="bulk-delete"]').trigger('click')
      await wrapper.find('[data-testid="bulk-delete-modal-cancel"]').trigger('click')

      expect(wrapper.text()).toContain('Frostgate Terminals BV')
    })

    // dismissable-mask (index.mjs onMaskMouseDown/onMaskMouseUp): PrimeVue judges
    // by where the mousedown originated, not by a plain `click`.
    it('closes the bulk Delete confirm on a click on the mask itself', async () => {
      const wrapper = await mountList()
      await wrapper.find('[data-testid="tab-archived"]').trigger('click')
      selectRowByName(wrapper, 'Frostgate Terminals BV')
      await flushPromises()

      await wrapper.find('[data-testid="bulk-delete"]').trigger('click')
      // The Dialog binds its mask mousedown/mouseup listeners only after its open
      // transition's double requestAnimationFrame, and unmounts only after the
      // leave transition's — both slower than any fixed sleep under a loaded
      // parallel run. So press the mask until the dialog is gone; nothing but
      // the mask press can close it.
      await vi.waitFor(async () => {
        const mask = wrapper.find('[data-testid="bulk-delete-modal-mask"]')
        if (mask.exists()) {
          mask.element.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
          mask.element.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
        }
        await flushPromises()
        expect(wrapper.find('[data-testid="bulk-delete-modal"]').exists()).toBe(false)
      })
      expect(wrapper.text()).toContain('Frostgate Terminals BV')
    })
  })

  // The bulk bar is a floating dark pill. jsdom has no layout, so "stays in view on scroll" and "centres on the
  // content pane" are pinned through their structural cause: a sticky, self-centring element inside the view's own
  // flow (the pane), never teleported to <body> and never `fixed` to the viewport.
  describe('bulk toolbar pill', () => {
    const bar = (wrapper: Awaited<ReturnType<typeof mountList>>) =>
      wrapper.find('[data-testid="bulk-action-bar"]')

    it('is absent with no row selected and a dark pill once a row is selected', async () => {
      const wrapper = await mountList()
      await wrapper.find('[data-testid="tab-needsAction"]').trigger('click')
      expect(bar(wrapper).exists()).toBe(false)

      selectRowByName(wrapper, 'Acme Logistics B.V.')
      await flushPromises()

      expect(bar(wrapper).classes()).toEqual(expect.arrayContaining(['bg-sidebar', 'rounded-card']))
    })

    it('stays inside the content pane, sticky and centred on the pane rather than the viewport', async () => {
      const wrapper = await mountList()
      await wrapper.find('[data-testid="tab-needsAction"]').trigger('click')
      selectRowByName(wrapper, 'Acme Logistics B.V.')
      await flushPromises()

      const classes = bar(wrapper).classes()
      expect(classes).toEqual(expect.arrayContaining(['sticky', 'mx-auto', 'w-fit']))
      expect(classes).not.toContain('fixed')
      expect(wrapper.element.contains(bar(wrapper).element)).toBe(true)
    })

    it('follows M to the new tab after a tab change', async () => {
      const wrapper = await mountList()
      await wrapper.find('[data-testid="tab-needsAction"]').trigger('click')
      selectRowByName(wrapper, 'Acme Logistics B.V.')
      await flushPromises()
      const needsActionRows = rowsOf(wrapper).length
      expect(wrapper.find('[data-testid="bulk-selection-count"]').text()).toBe(`1 of ${needsActionRows} selected`)

      await wrapper.find('[data-testid="tab-recentlyClosed"]').trigger('click')
      await flushPromises()
      selectRowByName(wrapper, 'Rotterdam Freight Union B.V.')
      await flushPromises()

      const closedRows = rowsOf(wrapper).length
      expect(closedRows).not.toBe(needsActionRows)
      expect(wrapper.find('[data-testid="bulk-selection-count"]').text()).toBe(`1 of ${closedRows} selected`)
    })

    it('follows M to the narrowed rows after a search change', async () => {
      const wrapper = await mountList()
      await wrapper.find('[data-testid="tab-recentlyClosed"]').trigger('click')
      selectRowByName(wrapper, 'Rotterdam Freight Union B.V.')
      await flushPromises()
      const visibleBefore = rowsOf(wrapper).length
      expect(wrapper.find('[data-testid="bulk-selection-count"]').text()).toBe(`1 of ${visibleBefore} selected`)

      await wrapper.find('[data-testid="search-input"]').setValue('Rotterdam')
      await flushPromises()

      const visibleAfter = rowsOf(wrapper).length
      expect(visibleAfter).toBeLessThan(visibleBefore)
      expect(wrapper.find('[data-testid="bulk-selection-count"]').text()).toBe(`1 of ${visibleAfter} selected`)
    })

    it('clears the selection and hides the bar from the X', async () => {
      const wrapper = await mountList()
      await wrapper.find('[data-testid="tab-needsAction"]').trigger('click')
      selectRowByName(wrapper, 'Acme Logistics B.V.')
      await flushPromises()

      await wrapper.find('[data-testid="bulk-clear-selection"]').trigger('click')

      expect(bar(wrapper).exists()).toBe(false)
      const checked = wrapper
        .findAll<HTMLInputElement>('[data-testid="row-select"]')
        .filter((checkbox) => checkbox.element.checked)
      expect(checked).toHaveLength(0)
    })

    it('dims an ineligible action, keeping its title and screen-reader hint', async () => {
      const wrapper = await mountList()
      await wrapper.find('[data-testid="tab-archived"]').trigger('click')
      selectRowByName(wrapper, 'Frostgate Terminals BV')
      selectRowByName(wrapper, 'Ghost Carrier Ltd')
      await flushPromises()

      const reminder = wrapper.find('[data-testid="bulk-send-reminder"]')
      expect((reminder.element as HTMLButtonElement).disabled).toBe(true)
      expect(reminder.classes()).toContain('disabled:opacity-40')
      expect(reminder.attributes('title')).toBe('None of the selected requests can be sent a reminder')
      expect(document.getElementById(reminder.attributes('aria-describedby')!)?.classList).toContain('sr-only')

      const del = wrapper.find('[data-testid="bulk-delete"]')
      expect((del.element as HTMLButtonElement).disabled).toBe(false)
    })
  })

  // The bulk buttons grey out when nothing selected is legal for that action.
  // Selection stays possible on every row — `row-select` is never `:disabled`
  // — and only the action bar's own buttons gate on legality.
  describe('bulk action button legality', () => {
    const isDisabled = (wrapper: Awaited<ReturnType<typeof mountList>>, testid: string) =>
      (wrapper.find(`[data-testid="${testid}"]`).element as HTMLButtonElement).disabled

    it('disables bulk Send reminder while every selected row is ineligible for it, but not the row checkboxes', async () => {
      const wrapper = await mountList()
      await wrapper.find('[data-testid="tab-archived"]').trigger('click')
      // Frostgate is deletable (its status IS Archived); Ghost Carrier only aged
      // into the tab, so it is neither deletable nor archivable. Neither is
      // reminder-eligible, and neither is under review, so bulk Archive is out.
      selectRowByName(wrapper, 'Frostgate Terminals BV')
      selectRowByName(wrapper, 'Ghost Carrier Ltd')
      await flushPromises()

      expect(isDisabled(wrapper, 'bulk-send-reminder')).toBe(true)
      expect(isDisabled(wrapper, 'bulk-archive')).toBe(true)
      // Legal for its own action, so delete stays enabled.
      expect(isDisabled(wrapper, 'bulk-delete')).toBe(false)

      // Selection itself is never restricted: every row-select checkbox on
      // screen stays enabled and checkable.
      const checkboxes = wrapper.findAll<HTMLInputElement>('[data-testid="row-select"]')
      expect(checkboxes.length).toBeGreaterThan(0)
      for (const checkbox of checkboxes) {
        expect(checkbox.attributes('disabled')).toBeUndefined()
      }
    })

    // A disabled bulk button explains ITSELF via `title` and
    // `aria-describedby` — for pointer and screen-reader users respectively
    // — phrased about the SELECTION ("None of the selected requests can be
    // archived"), not about the button, so it stays true regardless of which
    // action is disabled.
    it('explains a disabled bulk button via title and aria-describedby, phrased about the selection', async () => {
      const wrapper = await mountList()
      await wrapper.find('[data-testid="tab-archived"]').trigger('click')
      // Neither row is reminder-eligible (both closed, never open).
      selectRowByName(wrapper, 'Frostgate Terminals BV')
      selectRowByName(wrapper, 'Ghost Carrier Ltd')
      await flushPromises()

      const reminderButton = wrapper.find('[data-testid="bulk-send-reminder"]')
      expect((reminderButton.element as HTMLButtonElement).disabled).toBe(true)
      expect(reminderButton.attributes('title')).toBe(
        'None of the selected requests can be sent a reminder',
      )
      const describedById = reminderButton.attributes('aria-describedby')
      expect(describedById).toBeTruthy()
      const hint = document.getElementById(describedById!)
      expect(hint?.textContent).toBe('None of the selected requests can be sent a reminder')

      // Legal for its own action, so delete carries no explanation at all.
      expect(wrapper.find('[data-testid="bulk-delete"]').attributes('title')).toBeUndefined()
      expect(wrapper.find('[data-testid="bulk-delete"]').attributes('aria-describedby')).toBeUndefined()
    })

    it('drops the explanation once the selection makes the action eligible', async () => {
      const wrapper = await mountList()
      await wrapper.find('[data-testid="tab-open"]').trigger('click')
      // Reminder-eligible and archivable (COMP-684/COMP-775: Archive is legal
      // on every open state, so the two now coincide) but not deletable — so
      // bulk-delete still carries the explanation, reminder and archive do not.
      selectRowByName(wrapper, '港口物流 Harbourside NV')
      await flushPromises()

      expect(wrapper.find('[data-testid="bulk-send-reminder"]').attributes('title')).toBeUndefined()
      expect(wrapper.find('[data-testid="bulk-send-reminder"]').attributes('aria-describedby')).toBeUndefined()
      expect(wrapper.find('[data-testid="bulk-archive"]').attributes('title')).toBeUndefined()
      expect(wrapper.find('[data-testid="bulk-archive"]').attributes('aria-describedby')).toBeUndefined()
      expect(wrapper.find('[data-testid="bulk-delete"]').attributes('title')).toBe(
        'None of the selected requests can be deleted',
      )
      // Resolve delete's own hint too, not just reminder's — the two
      // buttons render their explanation independently, so proving the id/text
      // pairing on one says nothing about the other.
      const deleteDescribedById = wrapper.find('[data-testid="bulk-delete"]').attributes('aria-describedby')
      expect(deleteDescribedById).toBeTruthy()
      expect(document.getElementById(deleteDescribedById!)?.textContent).toBe(
        'None of the selected requests can be deleted',
      )
    })

    it('enables bulk Send reminder once one selected row is eligible for it', async () => {
      const wrapper = await mountList()
      await wrapper.find('[data-testid="tab-open"]').trigger('click')
      // The Sent-back row is live and not archived — reminder-eligible and, per
      // the widened Archive rule (COMP-684/COMP-775), archivable too, but not
      // deletable.
      selectRowByName(wrapper, '港口物流 Harbourside NV')
      await flushPromises()

      expect(isDisabled(wrapper, 'bulk-send-reminder')).toBe(false)
      expect(isDisabled(wrapper, 'bulk-archive')).toBe(false)
      expect(isDisabled(wrapper, 'bulk-delete')).toBe(true)
    })

    // Delete stays apart from Archive in the queue as well as in the
    // lifecycle: Archive is legal on every open state (COMP-684/COMP-775),
    // Delete only on one already Archived — so no single tab can enable both.
    it('enables bulk Archive/Delete independently as their own eligible row joins the selection', async () => {
      const wrapper = await mountList()
      await wrapper.find('[data-testid="tab-archived"]').trigger('click')

      selectRowByName(wrapper, 'Ghost Carrier Ltd')
      await flushPromises()
      expect(isDisabled(wrapper, 'bulk-archive')).toBe(true)
      expect(isDisabled(wrapper, 'bulk-delete')).toBe(true)

      selectRowByName(wrapper, 'Frostgate Terminals BV')
      await flushPromises()
      expect(isDisabled(wrapper, 'bulk-archive')).toBe(true)
      expect(isDisabled(wrapper, 'bulk-delete')).toBe(false)

      await wrapper.find('[data-testid="tab-needsAction"]').trigger('click')
      selectRowByName(wrapper, 'Acme Logistics B.V.')
      await flushPromises()
      expect(isDisabled(wrapper, 'bulk-archive')).toBe(false)
    })

    it('still selects every visible row via select-all, with the same per-action legality gating', async () => {
      const wrapper = await mountList()
      await wrapper.find('[data-testid="tab-needsAction"]').trigger('click')

      await wrapper.find('[data-testid="select-all-rows"]').trigger('change')
      await flushPromises()

      // Needs-action rows are all NeedsReview: reminder-eligible and archivable
      // — but never deletable, archiving being the first of the two confirmed
      // steps a delete requires.
      expect(isDisabled(wrapper, 'bulk-send-reminder')).toBe(false)
      expect(isDisabled(wrapper, 'bulk-archive')).toBe(false)
      expect(isDisabled(wrapper, 'bulk-delete')).toBe(true)
    })

    it('still reports one outcome line per row for a mixed-legality bulk action', async () => {
      const wrapper = await mountList()
      await wrapper.find('[data-testid="tab-archived"]').trigger('click')
      selectRowByName(wrapper, 'Frostgate Terminals BV')
      selectRowByName(wrapper, 'Ghost Carrier Ltd')
      await flushPromises()

      await wrapper.find('[data-testid="bulk-delete"]').trigger('click')
      await wrapper.find('[data-testid="bulk-delete-modal-confirm"]').trigger('click')
      await flushPromises()

      const results = wrapper.findAll('[data-testid^="bulk-delete-result-"]')
      expect(results).toHaveLength(2)
    })
  })

  // Selection is pruned to whatever is currently visible whenever
  // the tab or the search narrows/changes it — a bulk
  // action can never reach a row that has scrolled out of view.
  describe('selection pruning on tab/search change', () => {
    it('drops the selection when a tab switch takes every selected row off screen', async () => {
      const wrapper = await mountList()
      await wrapper.find('[data-testid="tab-needsAction"]').trigger('click')
      selectRowByName(wrapper, 'Acme Logistics B.V.')
      await flushPromises()
      expect(wrapper.find('[data-testid="bulk-action-bar"]').exists()).toBe(true)

      await wrapper.find('[data-testid="tab-open"]').trigger('click')
      await flushPromises()

      // Acme is not on the Open tab — the whole selection is gone with it.
      expect(wrapper.find('[data-testid="bulk-action-bar"]').exists()).toBe(false)
    })

    it('narrows the selection to the intersection when a search drops some rows but keeps others', async () => {
      const wrapper = await mountList()
      await wrapper.find('[data-testid="tab-recentlyClosed"]').trigger('click')
      // Rotterdam and Withdrawn Ventures are both in Recently closed —
      // searching for Rotterdam keeps only Rotterdam.
      selectRowByName(wrapper, 'Rotterdam Freight Union B.V.')
      selectRowByName(wrapper, 'Withdrawn Ventures B.V.')
      await flushPromises()
      const visibleBefore = rowsOf(wrapper).length
      expect(wrapper.find('[data-testid="bulk-selection-count"]').text()).toBe(`2 of ${visibleBefore} selected`)

      await wrapper.find('[data-testid="search-input"]').setValue('Rotterdam')
      await flushPromises()

      // Rotterdam survives; the count drops to 1, it never clears
      // to 0 (an id that stays visible survives the prune — intersection,
      // not a full clear).
      expect(wrapper.find('[data-testid="bulk-selection-count"]').text()).toBe(
        `1 of ${rowsOf(wrapper).length} selected`,
      )
      expect(wrapper.text()).toContain('Rotterdam Freight Union B.V.')
    })

    it('drops the selection when a search narrows the rows past every selected one', async () => {
      const wrapper = await mountList()
      await wrapper.find('[data-testid="tab-needsAction"]').trigger('click')
      selectRowByName(wrapper, 'Acme Logistics B.V.')
      await flushPromises()
      expect(wrapper.find('[data-testid="bulk-action-bar"]').exists()).toBe(true)

      await wrapper.find('[data-testid="search-input"]').setValue('Nordwind')
      await flushPromises()

      expect(wrapper.find('[data-testid="bulk-action-bar"]').exists()).toBe(false)
    })

    it('never lets a bulk action reach an id pruned off screen by a filter change', async () => {
      const wrapper = await mountList()
      await wrapper.find('[data-testid="tab-archived"]').trigger('click')
      // Frostgate is deletable (explicitly archived); Ghost Carrier is not
      // (auto-archived by age, no archivedAt) — both are selectable rows in
      // the Archived tab, which is what makes this a two-row selection.
      selectRowByName(wrapper, 'Frostgate Terminals BV')
      selectRowByName(wrapper, 'Ghost Carrier Ltd')
      await flushPromises()

      await wrapper.find('[data-testid="search-input"]').setValue('Frostgate')
      await flushPromises()

      const store = useOnboardingRequestsStore()
      const deleteBulkSpy = vi.spyOn(store, 'deleteBulk')

      await wrapper.find('[data-testid="bulk-delete"]').trigger('click')
      await wrapper.find('[data-testid="bulk-delete-modal-confirm"]').trigger('click')
      await flushPromises()

      // The narrowing pruned Ghost Carrier's id out of the selection — the
      // bulk action can only ever be invoked with the still-visible id.
      expect(deleteBulkSpy).toHaveBeenCalledTimes(1)
      expect(deleteBulkSpy).toHaveBeenCalledWith(['77777777-7777-7777-7777-777777777777'])
    })

    it('never lets a bulk action reach an off-screen id even before the pruning watcher has flushed', async () => {
      const sendReminderSpy = vi.spyOn(onboardingDataSource, 'sendReminder').mockResolvedValue()
      const wrapper = await mountList()
      await wrapper.find('[data-testid="tab-needsAction"]').trigger('click')
      selectRowByName(wrapper, 'Acme Logistics B.V.')
      selectRowByName(wrapper, 'Nordwind Fracht GmbH')
      await flushPromises()

      // Narrow the search to a term matching only Nordwind, then click
      // Send reminder in the very same synchronous DOM-event dispatch — no
      // `await` in between, unlike every other case in this file. Send
      // reminder has no confirm modal, so nothing else forces a tick to
      // pass first. `searchText`'s v-model listener and the `rows`/
      // `selectedRequests` computeds it feeds are synchronous, but the
      // pruning watcher on `visibleRequestIds` only runs on the
      // next microtask flush — so at the moment the click handler reads
      // its id list, `selectedIds` still names Acme (pruning hasn't run)
      // while `selectedRequests` already excludes it (the computed has).
      const searchInput = wrapper.find<HTMLInputElement>('[data-testid="search-input"]').element
      searchInput.value = 'Nordwind'
      searchInput.dispatchEvent(new Event('input'))
      // Proves the precondition this case depends on, rather than assuming it:
      // at this exact synchronous point the button is genuinely NOT disabled,
      // so a real user click would reach the handler too — `trigger('click')`
      // would prove the same thing, but its returned promise flushes the
      // microtask queue on `await`, which would let the pruning
      // watcher run before the click and defeat the whole race this test sets up.
      expect(
        wrapper.find('[data-testid="bulk-send-reminder"]').attributes('disabled'),
      ).toBeUndefined()
      wrapper.find('[data-testid="bulk-send-reminder"]').element.dispatchEvent(new Event('click'))
      await flushPromises()

      expect(sendReminderSpy).toHaveBeenCalledTimes(1)
      expect(sendReminderSpy).toHaveBeenCalledWith('22222222-2222-2222-2222-222222222222')
    })
  })

  describe('search', () => {
    // The tabs already partition the queue by lifecycle stage, so search is
    // the only in-tab narrowing — there is deliberately no status filter.
    it('offers no status filter on top of the tabs', async () => {
      const wrapper = await mountList()

      expect(wrapper.find('[data-testid="status-filter"]').exists()).toBe(false)
    })

    it('narrows the active tab by free-text search on the organisation name, leaving every tab count untouched', async () => {
      const wrapper = await mountList()
      await wrapper.find('[data-testid="tab-open"]').trigger('click')
      const tabCounts = () => TAB_KEYS.map((tab) => wrapper.get(`[data-testid="tab-count-${tab}"]`).text())
      const countsBefore = tabCounts()

      await wrapper.find('[data-testid="search-input"]').setValue('Harbourside')

      const rows = rowsOf(wrapper)
      expect(rows).toHaveLength(1)
      expect(rows[0].text()).toContain('港口物流 Harbourside NV')
      // The counts are each tab's own size, not the search hit count.
      expect(tabCounts()).toEqual(countsBefore)
    })

    it('never matches a search term across tabs', async () => {
      const wrapper = await mountList()
      await wrapper.find('[data-testid="tab-needsAction"]').trigger('click')

      await wrapper.find('[data-testid="search-input"]').setValue('Harbourside')

      expect(rowsOf(wrapper)).toHaveLength(0)
      expect(wrapper.find('[data-testid="empty-state"]').exists()).toBe(true)
    })

    it('shows the filtered empty state when a search narrows a non-empty tab to nothing', async () => {
      const wrapper = await mountList()
      await wrapper.find('[data-testid="tab-open"]').trigger('click')

      await wrapper.find('[data-testid="search-input"]').setValue('no such organisation')

      expect(wrapper.find('[data-testid="empty-state"]').text()).toBe(
        'No requests match your search.',
      )
    })

    it('shows the tab\'s own empty state when the tab itself has no requests', async () => {
      vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockResolvedValueOnce([])
      const wrapper = await mountList()

      expect(wrapper.find('[data-testid="empty-state"]').text()).toBe(
        'Nothing needs action right now.',
      )
    })
  })

  describe('Status guide panel', () => {
    // StatusGuidePanel uses PrimeVue's Dialog, which teleports its content to
    // <body>, so it must be
    // queried on the real document rather than through `wrapper.find`, which
    // cannot see across a Teleport boundary.
    const panel = () => document.querySelector<HTMLElement>('[data-testid="status-guide-panel"]')

    // Dialog's enter/leave are real Vue <Transition>s that resolve via a
    // double requestAnimationFrame even with no CSS transition declared
    // (@vue/runtime-dom's nextFrame) — a 0ms setTimeout can resolve before
    // jsdom's rAF callbacks fire, so this needs a real macrotask delay, not
    // just a microtask flush. A single fixed-length delay raced the
    // transition under load (COMP-1016 gate flake: the delay elapsed before
    // both rAFs had, so `panel()` was still attached) — poll for the caller's
    // condition instead of trusting one fixed wait to always be long enough.
    // `Date` is faked in `beforeEach`, so the bound is an attempt count, not
    // wall-clock time.
    async function settle(isSettled?: () => boolean) {
      for (let attempt = 0; attempt < 20; attempt += 1) {
        await flushPromises()
        if (isSettled?.()) return
        await new Promise((resolve) => setTimeout(resolve, 25))
      }
      await flushPromises()
    }

    it('opens the guide listing every status, including Sent back, Cancelled and Archived', async () => {
      const wrapper = await mountList()
      expect(panel()).toBeNull()

      await wrapper.find('[data-testid="status-guide-open"]').trigger('click')
      await settle(() => panel() !== null)

      const text = panel()!.textContent!
      expect(text).toContain('Sent back')
      expect(text).toContain('Cancelled')
      expect(text).toContain('Archived')
      expect(text).toContain('Waiting')
      expect(text.toLowerCase()).toContain('milestone 2')
    })

    it('returns focus to the trigger button when the guide closes', async () => {
      const wrapper = await mountList()
      const trigger = wrapper.find('[data-testid="status-guide-open"]').element as HTMLElement

      trigger.focus()
      await wrapper.find('[data-testid="status-guide-open"]').trigger('click')
      await settle(() => panel() !== null)

      expect(panel()).not.toBeNull()
      expect(document.activeElement).not.toBe(trigger)
      expect(panel()!.contains(document.activeElement)).toBe(true)

      // PrimeVue's Escape handler matches on `event.code`, not `event.key` alone.
      document.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }),
      )
      await settle(() => panel() === null)

      expect(panel()).toBeNull()
      expect(document.activeElement).toBe(trigger)
    })

    it('returns focus to the trigger button when the guide is closed via its close button', async () => {
      const wrapper = await mountList()
      const trigger = wrapper.find('[data-testid="status-guide-open"]').element as HTMLElement

      trigger.focus()
      await wrapper.find('[data-testid="status-guide-open"]').trigger('click')
      await settle(() => panel() !== null)

      expect(panel()).not.toBeNull()
      expect(document.activeElement).not.toBe(trigger)
      expect(panel()!.contains(document.activeElement)).toBe(true)

      document.querySelector<HTMLElement>('[data-testid="status-guide-close"]')!.click()
      await settle(() => panel() === null)

      expect(panel()).toBeNull()
      expect(document.activeElement).toBe(trigger)
    })
  })

  // 2026-08-31 admin-portal drop: row actions succeed silently today — a
  // confirmation toast names what happened and which request, alongside the
  // already-existing (and unchanged) row-action-error banner on failure.
  describe('row-action confirmation toasts (2026-08-31 admin-portal drop)', () => {
    // useToasts's queue is module-level, shared with every mounted view — drain it
    // between tests so one test's confirmation never leaks into the next.
    beforeEach(() => {
      const { toasts, dismiss } = useToasts()
      ;[...toasts].forEach((toast) => dismiss(toast.id))
    })

    async function openRowMenu(
      wrapper: Awaited<ReturnType<typeof mountList>>,
      tab: string,
      legalName: string,
    ) {
      await wrapper.find(`[data-testid="tab-${tab}"]`).trigger('click')
      const row = rowsOf(wrapper).find((candidate) => candidate.text().includes(legalName))
      if (!row) throw new Error(`No row for ${legalName}`)
      await row.element.parentElement!.parentElement!.querySelector<HTMLElement>('[data-testid="row-menu-trigger"]')!.click()
      await flushPromises()
    }

    it('confirms a flag, naming the action and the request', async () => {
      const wrapper = await mountList()
      await openRowMenu(wrapper, 'open', '港口物流 Harbourside NV')
      await wrapper.find('[data-testid="row-menu-flag"]').trigger('click')
      await wrapper.find('[data-testid="row-modal-reason"]').setValue('Needs a second look')
      await wrapper.find('[data-testid="row-modal-confirm"]').trigger('click')
      await flushPromises()

      const toast = wrapper.find('[role="status"]')
      expect(toast.exists()).toBe(true)
      expect(toast.text()).toContain('港口物流 Harbourside NV')
    })

    it('confirms Send reminder', async () => {
      const wrapper = await mountList()
      await openRowMenu(wrapper, 'open', '港口物流 Harbourside NV')
      await wrapper.find('[data-testid="row-menu-remind"]').trigger('click')
      await wrapper.find('[data-testid="row-modal-confirm"]').trigger('click')
      await flushPromises()

      expect(wrapper.find('[role="status"]').text()).toContain('港口物流 Harbourside NV')
    })

    it('confirms Archive — naming the request that is no longer on this tab', async () => {
      const wrapper = await mountList()
      await openRowMenu(wrapper, 'needsAction', 'Acme Logistics B.V.')
      await wrapper.find('[data-testid="row-menu-archive"]').trigger('click')
      await wrapper.find('[data-testid="row-modal-confirm"]').trigger('click')
      await flushPromises()

      expect(wrapper.find('[role="status"]').text()).toContain('Acme Logistics B.V.')
      expect(rowsOf(wrapper).some((row) => row.text().includes('Acme Logistics B.V.'))).toBe(false)
    })

    it('confirms Delete — naming the request that is gone from the list', async () => {
      const wrapper = await mountList()
      await openRowMenu(wrapper, 'archived', 'Frostgate Terminals BV')
      await wrapper.find('[data-testid="row-menu-delete"]').trigger('click')
      await wrapper.find('[data-testid="row-modal-confirm"]').trigger('click')
      await flushPromises()

      expect(wrapper.find('[role="status"]').text()).toContain('Frostgate Terminals BV')
      expect(rowsOf(wrapper).some((row) => row.text().includes('Frostgate Terminals BV'))).toBe(false)
    })

    it('confirms Send back', async () => {
      const wrapper = await mountList()
      await openRowMenu(wrapper, 'needsAction', 'Acme Logistics B.V.')
      await wrapper.find('[data-testid="row-menu-send-back"]').trigger('click')
      await wrapper.find('[data-testid="row-modal-reason"]').setValue('Please add your KvK extract')
      await wrapper.find('[data-testid="row-modal-confirm"]').trigger('click')
      await flushPromises()

      expect(wrapper.find('[role="status"]').text()).toContain('Acme Logistics B.V.')
    })

    it('confirms an unflag', async () => {
      const wrapper = await mountList()
      await openRowMenu(wrapper, 'open', '港口物流 Harbourside NV')
      await wrapper.find('[data-testid="row-menu-flag"]').trigger('click')
      await wrapper.find('[data-testid="row-modal-reason"]').setValue('Needs a second look')
      await wrapper.find('[data-testid="row-modal-confirm"]').trigger('click')
      await flushPromises()

      await openRowMenu(wrapper, 'open', '港口物流 Harbourside NV')
      await wrapper.find('[data-testid="row-menu-unflag"]').trigger('click')
      await wrapper.find('[data-testid="row-modal-confirm"]').trigger('click')
      await flushPromises()

      expect(wrapper.find('[role="status"]').text()).toContain('港口物流 Harbourside NV')
    })

    it('shows no success toast, only the existing error banner, when the action fails', async () => {
      const wrapper = await mountList()
      await openRowMenu(wrapper, 'archived', 'Frostgate Terminals BV')
      await wrapper.find('[data-testid="row-menu-delete"]').trigger('click')

      vi.spyOn(onboardingDataSource, 'deleteRequest').mockRejectedValueOnce(
        new ConflictError('boom', [], 'marker-not-applicable'),
      )
      await wrapper.find('[data-testid="row-modal-confirm"]').trigger('click')
      await flushPromises()

      expect(wrapper.find('[data-testid="row-action-error"]').exists()).toBe(true)
      // The persistent live region (role="status") always renders; a toast is
      // only present as content within it, so absence is proven by the lack
      // of a toast dismiss control, not by the region itself.
      expect(wrapper.find('[data-testid="toast-dismiss"]').exists()).toBe(false)
    })
  })

  // 2026-08-31 admin-portal drop: the design-system Checkbox and the
  // search pill, layered on top of the selection behaviour
  // proved above rather than duplicating it.
  describe('design-system controls (2026-08-31 admin-portal drop)', () => {
    it('renders select-all and per-row checkboxes as the shared Checkbox component', async () => {
      const wrapper = await mountList()

      const selectAll = wrapper.find('[data-testid="select-all-rows"]')
      expect(selectAll.attributes('type')).toBe('checkbox')
      expect(selectAll.classes()).toEqual(expect.arrayContaining(['h-[17px]', 'w-[17px]', 'rounded-mark']))

      const rowCheckbox = wrapper.find('[data-testid="row-select"]')
      expect(rowCheckbox.attributes('type')).toBe('checkbox')
      expect(rowCheckbox.classes()).toEqual(expect.arrayContaining(['h-[17px]', 'w-[17px]', 'rounded-mark']))
    })

    it('marks select-all indeterminate on a partial selection, and not on none/all', async () => {
      const wrapper = await mountList()
      await wrapper.find('[data-testid="tab-needsAction"]').trigger('click')

      const selectAllInput = () =>
        wrapper.find('[data-testid="select-all-rows"]').element as HTMLInputElement

      expect(selectAllInput().indeterminate).toBe(false)

      selectRowByName(wrapper, 'Acme Logistics B.V.')
      await flushPromises()
      expect(selectAllInput().indeterminate).toBe(true)

      await wrapper.find('[data-testid="select-all-rows"]').trigger('change')
      await flushPromises()
      expect(selectAllInput().indeterminate).toBe(false)
      expect(selectAllInput().checked).toBe(true)
    })

    it('renders the search field as a 200px/38px/10px-radius pill with an inline icon', async () => {
      const wrapper = await mountList()

      const searchInput = wrapper.find('[data-testid="search-input"]')
      expect(searchInput.classes()).toEqual(
        expect.arrayContaining(['h-[38px]', 'w-full', 'rounded-tile']),
      )
      expect(searchInput.element.parentElement?.className).toContain('w-[200px]')
      expect(searchInput.element.parentElement?.querySelector('svg')).not.toBeNull()
    })
  })

  describe('filtered to one import (?import=<taskId>)', () => {
    beforeEach(() => {
      localStorage.clear()
      useImportTask().reset()
    })

    afterEach(() => {
      useImportTask().reset()
      vi.restoreAllMocks()
    })

    it('shows exactly the requests the import created, across tabs, with their count', async () => {
      const wrapper = await mountFilteredBy(importTaskOf('SUCCEEDED'))

      const names = rowsOf(wrapper).map((row) => row.text())
      expect(names).toHaveLength(2)
      expect(names.some((name) => name.includes('Acme Logistics'))).toBe(true)
      expect(names.some((name) => name.includes('Frostgate Terminals'))).toBe(true)
      expect(wrapper.get('[data-testid="import-filter-notice"]').text()).toContain('Showing the 2 requests this import created.')
    })

    it('counts the requests shown, leaving out a created request that is no longer in the queue', async () => {
      const wrapper = await mountFilteredBy(importTaskOf('SUCCEEDED', [ACME, 'gone-1']))

      expect(rowsOf(wrapper)).toHaveLength(1)
      expect(rowsOf(wrapper)[0]!.text()).toContain('Acme Logistics')
      expect(wrapper.get('[data-testid="import-filter-notice"]').text()).toContain('Showing the 1 request this import created.')
    })

    it('keeps the free-text search working inside the filter', async () => {
      const wrapper = await mountFilteredBy(importTaskOf('SUCCEEDED'))

      await wrapper.get('[data-testid="search-input"]').setValue('Frostgate')

      expect(rowsOf(wrapper)).toHaveLength(1)
      expect(rowsOf(wrapper)[0]!.text()).toContain('Frostgate')
    })

    it('"Show all requests" clears the filter and leaves the remembered tab as it was', async () => {
      const store = useOnboardingRequestsStore()
      store.activeTab = 'open'
      const wrapper = await mountFilteredBy(importTaskOf('SUCCEEDED'))

      await wrapper.get('[data-testid="import-filter-clear"]').trigger('click')
      await flushPromises()

      expect(router.currentRoute.value.query.import).toBeUndefined()
      expect(wrapper.find('[data-testid="import-filter-notice"]').exists()).toBe(false)
      expect(store.activeTab).toBe('open')
      expect(rowsOf(wrapper)).toHaveLength(1)
      expect(rowsOf(wrapper)[0]!.text()).toContain('Harbourside NV')
      expect(wrapper.get('[data-testid="tab-open"]').attributes('aria-selected')).toBe('true')
    })

    it('picking a tab leaves the filter and shows that tab', async () => {
      const wrapper = await mountFilteredBy(importTaskOf('SUCCEEDED'))

      await wrapper.get('[data-testid="tab-open"]').trigger('click')
      await flushPromises()

      expect(router.currentRoute.value.query.import).toBeUndefined()
      expect(wrapper.find('[data-testid="import-filter-notice"]').exists()).toBe(false)
      expect(wrapper.get('[data-testid="tab-open"]').attributes('aria-selected')).toBe('true')
      expect(rowsOf(wrapper)).toHaveLength(1)
      expect(rowsOf(wrapper)[0]!.text()).toContain('Harbourside NV')
    })

    it('filters a list that is already on screen when the route gains ?import, reading the requests again', async () => {
      vi.spyOn(onboardingDataSource, 'listBackgroundTasks').mockResolvedValue([importTaskOf('SUCCEEDED')])
      const listRequests = vi.spyOn(onboardingDataSource, 'listOnboardingRequests')
      const wrapper = await mountList()
      const readsBefore = listRequests.mock.calls.length

      await router.push('/admin/requests?import=import-1')
      await flushPromises()

      expect(listRequests.mock.calls.length).toBeGreaterThan(readsBefore)
      const names = rowsOf(wrapper).map((row) => row.text())
      expect(names).toHaveLength(2)
      expect(names.some((name) => name.includes('Acme Logistics'))).toBe(true)
      expect(names.some((name) => name.includes('Frostgate Terminals'))).toBe(true)
      expect(wrapper.get('[data-testid="import-filter-notice"]').text()).toContain('Showing the 2 requests this import created.')
    })

    /** A `listOnboardingRequests` that answers only when the test says so. */
    function deferRequestsList() {
      const real = onboardingDataSource.listOnboardingRequests.bind(onboardingDataSource)
      let release: () => void = () => {}
      const gate = new Promise<void>((resolve) => {
        release = resolve
      })
      vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockImplementation(async () => {
        await gate
        return real()
      })
      return release
    }

    const noticeOf = (wrapper: Awaited<ReturnType<typeof mountList>>) =>
      wrapper.find('[data-testid="import-filter-notice"]').text()

    function expectLoadingOnly(wrapper: Awaited<ReturnType<typeof mountList>>) {
      expect(noticeOf(wrapper)).toContain('Loading requests…')
      expect(noticeOf(wrapper)).not.toContain('Showing the')
      expect(noticeOf(wrapper)).not.toContain('0 requests')
      expect(wrapper.find('[data-testid="empty-state"]').exists()).toBe(false)
    }

    it('shows a loading line, no count and no empty text, while the requests are still loading', async () => {
      const release = deferRequestsList()
      const wrapper = await mountFilteredBy(importTaskOf('SUCCEEDED'))

      expectLoadingOnly(wrapper)
      expect(rowsOf(wrapper)).toHaveLength(0)

      release()
      await flushPromises()
      expect(noticeOf(wrapper)).toContain('Showing the 2 requests this import created.')
    })

    it('goes from the loading line straight to the count, never through "0 requests"', async () => {
      const release = deferRequestsList()
      const wrapper = await mountFilteredBy(importTaskOf('SUCCEEDED'))
      const seen: string[] = [noticeOf(wrapper)]

      release()
      for (let tick = 0; tick < 12; tick++) {
        await nextTick()
        seen.push(noticeOf(wrapper))
      }
      await flushPromises()
      seen.push(noticeOf(wrapper))

      expect(seen.some((text) => text.includes('0 request'))).toBe(false)
      expect(seen.some((text) => text.includes('None of the requests'))).toBe(false)
      expect(seen[0]).toContain('Loading requests…')
      expect(seen[seen.length - 1]).toContain('Showing the 2 requests this import created.')
      expect(rowsOf(wrapper)).toHaveLength(2)
    })

    it('shows the loading line for the pill\'s link on a list that is already mounted', async () => {
      vi.spyOn(onboardingDataSource, 'listBackgroundTasks').mockResolvedValue([importTaskOf('SUCCEEDED')])
      const wrapper = await mountList()
      const release = deferRequestsList()

      await router.push('/admin/requests?import=import-1')
      await flushPromises()
      expectLoadingOnly(wrapper)

      release()
      await flushPromises()
      expect(noticeOf(wrapper)).toContain('Showing the 2 requests this import created.')
    })

    it('shows the loading line on a reload of the filtered URL even when the store was loaded before', async () => {
      useOnboardingRequestsStore().loaded = true
      const release = deferRequestsList()
      const wrapper = await mountFilteredBy(importTaskOf('SUCCEEDED'))

      expect(useOnboardingRequestsStore().loading).toBe(true)
      expect(noticeOf(wrapper)).toContain('Loading requests…')
      expect(noticeOf(wrapper)).not.toContain('Showing the')
      expect(wrapper.find('[data-testid="empty-state"]').exists()).toBe(false)

      release()
      await flushPromises()
      expect(noticeOf(wrapper)).toContain('Showing the 2 requests this import created.')
    })

    it('says none of the import\'s requests is left, not the remembered tab\'s or the search\'s empty state', async () => {
      const wrapper = await mountFilteredBy(importTaskOf('SUCCEEDED', ['gone-1']))

      expect(rowsOf(wrapper)).toHaveLength(0)
      const empty = wrapper.get('[data-testid="empty-state"]').text()
      expect(empty).toBe('None of the requests this import created is in the list any more.')
    })

    it('says no request matches when a search narrows the import\'s requests to none', async () => {
      const wrapper = await mountFilteredBy(importTaskOf('SUCCEEDED'))

      await wrapper.get('[data-testid="search-input"]').setValue('no such company')

      expect(rowsOf(wrapper)).toHaveLength(0)
      expect(wrapper.get('[data-testid="empty-state"]').text()).toBe('No requests match your search.')
    })

    it('keeps the remembered tab marked while the filter spans every tab', async () => {
      const store = useOnboardingRequestsStore()
      store.activeTab = 'open'
      const wrapper = await mountFilteredBy(importTaskOf('SUCCEEDED'))

      expect(wrapper.find('[data-testid="import-filter-notice"]').exists()).toBe(true)
      expect(wrapper.get('[data-testid="tab-open"]').attributes('aria-selected')).toBe('true')
      expect(wrapper.get('[data-testid="tab-needsAction"]').attributes('aria-selected')).toBe('false')
    })

    it.each([
      ['an unknown task id', () => importTaskOf('SUCCEEDED'), 'no-such-import'],
      ['a failed import', () => importTaskOf('FAILED'), 'import-1'],
      ['an import of unknown outcome', () => importTaskOf('FAILED_UNKNOWN'), 'import-1'],
    ])('shows the one-line notice and the normal list for %s', async (_name, make, id) => {
      const wrapper = await mountFilteredBy(make(), id)

      expect(wrapper.get('[data-testid="import-filter-notice"]').text()).toContain("This import's requests could not be found.")
      expect(rowsOf(wrapper)).toHaveLength(3)
      expect(wrapper.get('[data-testid="tab-needsAction"]').attributes('aria-selected')).toBe('true')
    })
  })
})
