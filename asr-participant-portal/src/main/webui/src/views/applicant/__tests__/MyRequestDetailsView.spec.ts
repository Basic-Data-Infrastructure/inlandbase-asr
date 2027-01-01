import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import { createPinia, setActivePinia } from 'pinia'
import PrimeVue from 'primevue/config'

import { routes } from '@/router'
import ServiceUnavailable from '@/components/ServiceUnavailable.vue'
import { i18n } from '@/i18n'
import { ApiError, UpstreamTimeoutError, onboardingDataSource } from '@/data'
import { resetMockOnboardingData, seedMockHolderDeclinedRequest } from '@/data/mock'
import { formatDate } from '@/lib/format'
import { expectContentColumn } from '@/__tests__/responsiveContract'
import { useMyRequestsStore } from '@/stores/myRequests'
import * as wire from '@/data/mock/wire'

const UNREACHABLE_DETAIL = 'The backend is unreachable'
const TIMEOUT_DETAIL = 'The backend did not answer in time'
const UNREACHABLE_NL = 'De server is op dit moment niet bereikbaar. Probeer het later opnieuw.'
const TIMEOUT_EN =
  'The server did not answer in time. Your action may still have been processed; check before you try again.'

// The mock fixtures pin one request per status at a known id. Submitted and
// UnderReview are one NeedsReview status, so both ids below carry it.
const IDS = {
  NeedsReviewA: '11111111-1111-1111-1111-111111111111',
  NeedsReviewB: '22222222-2222-2222-2222-222222222222',
  SentBack: '33333333-3333-3333-3333-333333333333',
  Approved: '44444444-4444-4444-4444-444444444444',
  Declined: '55555555-5555-5555-5555-555555555555',
  Cancelled: '66666666-6666-6666-6666-666666666666',
  Archived: '77777777-7777-7777-7777-777777777777',
} as const

let router: Router

// mountAt attaches to document.body (PrimeVue's Dialog teleports there, and a
// Teleport target needs a real body to teleport into); a test may call it
// more than once (e.g. to compare two requests), so every wrapper it produces
// is tracked here and unmounted in afterEach — leaving one attached leaks its
// document-level listeners (PrimeVue Dialog's Escape/focus handlers) into
// every later test in the file, per the pattern in StatusGuidePanel.spec.ts.
let mountedWrappers: VueWrapper[] = []

async function mountAt(id: string): Promise<VueWrapper> {
  router.push(`/my-requests/${id}`)
  await router.isReady()
  const wrapper = mount(
    { template: '<router-view />' },
    { global: { plugins: [router, i18n, createPinia(), PrimeVue] }, attachTo: document.body },
  )
  mountedWrappers.push(wrapper)
  await flushPromises()
  return wrapper
}

describe('MyRequestDetailsView (applicant status page)', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    resetMockOnboardingData()
    router = createRouter({ history: createMemoryHistory(), routes })
    i18n.global.locale.value = 'en-GB'
  })

  afterEach(() => {
    vi.restoreAllMocks()
    mountedWrappers.forEach((wrapper) => wrapper.unmount())
    mountedWrappers = []
    document.body.innerHTML = ''
  })

  it('never shows the previously viewed request while another one loads', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const store = useMyRequestsStore()
    await store.loadOne(IDS.NeedsReviewA)
    const previousName = store.current!.legalName!
    const fixtures = await onboardingDataSource.listMyOnboardingRequests()
    const other = fixtures.find((request) => request.id === IDS.Approved)!
    let resolve!: (value: typeof other) => void
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockReturnValue(
      new Promise((r) => (resolve = r)),
    )
    router.push(`/my-requests/${IDS.Approved}`)
    await router.isReady()
    const wrapper = mount(
      { template: '<router-view />' },
      { global: { plugins: [router, i18n, pinia, PrimeVue] }, attachTo: document.body },
    )
    mountedWrappers.push(wrapper)

    // First synchronous render: the load starts in setup, so A is already gone.
    expect(wrapper.text()).not.toContain(previousName)
    expect(wrapper.find('[data-testid="status-card"]').exists()).toBe(false)
    await flushPromises()
    expect(wrapper.text()).not.toContain(previousName)
    expect(wrapper.find('[data-testid="status-card"]').exists()).toBe(false)

    resolve(other)
    await flushPromises()
    expect(wrapper.text()).toContain(other.legalName!)
  })

  it('shows the Service unavailable component when the request load fails', async () => {
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockRejectedValueOnce(new Error('raw backend text'))

    const wrapper = await mountAt(IDS.NeedsReviewA)

    expect(wrapper.findComponent(ServiceUnavailable).exists()).toBe(true)
    expect(wrapper.text()).not.toContain('raw backend text')
  })


  it('Retry on Service unavailable loads the request again', async () => {
    const load = vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockRejectedValueOnce(new Error('boom'))
    const wrapper = await mountAt(IDS.NeedsReviewA)
    expect(wrapper.findComponent(ServiceUnavailable).exists()).toBe(true)
    expect(load).toHaveBeenCalledTimes(1)

    await wrapper.get('[data-testid="service-unavailable-retry"]').trigger('click')
    await flushPromises()

    expect(load).toHaveBeenCalledTimes(2)
    expect(wrapper.findComponent(ServiceUnavailable).exists()).toBe(false)
  })

  it('shows a status badge and Reference + Submitted meta', async () => {
    const wrapper = await mountAt(IDS.NeedsReviewA)

    expect(wrapper.find('[data-testid="meta-reference"]').text()).toContain('11111111')
    expect(wrapper.find('[data-testid="meta-submitted"]').exists()).toBe(true)
    // The badge renders the canonical status label.
    expect(wrapper.find('[data-testid="status-card"]').text()).toContain('Needs review')
  })

  it('keeps a NeedsReview request read-only: SentBack is the only editable status', async () => {
    const wrapper = await mountAt(IDS.NeedsReviewA)

    expect(wrapper.get('[data-testid="detail-organisation"]').find('input').exists()).toBe(false)
    expect(wrapper.get('[data-testid="detail-representative"]').find('input').exists()).toBe(false)
    expect(wrapper.get('[data-testid="detail-street"]').find('input').exists()).toBe(false)
    // The register id and the country an application was filed under are never editable.
    expect(wrapper.get('[data-testid="detail-identifier"]').find('input').exists()).toBe(false)
    expect(wrapper.get('[data-testid="detail-email"]').find('input').exists()).toBe(false)
    expect(wrapper.get('[data-testid="detail-country"]').find('input').exists()).toBe(false)
  })

  it.each([
    ['NeedsReviewA', 'We have received your application'],
    ['Approved', 'Good news — your application has been approved'],
    ['Declined', 'Your application was not approved'],
    // Archived is the admin's soft decline, so it reads as its own
    // "come back later" state rather than Declined's rejection or Cancelled's
    // withdrawal.
    ['Archived', 'Not proceeding this time'],
  ] as const)('renders the %s state with its headline', async (status, headline) => {
    const wrapper = await mountAt(IDS[status])

    expect(wrapper.get('[data-testid="status-headline"]').text()).toBe(headline)
  })

  it('tells an Archived applicant they may apply again, in its own words', async () => {
    const wrapper = await mountAt(IDS.Archived)

    const body = wrapper.get('[data-testid="status-body"]').text()
    expect(body).toContain('welcome to apply again')
    // Not the neighbouring terminal states' copy: Declined says the applicant
    // was not approved, Cancelled says the application was withdrawn. Both are
    // compared, since borrowing either one is the mistake this pins.
    const cancelled = await mountAt(IDS.Cancelled)
    const declined = await mountAt(IDS.Declined)
    expect(body).not.toBe(cancelled.get('[data-testid="status-body"]').text())
    expect(body).not.toBe(declined.get('[data-testid="status-body"]').text())
  })

  // COMP-788: the status body carries the named `text-body` token, not the
  // arbitrary `text-[14.5px]` literal swept off this file.
  it('renders the status body with text-body, not the arbitrary literal', async () => {
    const wrapper = await mountAt(IDS.Declined)

    const body = wrapper.get('[data-testid="status-body"]')
    expect(body.classes()).toContain('text-body')
    expect(body.classes()).not.toContain('text-[14.5px]')
  })

  it('shows a not-found message for a request that is not the caller\'s', async () => {
    const wrapper = await mountAt('00000000-0000-0000-0000-000000000000')

    expect(wrapper.find('[data-testid="my-request-not-found"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="status-card"]').exists()).toBe(false)
  })

  it('leads a NeedsReview request with no callout, no resubmit and no save-for-later (not editable)', async () => {
    const wrapper = await mountAt(IDS.NeedsReviewA)

    expect(wrapper.find('[data-testid="changes-requested-callout"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="resubmit"]').exists()).toBe(false)
    // NeedsReview is not editable: submit performs the admin claim as well, so
    // there is no post-submit, pre-claim editable window — and Save for later
    // is therefore not offered.
    expect(wrapper.find('[data-testid="save-for-later"]').exists()).toBe(false)
  })

})

describe('MyRequestDetailsView — SentBack', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    resetMockOnboardingData()
    router = createRouter({ history: createMemoryHistory(), routes })
    i18n.global.locale.value = 'en-GB'
  })

  afterEach(() => {
    mountedWrappers.forEach((wrapper) => wrapper.unmount())
    mountedWrappers = []
    // Unmount BEFORE unstubbing: a still-open DocumentPreviewModal's
    // onBeforeUnmount calls URL.revokeObjectURL, which only exists while a
    // test's own vi.stubGlobal('URL', ...) is still in effect.
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })

  const NOTE = 'Please supply a valid Chamber of Commerce extract.'

  it('leads with the amber administrator-note callout carrying the reviewer note', async () => {
    const wrapper = await mountAt(IDS.SentBack)

    const callout = wrapper.get('[data-testid="changes-requested-callout"]')
    expect(callout.text()).toContain('Note from the register administrator')
    expect(callout.text()).toContain(NOTE)
    // Amber (status-review tone), never the admin queue's muted grey "sentback".
    expect(callout.html()).toContain('status-review-soft')
    expect(callout.html()).not.toContain('sentback')
  })

  it('keeps the short "more details needed" headline', async () => {
    const wrapper = await mountAt(IDS.SentBack)

    expect(wrapper.get('[data-testid="status-headline"]').text()).toBe('More details needed')
  })

  it('opens the submitted details expanded (collapsed elsewhere)', async () => {
    const sentBack = await mountAt(IDS.SentBack)
    expect(sentBack.get('[data-testid="submitted-details"]').attributes('data-open')).toBe('true')

    const needsReview = await mountAt(IDS.NeedsReviewA)
    expect(needsReview.get('[data-testid="submitted-details"]').attributes('data-open')).toBe(
      'false',
    )
  })

  it('offers no Replace action once the flagged row is not Rejected/Expired', async () => {
    const wrapper = await mountAt(IDS.NeedsReviewA)

    expect(wrapper.find('[data-testid="flagged-documents"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="evidence-replace"]').exists()).toBe(false)
  })

  it('shows no flagged documents or Replace action in NeedsReview even with a rejected extract when details are expanded', async () => {
    const getMyOnboardingRequest = vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(wire.onboardingRequest({
      createdAt: '2026-07-01T09:00:00Z',
      id: IDS.NeedsReviewA,
      status: 'NeedsReview',
      legalName: 'Acme Logistics B.V.',
      intakeCountry: 'NL',
      identifiers: [
        wire.identifier({
          identifierUri: { scheme: { value: 'urn:iso6523:0106' }, value: '68750110' },
          id: 'aaaa1111-0000-0000-0000-000000000001',
          label: 'KvK 68750110',
          validationStatus: 'Rejected',
          evidences: [
            wire.evidence({
              createdAt: '2026-07-01T09:00:00Z',
              id: 'eeee1111-0000-0000-0000-000000000001',
              type: 'RegisterExtract',
              validationStatus: 'Rejected',
              source: 'Automatic',
            }),
          ],
        }),
      ],
    }))

    const wrapper = await mountAt(IDS.NeedsReviewA)
    await wrapper.get('[data-testid="submitted-details-summary"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="flagged-documents"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="evidence-replace"]').exists()).toBe(false)
    getMyOnboardingRequest.mockRestore()
  })

  it('opens a preview modal for a document row', async () => {
    vi.spyOn(onboardingDataSource, 'downloadDocument').mockResolvedValue(
      new Blob(['%PDF-mock'], { type: 'application/pdf' }),
    )
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: vi.fn(() => 'blob:mock-doc'),
      revokeObjectURL: vi.fn(),
    })
    const wrapper = await mountAt(IDS.NeedsReviewB)
    await wrapper.get('[data-testid="submitted-details-summary"]').trigger('click')

    await wrapper.get('[data-testid="request-document"]').trigger('click')
    await flushPromises()

    // DocumentPreviewModal is a PrimeVue Dialog and teleports to <body>, so
    // `wrapper.find` cannot see across the Teleport boundary — a plain DOM
    // query can.
    expect(document.querySelector('[data-testid="document-preview-modal"]')).not.toBeNull()
    expect(onboardingDataSource.downloadDocument).toHaveBeenCalledWith(
      '66666666-0000-4000-8000-000000000003',
    )
    // Left stubbed deliberately: afterEach unmounts this wrapper (and the
    // still-open DocumentPreviewModal child) before unstubbing globals — its
    // onBeforeUnmount calls URL.revokeObjectURL, which jsdom's own URL does
    // not implement, so unstubbing here first would fail the teardown.
  })

  // PO ruling 2026-10-22: only an association admin sees who recorded evidence.
  // The applicant's documents list names no one, even when a row carries its
  // creator.
  it('names no person in the documents list, neither a colleague who uploaded nor the admin who added one', async () => {
    const getMyOnboardingRequest = vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(wire.onboardingRequest({
      createdAt: '2026-07-01T09:00:00Z',
      id: IDS.NeedsReviewA,
      status: 'NeedsReview',
      legalName: 'Acme Logistics B.V.',
      intakeCountry: 'NL',
      identifiers: [
        wire.identifier({
          identifierUri: { scheme: { value: 'urn:iso6523:0106' }, value: '68750110' },
          id: 'aaaa1111-0000-0000-0000-000000000001',
          label: 'KvK 68750110',
          validationStatus: 'Pending',
          evidences: [
            wire.evidence({
              createdAt: '2026-07-01T09:00:00Z',
              id: 'eeee1111-0000-0000-0000-000000000001',
              type: 'Mandate',
              validationStatus: 'Pending',
              source: 'ByParticipant',
              details: { documentId: 'dddd1111-0000-0000-0000-000000000001', fileName: 'mandate.pdf' },
              createdBy: { id: '3f2b9c1e-7a4d-4e8b-9c0f-1d2e3f4a5b6c', name: 'Arda Yilmaz', resolution: 'Known' },
            }),
            wire.evidence({
              createdAt: '2026-07-01T09:00:00Z',
              id: 'eeee1111-0000-0000-0000-000000000002',
              type: 'Mandate',
              validationStatus: 'Approved',
              source: 'ByAdmin',
              details: { documentId: 'dddd1111-0000-0000-0000-000000000002', fileName: 'mandate-checked.pdf' },
              createdBy: { id: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d', name: 'Jane Admin', resolution: 'Known' },
            }),
          ],
        }),
      ],
    }))

    const wrapper = await mountAt(IDS.NeedsReviewA)
    await wrapper.get('[data-testid="submitted-details-summary"]').trigger('click')
    await flushPromises()

    expect(wrapper.findAll('[data-testid="request-document"]')).toHaveLength(2)
    const text = wrapper.text()
    for (const shown of ['Arda Yilmaz', 'Jane Admin', '3f2b9c1e', '9a8b7c6d']) {
      expect(text).not.toContain(shown)
    }
    getMyOnboardingRequest.mockRestore()
  })

  // The evidence's own id addresses the evidence row, not a stored document, so it
  // is never a stand-in for details.documentId: a row without one is still listed,
  // but offers no preview.
  it('lists a document evidence that carries no documentId but offers no preview for it', async () => {
    vi.spyOn(onboardingDataSource, 'downloadDocument').mockResolvedValue(
      new Blob(['%PDF-mock'], { type: 'application/pdf' }),
    )
    const getMyOnboardingRequest = vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(wire.onboardingRequest({
      createdAt: '2026-07-01T09:00:00Z',
      id: IDS.NeedsReviewA,
      status: 'NeedsReview',
      legalName: 'Acme Logistics B.V.',
      intakeCountry: 'NL',
      identifiers: [
        wire.identifier({
          identifierUri: { scheme: { value: 'urn:iso6523:0106' }, value: '68750110' },
          id: 'aaaa1111-0000-0000-0000-000000000001',
          label: 'KvK 68750110',
          validationStatus: 'Pending',
          evidences: [
            wire.evidence({
              createdAt: '2026-07-01T09:00:00Z',
              id: 'eeee1111-0000-0000-0000-000000000001',
              type: 'Mandate',
              validationStatus: 'Pending',
              source: 'ByParticipant',
              details: { documentId: 'dddd1111-0000-0000-0000-000000000001', fileName: 'mandate.pdf' },
            }),
            wire.evidence({
              createdAt: '2026-07-01T09:00:00Z',
              id: 'eeee1111-0000-0000-0000-000000000002',
              type: 'Mandate',
              validationStatus: 'Pending',
              source: 'ByParticipant',
              details: { fileName: 'no-stored-file.pdf' },
            }),
          ],
        }),
      ],
    }))

    const wrapper = await mountAt(IDS.NeedsReviewA)
    await wrapper.get('[data-testid="submitted-details-summary"]').trigger('click')
    await flushPromises()

    const rows = wrapper.findAll('[data-testid="request-document-row"]')
    expect(rows.map((row) => row.text())).toEqual(['mandate.pdf', 'no-stored-file.pdf'])

    const previews = wrapper.findAll('[data-testid="request-document"]')
    expect(previews.map((preview) => preview.text())).toEqual(['mandate.pdf'])

    const unavailable = rows[1]!
    expect(unavailable.find('button').exists()).toBe(false)
    await unavailable.get('[data-testid="request-document-unavailable"]').trigger('click')
    await flushPromises()
    expect(document.querySelector('[data-testid="document-preview-modal"]')).toBeNull()
    expect(onboardingDataSource.downloadDocument).not.toHaveBeenCalled()
    getMyOnboardingRequest.mockRestore()
  })

  it('dismisses the preview modal from the status page when Close is clicked', async () => {
    vi.spyOn(onboardingDataSource, 'downloadDocument').mockResolvedValue(
      new Blob(['%PDF-mock'], { type: 'application/pdf' }),
    )
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: vi.fn(() => 'blob:mock-doc'),
      revokeObjectURL: vi.fn(),
    })
    const wrapper = await mountAt(IDS.NeedsReviewB)
    await wrapper.get('[data-testid="submitted-details-summary"]').trigger('click')
    await wrapper.get('[data-testid="request-document"]').trigger('click')
    await flushPromises()

    expect(document.querySelector('[data-testid="document-preview-frame"]')).not.toBeNull()

    const close = document.querySelector('[data-testid="document-preview-close"]') as HTMLElement
    close.click()
    await flushPromises()

    // The status page owns the modal behind a v-if, so acting on the close event
    // must unmount it — the component spec only proves the event is emitted.
    expect(document.querySelector('[data-testid="document-preview-modal"]')).toBeNull()
  })

  /**
   * The status page is a responsive surface (TDR-CORE-0048), and shares the
   * list's 880px content column (the 2026-09-21 drop) — going full width with
   * 20px page padding on a phone.
   */
  describe('responsive content column', () => {
    it('goes full width below the desktop breakpoint and 880px above it', async () => {
      const wrapper = await mountAt(IDS.NeedsReviewA)

      expectContentColumn(wrapper, 'my-request-details', 'content')
    })
  })
})

describe('MyRequestDetailsView — SentBack is read-only', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    resetMockOnboardingData()
    router = createRouter({ history: createMemoryHistory(), routes })
    i18n.global.locale.value = 'en-GB'
  })

  afterEach(() => {
    mountedWrappers.forEach((wrapper) => wrapper.unmount())
    mountedWrappers = []
    document.body.innerHTML = ''
  })

  it('shows the details without any editable field, terms checkbox or resubmit control', async () => {
    const wrapper = await mountAt(IDS.SentBack)

    expect(wrapper.find('[data-testid="submitted-details"]').exists()).toBe(true)
    expect(wrapper.find('input').exists()).toBe(false)
    expect(wrapper.find('textarea').exists()).toBe(false)
    expect(wrapper.find('[data-testid="resubmit-ack"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="resubmit"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="save-for-later"]').exists()).toBe(false)
  })

  it('offers no document replacement or register-extract upload; the wizard owns those', async () => {
    const wrapper = await mountAt(IDS.SentBack)

    expect(wrapper.find('[data-testid="evidence-replace"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="evidence-replace-input"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="register-extract-upload"]').exists()).toBe(false)
  })

  it('has exactly one action, "Update your application", which opens the wizard', async () => {
    const wrapper = await mountAt(IDS.SentBack)

    // Every action control on the page: any button, and any link other than the
    // back link (navigation, not an action). The details toggle and the
    // document-preview buttons open content in place and are not actions. The
    // footer's Contact and Cancel application are the page's footer line, not
    // part of the SentBack body, so they are left out too.
    const actions = wrapper
      .findAll('button, a')
      .filter(
        (control) =>
          !control
            .attributes('data-testid')
            ?.match(/^(submitted-details-summary|request-document|my-request-breadcrumb-list|footer-contact|cancel-application)$/),
      )
    expect(actions).toHaveLength(1)
    expect(actions[0].attributes('data-testid')).toBe('update-application')
    expect(actions[0].text()).toBe('Update your application')

    await actions[0].trigger('click')
    await flushPromises()

    expect(router.currentRoute.value.path).toBe('/my-requests/apply')
    expect(router.currentRoute.value.query.requestId).toBe(IDS.SentBack)
  })

  it.each(['NeedsReviewA', 'Approved', 'Declined'] as const)(
    'offers no "Update your application" action on a %s request',
    async (status) => {
      const wrapper = await mountAt(IDS[status])

      expect(wrapper.find('[data-testid="update-application"]').exists()).toBe(false)
    },
  )

  it('words the body as an instruction to update and resubmit, without sending the reader to email', async () => {
    const wrapper = await mountAt(IDS.SentBack)

    const body = wrapper.get('[data-testid="status-body"]').text()
    expect(body).toBe('Update your application based on the note below, then resubmit it.')
    expect(body).not.toContain('Check your email')
  })

  it('titles the callout "Note from the register administrator"', async () => {
    const wrapper = await mountAt(IDS.SentBack)

    const callout = wrapper.get('[data-testid="changes-requested-callout"]')
    expect(callout.text()).toContain('Note from the register administrator')
    expect(callout.text()).toContain('Please supply a valid Chamber of Commerce extract.')
  })
})

describe('MyRequestDetailsView — per-status cards (2026-09-21 drop)', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    resetMockOnboardingData()
    router = createRouter({ history: createMemoryHistory(), routes })
    i18n.global.locale.value = 'en-GB'
  })

  afterEach(() => {
    mountedWrappers.forEach((wrapper) => wrapper.unmount())
    mountedWrappers = []
    document.body.innerHTML = ''
    vi.restoreAllMocks()
  })

  const IN_PROGRESS_ID = 'abababab-0000-4000-8000-0000000000aa'

  function inProgress() {
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(wire.onboardingRequest({
      createdAt: '2026-07-02T00:00:00.000Z',
      id: IN_PROGRESS_ID,
      status: 'InProgress',
      legalName: 'Unfinished B.V.',
      applicantName: 'Test',
      applicantEmail: 'test@example.com',
      intakeCountry: 'NL',
      updatedAt: '2026-07-02T00:00:00.000Z',
    }))
  }

  it('gives an In-progress request the drop title, a Continue action and collapsed submitted details', async () => {
    inProgress()

    const wrapper = await mountAt(IN_PROGRESS_ID)

    expect(wrapper.get('[data-testid="status-headline"]').text()).toBe('Your application is not finished yet')
    expect(wrapper.get('[data-testid="status-body"]').text()).toBe(
      'Your application has not been submitted yet. Complete the remaining steps and submit it so the register team can start the assessment.',
    )
    expect(wrapper.get('[data-testid="continue-application"]').text()).toBe('Continue your application')
    expect(wrapper.get('[data-testid="submitted-details"]').attributes('data-open')).toBe('false')
    expect(wrapper.get('[data-testid="detail-organisation"]').isVisible()).toBe(false)
  })

  it('opens the wizard from Continue your application', async () => {
    inProgress()
    const wrapper = await mountAt(IN_PROGRESS_ID)

    await wrapper.get('[data-testid="continue-application"]').trigger('click')
    await flushPromises()

    expect(router.currentRoute.value.path).toBe('/my-requests/apply')
    expect(router.currentRoute.value.query.requestId).toBe(IN_PROGRESS_ID)
  })

  it('shows the reviewer reason and a Contact the register team action on a Declined request', async () => {
    const wrapper = await mountAt(IDS.Declined)

    expect(wrapper.get('[data-testid="status-reason"]').text()).toContain(
      'Legal entity could not be verified against any register.',
    )
    expect(wrapper.get('[data-testid="contact-register-team"]').text()).toBe('Contact the register team')
  })

  it.each(['NeedsReviewA', 'SentBack'] as const)(
    'offers Cancel application in the footer of a %s request and cancels through the store',
    async (key) => {
      const cancel = vi.spyOn(onboardingDataSource, 'cancelMyOnboardingRequest').mockResolvedValue()
      const wrapper = await mountAt(IDS[key])

      await wrapper.get('[data-testid="status-footer"] [data-testid="cancel-application"]').trigger('click')
      await wrapper.get('[data-testid="cancel-application-confirm"]').trigger('click')
      await flushPromises()

      expect(cancel).toHaveBeenCalledWith(IDS[key])
    },
  )

  it('keeps the request when the cancel confirmation is dismissed', async () => {
    const cancel = vi.spyOn(onboardingDataSource, 'cancelMyOnboardingRequest').mockResolvedValue()
    const wrapper = await mountAt(IDS.NeedsReviewA)

    await wrapper.get('[data-testid="cancel-application"]').trigger('click')
    await wrapper.get('[data-testid="cancel-application-dismiss"]').trigger('click')

    expect(cancel).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="cancel-application-modal"]').exists()).toBe(false)
  })

  it.each(['Approved', 'Declined', 'Cancelled', 'Archived'] as const)(
    'offers no Cancel application on a %s request',
    async (key) => {
      const wrapper = await mountAt(IDS[key])

      expect(wrapper.find('[data-testid="cancel-application"]').exists()).toBe(false)
    },
  )

  it.each(['NeedsReviewA', 'SentBack', 'Approved', 'Declined', 'Cancelled', 'Archived'] as const)(
    'renders no status medallion on a %s request',
    async (key) => {
      const wrapper = await mountAt(IDS[key])

      expect(wrapper.find('[data-testid="status-medallion"]').exists()).toBe(false)
    },
  )

  it('keeps the Archived wording of DESIGN-FEEDBACK item 61', async () => {
    const wrapper = await mountAt(IDS.Archived)

    expect(wrapper.get('[data-testid="status-headline"]').text()).toBe('Not proceeding this time')
    expect(wrapper.get('[data-testid="status-body"]').text()).toBe(
      'This application will not go ahead for now. You are welcome to apply again later.',
    )
  })
})

describe('MyRequestDetailsView — drop alignment', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    resetMockOnboardingData()
    router = createRouter({ history: createMemoryHistory(), routes })
    i18n.global.locale.value = 'en-GB'
  })

  afterEach(() => {
    mountedWrappers.forEach((wrapper) => wrapper.unmount())
    mountedWrappers = []
    document.body.innerHTML = ''
    vi.restoreAllMocks()
  })

  const IN_PROGRESS_ID = 'abababab-0000-4000-8000-0000000000bb'

  function inProgress() {
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(wire.onboardingRequest({
      id: IN_PROGRESS_ID,
      status: 'InProgress',
      legalName: 'Unfinished B.V.',
      applicantName: 'Test',
      applicantEmail: 'test@example.com',
      intakeCountry: 'NL',
      createdAt: '2026-07-01T00:00:00.000Z',
      updatedAt: '2026-07-02T00:00:00.000Z',
    }))
  }

  it('replaces the back link with a breadcrumb: My applications, then the organisation name', async () => {
    const wrapper = await mountAt(IDS.NeedsReviewA)

    expect(wrapper.find('[data-testid="my-request-back"]').exists()).toBe(false)
    const crumb = wrapper.get('nav[data-testid="my-request-breadcrumb"]')
    const link = crumb.get('[data-testid="my-request-breadcrumb-list"]')
    expect(link.text()).toBe('My applications')
    expect(link.attributes('href')).toBe('/my-requests')
    expect(crumb.get('[data-testid="my-request-breadcrumb-current"]').text()).toBe(
      wrapper.get('[data-testid="detail-organisation"] dd').text(),
    )
    expect(crumb.get('[data-testid="my-request-breadcrumb-current"]').text()).not.toBe('')
  })

  it('labels the breadcrumb nav with the shared Breadcrumb key', async () => {
    const wrapper = await mountAt(IDS.NeedsReviewA)

    expect(wrapper.get('nav[data-testid="my-request-breadcrumb"]').attributes('aria-label')).toBe('Breadcrumb')
  })

  it('centres the status block and keeps the body at its measure', async () => {
    const wrapper = await mountAt(IDS.NeedsReviewA)

    const card = wrapper.get('[data-testid="status-card"]').classes()
    expect(card).toContain('flex')
    expect(card).toContain('flex-col')
    expect(card).toContain('items-center')
    expect(card).toContain('text-center')
    const body = wrapper.get('[data-testid="status-body"]').classes()
    expect(body).toContain('mx-auto')
    expect(body).toContain('max-w-[56ch]')
  })

  it('heads the facts with an Application eyebrow, and an In-progress request shows Started and Last saved', async () => {
    inProgress()

    const wrapper = await mountAt(IN_PROGRESS_ID)

    expect(wrapper.get('[data-testid="facts-eyebrow"]').text()).toBe('Application')
    expect(wrapper.get('[data-testid="meta-started"]').text()).toContain('Started')
    expect(wrapper.get('[data-testid="meta-started"]').text()).toContain('2026')
    expect(wrapper.get('[data-testid="meta-last-saved"]').text()).toContain('Last saved')
  })

  it('shows Submitted on a Declined request and no Decision row (the request carries no decision date)', async () => {
    const wrapper = await mountAt(IDS.Declined)

    expect(wrapper.get('[data-testid="facts-eyebrow"]').text()).toBe('Application')
    expect(wrapper.get('[data-testid="meta-submitted"]').text()).toContain('Submitted')
    expect(wrapper.find('[data-testid="meta-decision"]').exists()).toBe(false)
  })

  it('shows a Decided row directly after Submitted, holding the formatted last-decided date', async () => {
    const wrapper = await mountAt(IDS.Declined)
    const decidedAt = (await onboardingDataSource.getMyOnboardingRequest(IDS.Declined))?.lastDecidedAt

    expect(decidedAt).toBeTruthy()
    const decided = wrapper.get('[data-testid="meta-decided"]')
    expect(decided.text()).toContain('Decided')
    expect(decided.text()).toContain(formatDate(decidedAt!, 'en-GB'))
    expect(wrapper.get('[data-testid="meta-submitted"]').element.nextElementSibling).toBe(decided.element)
  })

  it('shows no Decided row while the request has no admin decision', async () => {
    const wrapper = await mountAt(IDS.NeedsReviewA)

    expect(wrapper.find('[data-testid="meta-submitted"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="meta-decided"]').exists()).toBe(false)
  })

  it('shows the contact line on every status, and the withdraw sentence only where cancelling is possible', async () => {
    for (const key of ['NeedsReviewA', 'SentBack', 'Approved', 'Declined', 'Cancelled', 'Archived'] as const) {
      const wrapper = await mountAt(IDS[key])
      const footer = wrapper.get('[data-testid="status-footer"]').text()
      expect(footer, key).toContain('Got questions? Contact the register team')
      const cancellable = key === 'NeedsReviewA' || key === 'SentBack'
      expect(footer.includes('Would you like to cancel this application? Cancel application'), key).toBe(
        cancellable,
      )
    }
  })

  it('never renders the Declined footer as an empty divider', async () => {
    const wrapper = await mountAt(IDS.Declined)

    expect(wrapper.get('[data-testid="status-footer"]').text()).toBe('Got questions? Contact the register team')
  })

  it('shows a refused cancel once, in the modal only', async () => {
    vi.spyOn(onboardingDataSource, 'cancelMyOnboardingRequest').mockRejectedValue(new Error('refused'))
    const wrapper = await mountAt(IDS.NeedsReviewA)

    await wrapper.get('[data-testid="cancel-application"]').trigger('click')
    await wrapper.get('[data-testid="cancel-application-confirm"]').trigger('click')
    await flushPromises()

    expect(wrapper.get('[data-testid="cancel-application-error"]').text()).not.toBe('')
    expect(wrapper.find('[data-testid="my-request-action-error"]').exists()).toBe(false)
  })

  it('shows a cancel refused by an unreachable backend in Dutch, not the backend\'s detail', async () => {
    vi.spyOn(onboardingDataSource, 'cancelMyOnboardingRequest').mockRejectedValue(
      new ApiError(502, UNREACHABLE_DETAIL, 'upstream-unreachable'),
    )
    i18n.global.locale.value = 'nl-NL'
    const wrapper = await mountAt(IDS.NeedsReviewA)

    await wrapper.get('[data-testid="cancel-application"]').trigger('click')
    await wrapper.get('[data-testid="cancel-application-confirm"]').trigger('click')
    await flushPromises()

    const shown = wrapper.get('[data-testid="cancel-application-error"]').text()
    expect(shown).toBe(UNREACHABLE_NL)
    expect(shown).not.toContain(UNREACHABLE_DETAIL)
  })

  it('shows a cancel that timed out in English, not the backend\'s detail', async () => {
    vi.spyOn(onboardingDataSource, 'cancelMyOnboardingRequest').mockRejectedValue(
      new UpstreamTimeoutError(TIMEOUT_DETAIL),
    )
    const wrapper = await mountAt(IDS.NeedsReviewA)

    await wrapper.get('[data-testid="cancel-application"]').trigger('click')
    await wrapper.get('[data-testid="cancel-application-confirm"]').trigger('click')
    await flushPromises()

    const shown = wrapper.get('[data-testid="cancel-application-error"]').text()
    expect(shown).toBe(TIMEOUT_EN)
    expect(shown).not.toContain(TIMEOUT_DETAIL)
  })

  // The page-level banner shows a write refusal recorded while no confirmation dialog is open.
  it('shows a write refused by an unreachable backend in the page banner in Dutch, not the backend\'s detail', async () => {
    vi.spyOn(onboardingDataSource, 'cancelMyOnboardingRequest').mockRejectedValue(
      new ApiError(502, UNREACHABLE_DETAIL, 'upstream-unreachable'),
    )
    i18n.global.locale.value = 'nl-NL'
    const wrapper = await mountAt(IDS.NeedsReviewA)

    await useMyRequestsStore().cancel(IDS.NeedsReviewA)
    await flushPromises()

    const shown = wrapper.get('[data-testid="my-request-action-error"]').text()
    expect(shown).toBe(UNREACHABLE_NL)
    expect(shown).not.toContain(UNREACHABLE_DETAIL)
  })

  it('shows a write that timed out in the page banner in English, not the backend\'s detail', async () => {
    vi.spyOn(onboardingDataSource, 'cancelMyOnboardingRequest').mockRejectedValue(
      new UpstreamTimeoutError(TIMEOUT_DETAIL),
    )
    const wrapper = await mountAt(IDS.NeedsReviewA)

    await useMyRequestsStore().cancel(IDS.NeedsReviewA)
    await flushPromises()

    const shown = wrapper.get('[data-testid="my-request-action-error"]').text()
    expect(shown).toBe(TIMEOUT_EN)
    expect(shown).not.toContain(TIMEOUT_DETAIL)
  })

  it('keeps a failed load of an unreachable or timed-out backend as the error, behind the generic Service unavailable', async () => {
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest')
      .mockRejectedValueOnce(new ApiError(502, UNREACHABLE_DETAIL, 'upstream-unreachable'))
      .mockRejectedValueOnce(new UpstreamTimeoutError(TIMEOUT_DETAIL))
    i18n.global.locale.value = 'nl-NL'
    const unreachable = await mountAt(IDS.NeedsReviewA)

    expect(useMyRequestsStore().currentError).toBeInstanceOf(ApiError)
    expect(unreachable.findComponent(ServiceUnavailable).exists()).toBe(true)
    expect(unreachable.text()).not.toContain(UNREACHABLE_DETAIL)

    i18n.global.locale.value = 'en-GB'
    const timedOut = await mountAt(IDS.NeedsReviewA)

    expect(useMyRequestsStore().currentError).toBeInstanceOf(UpstreamTimeoutError)
    expect(timedOut.findComponent(ServiceUnavailable).exists()).toBe(true)
    expect(timedOut.text()).not.toContain(TIMEOUT_DETAIL)
  })
})

// A Cancelled request is either the applicant's own withdrawal or one the account holder refused ("not recognised").
// The refused one must never read as something the applicant did.
describe('MyRequestDetailsView holder-declined Cancelled request', () => {
  const WITHDRAWAL_WORDS = [
    'withdrew',
    'ingetrokken',
    'zurückgezogen',
    'You cancelled',
    'U heeft deze aanvraag ingetrokken',
    'U heeft deze aanvraag geannuleerd',
    'Sie haben diesen Antrag storniert',
    'door de aanvrager',
    'vom Antragsteller',
  ]

  beforeEach(() => {
    setActivePinia(createPinia())
    resetMockOnboardingData()
    router = createRouter({ history: createMemoryHistory(), routes })
  })

  afterEach(() => {
    mountedWrappers.forEach((wrapper) => wrapper.unmount())
    mountedWrappers = []
    document.body.innerHTML = ''
  })

  it.each(['en-GB', 'nl-NL', 'de-DE'] as const)('%s: states the holder decline and never a withdrawal', async (locale) => {
    i18n.global.locale.value = locale
    const declined = seedMockHolderDeclinedRequest()

    const wrapper = await mountAt(declined.id!)

    const headline = wrapper.get('[data-testid="status-headline"]').text()
    const body = wrapper.get('[data-testid="status-body"]').text()
    expect(headline).toBe(i18n.global.t('applicant.appStatus.HolderDeclined.headline'))
    expect(body).toBe(i18n.global.t('applicant.appStatus.HolderDeclined.body'))
    for (const word of WITHDRAWAL_WORDS) {
      expect(headline.toLowerCase()).not.toContain(word.toLowerCase())
      expect(body.toLowerCase()).not.toContain(word.toLowerCase())
    }
  })

  it('keeps the withdrawal wording for an ordinary Cancelled request', async () => {
    i18n.global.locale.value = 'en-GB'

    const wrapper = await mountAt(IDS.Cancelled)

    expect(wrapper.get('[data-testid="status-headline"]').text()).toBe('You cancelled this application')
    expect(wrapper.get('[data-testid="status-body"]').text()).toContain('You withdrew this application')
  })
})
