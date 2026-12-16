import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import { createPinia, setActivePinia } from 'pinia'

import { routes } from '@/router'
import ServiceUnavailable from '@/components/ServiceUnavailable.vue'
import { i18n } from '@/i18n'
import { useMyRequestsStore } from '@/stores/myRequests'
import { onboardingDataSource, type OnboardingRequest } from '@/data'
import { resetMockOnboardingData, seedMockAwaitingHolderRequests } from '@/data/mock'
import { buildOnboardingRequestFixtures } from '@/data/mock/fixtures'
import { PARTICIPANT_ID } from '@/data/mock/participantFixtures'
import { expectContentColumn } from '@/__tests__/responsiveContract'
import * as wire from '@/data/mock/wire'

const APPROVED_PARTICIPANT_REQUEST: OnboardingRequest = wire.onboardingRequest({
  createdAt: '2026-07-01T00:00:00.000Z',
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  status: 'Approved',
  legalName: 'North Sea Logistics B.V.',
  applicantName: 'Arda',
  applicantEmail: 'arda@example.com',
  intakeCountry: 'NL',
  submittedAt: '2026-07-01T00:00:00.000Z',
  updatedAt: '2026-07-02T00:00:00.000Z',
  participantId: PARTICIPANT_ID,
})

let router: Router

async function mountAt(path: string): Promise<VueWrapper> {
  router.push(path)
  await router.isReady()
  const wrapper = mount(
    { template: '<router-view />' },
    { global: { plugins: [router, i18n, createPinia()] } },
  )
  await flushPromises()
  return wrapper
}

describe('MyRequestsView (applicant list)', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    resetMockOnboardingData()
    router = createRouter({ history: createMemoryHistory(), routes })
    i18n.global.locale.value = 'en-GB'
  })

  it('renders a row per owned request through the owner-scoped seam, minus the ones featured by a card', async () => {
    const wrapper = await mountAt('/my-requests')

    const rows = wrapper.findAll('[data-testid="my-request-row"]')
    // The applicant's own list has no archive-tab filtering, so it shows the
    // whole owned register — minus every request still in the application
    // phase, each of which has a card above. The fixtures hold three such
    // (11111111 and 22222222 NeedsReview, 33333333 SentBack), leaving the
    // seven decided ones here; an approved, active-participant request has no
    // card of its own, so both f1f1f1f1 and f2f2f2f2 appear like any other.
    expect(rows.length).toBe(7)
    expect(
      wrapper
        .findAll('[data-testid="my-request-row"]')
        .some((row) => row.attributes('data-request-id')?.startsWith('11111111')),
    ).toBe(false)
    expect(wrapper.find('[data-request-id="f2f2f2f2-f2f2-4f2f-8f2f-f2f2f2f2f2f2"]').exists()).toBe(true)
  })

  it('shows Service unavailable, never the raw error text, when the list load fails', async () => {
    vi.spyOn(onboardingDataSource, 'listMyOnboardingRequests').mockRejectedValueOnce(new Error('raw backend text'))

    const wrapper = await mountAt('/my-requests')

    expect(wrapper.findComponent(ServiceUnavailable).exists()).toBe(true)
    expect(wrapper.text()).not.toContain('raw backend text')
  })


  it('Retry on Service unavailable reloads the list, forcing past the store cache', async () => {
    const source = vi.spyOn(onboardingDataSource, 'listMyOnboardingRequests').mockRejectedValueOnce(new Error('boom'))
    const pinia = createPinia()
    setActivePinia(pinia)
    const load = vi.spyOn(useMyRequestsStore(pinia), 'load')
    router.push('/my-requests')
    await router.isReady()
    const wrapper = mount({ template: '<router-view />' }, { global: { plugins: [router, i18n, pinia] } })
    await flushPromises()
    expect(wrapper.findComponent(ServiceUnavailable).exists()).toBe(true)
    expect(source).toHaveBeenCalledTimes(1)

    await wrapper.get('[data-testid="service-unavailable-retry"]').trigger('click')
    await flushPromises()

    expect(load).toHaveBeenLastCalledWith({ force: true })
    expect(source).toHaveBeenCalledTimes(2)
    expect(wrapper.findComponent(ServiceUnavailable).exists()).toBe(false)
  })

  it('links each row to its owner-scoped status page', async () => {
    const wrapper = await mountAt('/my-requests')

    const first = wrapper.get('[data-testid="my-request-row"]')
    expect(first.attributes('href')).toBe('/my-requests/44444444-4444-4444-4444-444444444444')
  })

  it('navigates to the status page when a row is activated', async () => {
    const wrapper = await mountAt('/my-requests')

    await wrapper.get('[data-testid="my-request-row"]').trigger('click')
    await flushPromises()

    expect(router.currentRoute.value.name).toBe('my-request-details')
    expect(router.currentRoute.value.params.id).toBe('44444444-4444-4444-4444-444444444444')
  })

  it('shows the shared empty state when the caller owns no requests', async () => {
    vi.spyOn(onboardingDataSource, 'listMyOnboardingRequests').mockResolvedValueOnce([])

    const wrapper = await mountAt('/my-requests')

    const empty = wrapper.get('[data-testid="my-requests-empty"]')
    expect(empty.find('[data-testid="empty-state-icon"]').exists()).toBe(true)
    expect(empty.text()).toContain('No applications yet')
    expect(empty.text()).toContain('You have not registered any organisations yet.')
    expect(wrapper.find('[data-testid="my-request-row"]').exists()).toBe(false)
  })

  describe('approved / active-participant request (no card of its own)', () => {
    it('renders no card for an approved request whose participant is Active — it is a plain history row', async () => {
      vi.spyOn(onboardingDataSource, 'listMyOnboardingRequests').mockResolvedValueOnce([
        APPROVED_PARTICIPANT_REQUEST,
      ])

      const wrapper = await mountAt('/my-requests')

      expect(wrapper.find('[data-testid="my-application-card"]').exists()).toBe(false)
      expect(wrapper.find(`[data-request-id="${APPROVED_PARTICIPANT_REQUEST.id}"]`).exists()).toBe(true)
    })

    it('shows the open-application card alongside the approved request when both coexist', async () => {
      // A caller can be an active participant of one organisation (an earlier,
      // already-decided request) while a separate request for another
      // organisation is still open — both are true at once, so the open
      // application still gets its card, and the approved one is just a row.
      vi.spyOn(onboardingDataSource, 'listMyOnboardingRequests').mockResolvedValueOnce([
        { ...APPROVED_PARTICIPANT_REQUEST, id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' },
        wire.onboardingRequest({
          createdAt: '2026-07-01T00:00:00.000Z',
          id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
          status: 'InProgress',
          legalName: 'Still Applying B.V.',
          applicantName: 'Test',
          applicantEmail: 'test@example.com',
          intakeCountry: 'NL',
          submittedAt: '2026-07-01T00:00:00.000Z',
          updatedAt: '2026-07-02T00:00:00.000Z',
        }),
      ])

      const wrapper = await mountAt('/my-requests')

      expect(wrapper.find('[data-testid="my-application-card"]').exists()).toBe(true)
      expect(
        wrapper.find('[data-request-id="bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"]').exists(),
      ).toBe(true)
    })

    it('shows the declined request with no card at all', async () => {
      vi.spyOn(onboardingDataSource, 'listMyOnboardingRequests').mockResolvedValueOnce([
        wire.onboardingRequest({
          createdAt: '2026-07-01T00:00:00.000Z',
          id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
          status: 'Declined',
          legalName: 'Ghost B.V.',
          applicantName: 'Test',
          applicantEmail: 'test@example.com',
          intakeCountry: 'NL',
          submittedAt: '2026-07-01T00:00:00.000Z',
          updatedAt: '2026-07-02T00:00:00.000Z',
        }),
      ])

      const wrapper = await mountAt('/my-requests')

      expect(wrapper.find('[data-testid="my-application-card"]').exists()).toBe(false)
    })
  })

  describe('SentBack card', () => {
    const SENT_BACK_ID = '33333333-3333-3333-3333-333333333333'

    it.each([
      ['card body', 'button.flex-1'],
      ['primary button', '[data-testid="my-application-continue"]'],
    ])('opens the wizard for the request from the %s, not the status page', async (_where, selector) => {
      const sentBack = buildOnboardingRequestFixtures().find((request) => request.id === SENT_BACK_ID)!
      vi.spyOn(onboardingDataSource, 'listMyOnboardingRequests').mockResolvedValue([sentBack])

      const wrapper = await mountAt('/my-requests')
      const card = wrapper.get('[data-testid="my-application-card"]')

      await card.get(selector).trigger('click')
      await flushPromises()

      expect(router.currentRoute.value.path).toBe('/my-requests/apply')
      expect(router.currentRoute.value.query.requestId).toBe(SENT_BACK_ID)
    })
  })

  describe('NeedsReview (submitted) card', () => {
    it('shows "View application" instead of "Continue application" for a submitted request', async () => {
      vi.spyOn(onboardingDataSource, 'listMyOnboardingRequests').mockResolvedValueOnce([
        wire.onboardingRequest({
          createdAt: '2026-07-01T09:00:00Z',
          id: '11111111-1111-1111-1111-111111111111',
          status: 'NeedsReview',
          legalName: 'Submitted B.V.',
          applicantName: 'Test',
          applicantEmail: 'test@example.com',
          intakeCountry: 'NL',
        }),
      ])

      const wrapper = await mountAt('/my-requests')
      const card = wrapper.get('[data-testid="my-application-card"]')
      const continueBtn = card.get('[data-testid="my-application-continue"]')

      expect(continueBtn.text()).toBe('View →')
    })

    it('navigates to details instead of wizard for a submitted request', async () => {
      vi.spyOn(onboardingDataSource, 'listMyOnboardingRequests').mockResolvedValueOnce([
        wire.onboardingRequest({
          createdAt: '2026-07-01T09:00:00Z',
          id: '11111111-1111-1111-1111-111111111111',
          status: 'NeedsReview',
          legalName: 'Submitted B.V.',
          applicantName: 'Test',
          applicantEmail: 'test@example.com',
          intakeCountry: 'NL',
        }),
      ])

      const wrapper = await mountAt('/my-requests')
      await wrapper.get('[data-testid="my-application-continue"]').trigger('click')
      await flushPromises()

      // This is expected to FAIL currently as it navigates to 'apply'
      expect(router.currentRoute.value.name).toBe('my-request-details')
      expect(router.currentRoute.value.params.id).toBe('11111111-1111-1111-1111-111111111111')
    })
  })

  describe('several open applications (COMP-1026)', () => {
    const SUBMITTED = wire.onboardingRequest({
      createdAt: '2026-07-01T09:00:00Z',
      id: '11111111-1111-1111-1111-111111111111',
      status: 'NeedsReview' as const,
      legalName: 'Submitted B.V.',
      applicantName: 'Test',
      applicantEmail: 'test@example.com',
      intakeCountry: 'NL' as const,
    })
    const EDITABLE = wire.onboardingRequest({
      createdAt: '2026-07-01T09:00:00Z',
      id: '99999999-9999-4999-8999-999999999999',
      status: 'InProgress' as const,
      legalName: 'Rotterdam Koeltransport B.V.',
      applicantName: 'Test',
      applicantEmail: 'test@example.com',
      intakeCountry: 'NL' as const,
    })

    function withBothOpen() {
      vi.spyOn(onboardingDataSource, 'listMyOnboardingRequests').mockResolvedValue([
        SUBMITTED,
        EDITABLE,
      ])
    }

    it('gives every open request its own card', async () => {
      withBothOpen()

      const wrapper = await mountAt('/my-requests')

      expect(wrapper.findAll('[data-testid="my-application-card"]').length).toBe(2)
      expect(wrapper.findAll('[data-testid="my-request-row"]').length).toBe(0)
    })

    it('titles each card with its legal organisation name, so they can be told apart', async () => {
      withBothOpen()

      const wrapper = await mountAt('/my-requests')

      const titles = wrapper
        .findAll('[data-testid="my-application-title"]')
        .map((title) => title.text())
      expect(titles).toEqual(['Submitted B.V.', 'Rotterdam Koeltransport B.V.'])
    })

    it('routes an editable request into the wizard even when a submitted one sorts ahead of it', async () => {
      withBothOpen()

      const wrapper = await mountAt('/my-requests')

      const editableCard = wrapper.get(`[data-request-id="${EDITABLE.id}"]`)
      expect(editableCard.get('[data-testid="my-application-continue"]').text()).toBe(
        'Continue →',
      )

      await editableCard.get('[data-testid="my-application-continue"]').trigger('click')
      await flushPromises()

      expect(router.currentRoute.value.name).toBe('my-request-apply')
      expect(router.currentRoute.value.query.requestId).toBe(EDITABLE.id)
    })

    it('gives every card its own reference, so two open applications are never the same card', async () => {
      withBothOpen()

      const wrapper = await mountAt('/my-requests')

      const references = wrapper
        .findAll('[data-testid="my-application-reference"]')
        .map((reference) => reference.text())
      expect(references.length).toBe(2)
      expect(new Set(references).size).toBe(2)
    })

    it('tells two never-submitted applications apart even when neither has a legal name yet', async () => {
      // An applicant may hold several open applications at once, and one
      // registered before its legal name is on file falls back to the generic
      // card title. Without the reference line the two cards would be
      // indistinguishable, which is the regression this pins.
      vi.spyOn(onboardingDataSource, 'listMyOnboardingRequests').mockResolvedValue([
        wire.onboardingRequest({ ...EDITABLE, id: 'aaaaaaaa-0000-0000-0000-000000000001', legalName: null }),
        wire.onboardingRequest({ ...EDITABLE, id: 'bbbbbbbb-0000-0000-0000-000000000002', legalName: null }),
      ])

      const wrapper = await mountAt('/my-requests')

      const cards = wrapper.findAll('[data-testid="my-application-card"]')
      expect(cards.length).toBe(2)
      const titles = cards.map((card) => card.get('[data-testid="my-application-title"]').text())
      expect(new Set(titles).size).toBe(1)
      const references = cards.map((card) =>
        card.get('[data-testid="my-application-reference"]').text(),
      )
      expect(new Set(references).size).toBe(2)
      cards.forEach((card) =>
        expect(card.find('[data-testid="my-application-continue"]').exists()).toBe(true),
      )
    })

  })

  describe('list chrome (2026-09-21 drop)', () => {
    const request = (over: Partial<OnboardingRequest>): OnboardingRequest => wire.onboardingRequest({
      id: 'abababab-0000-4000-8000-000000000001',
      status: 'Approved',
      createdAt: '2026-07-01T00:00:00.000Z',
      legalName: 'Meta B.V.',
      applicantName: 'Test',
      applicantEmail: 'test@example.com',
      intakeCountry: 'NL',
      ...over,
    })

    it('has no in-portal Start a new application control, and links the public registration page from the footer', async () => {
      const wrapper = await mountAt('/my-requests')

      expect(wrapper.find('[data-testid="my-requests-new-application"]').exists()).toBe(false)
      expect(wrapper.text()).not.toContain('Start a new application')
      const footer = wrapper.get('[data-testid="my-requests-footer"]')
      await footer.get('a').trigger('click')
      await flushPromises()
      // Lands on the registration page, carrying the flag that stops the signed-in bounce.
      expect(router.currentRoute.value.name).toBe('landing')
      expect(router.currentRoute.value.query.another).toBe('1')
    })

    it('has no Cancel application control on any card or row', async () => {
      vi.spyOn(onboardingDataSource, 'listMyOnboardingRequests').mockResolvedValue([
        request({ id: 'abababab-0000-4000-8000-000000000002', status: 'SentBack' }),
        request({ id: 'abababab-0000-4000-8000-000000000003', status: 'NeedsReview' }),
        request({ id: 'abababab-0000-4000-8000-000000000004', status: 'Approved' }),
      ])

      const wrapper = await mountAt('/my-requests')

      expect(wrapper.find('[data-testid="my-application-cancel"]').exists()).toBe(false)
      expect(wrapper.text()).not.toContain('Cancel application')
    })

    it.each([
      ['Approved', { submittedAt: '2026-07-01T00:00:00.000Z', updatedAt: '2026-07-05T00:00:00.000Z' }, 'Submitted'],
      ['Declined', { submittedAt: '2026-07-01T00:00:00.000Z', updatedAt: '2026-07-05T00:00:00.000Z' }, 'Submitted'],
      ['Cancelled', { submittedAt: '2026-07-01T00:00:00.000Z', updatedAt: '2026-07-05T00:00:00.000Z' }, 'Cancelled'],
      ['Archived', { updatedAt: '2026-07-05T00:00:00.000Z' }, 'Last saved'],
    ] as const)('names the %s row by its own verb, without a Ref prefix', async (status, dates, verb) => {
      vi.spyOn(onboardingDataSource, 'listMyOnboardingRequests').mockResolvedValue([request({ status, ...dates })])

      const wrapper = await mountAt('/my-requests')

      const row = wrapper.get('[data-testid="my-request-row"]')
      expect(row.get('[data-testid="my-request-meta"]').text()).toMatch(new RegExp(`^[0-9a-f]{8} · ${verb} `))
      expect(row.text()).not.toMatch(/Ref/)
    })

    it('says Sent back on the sent-back card, dated by the last update', async () => {
      vi.spyOn(onboardingDataSource, 'listMyOnboardingRequests').mockResolvedValue([
        request({ status: 'SentBack', submittedAt: '2026-07-01T00:00:00.000Z', updatedAt: '2026-07-05T00:00:00.000Z' }),
      ])

      const wrapper = await mountAt('/my-requests')

      expect(wrapper.get('[data-testid="my-application-reference"]').text()).toMatch(/Sent back /)
    })

    it('keeps the row horizontal below the desktop breakpoint, the link last on the right', async () => {
      vi.spyOn(onboardingDataSource, 'listMyOnboardingRequests').mockResolvedValue([request({})])

      const wrapper = await mountAt('/my-requests')

      const row = wrapper.get('[data-testid="my-request-row"]')
      expect(row.classes()).toContain('flex')
      expect(row.classes()).toContain('items-center')
      expect(row.classes()).not.toContain('flex-col')
      expect(row.element.lastElementChild?.textContent?.trim()).toBe('View →')
    })
  })

  describe('drop alignment', () => {
    const closed = (over: Partial<OnboardingRequest> = {}): OnboardingRequest => wire.onboardingRequest({
      id: 'abcdef12-0000-4000-8000-000000000001',
      status: 'Approved',
      createdAt: '2026-07-01T00:00:00.000Z',
      legalName: 'Closed B.V.',
      applicantName: 'Test',
      applicantEmail: 'test@example.com',
      intakeCountry: 'NL',
      submittedAt: '2026-07-01T00:00:00.000Z',
      updatedAt: '2026-07-05T00:00:00.000Z',
      ...over,
    })

    it('uses the drop heading and lead', async () => {
      const wrapper = await mountAt('/my-requests')

      expect(wrapper.get('h1').text()).toBe('Requests')
      expect(wrapper.get('h1 + p').text()).toBe('Your applications to join the association register.')
    })

    it('footer points at the public website through the existing route link', async () => {
      const wrapper = await mountAt('/my-requests')

      const footer = wrapper.get('[data-testid="my-requests-footer"]')
      expect(footer.text()).toBe('Want to register another organisation? Go to the public website')
      expect(footer.get('a').text()).toBe('public website')
      expect(footer.get('a').attributes('href')).not.toMatch(/^https?:/)
    })

    it('never shows "Ref" anywhere on the page, cards included', async () => {
      vi.spyOn(onboardingDataSource, 'listMyOnboardingRequests').mockResolvedValue([
        closed({ id: '12345678-0000-4000-8000-00000000000a', status: 'InProgress' }),
        closed(),
      ])
      const wrapper = await mountAt('/my-requests')

      expect(wrapper.findAll('[data-testid="my-application-card"]').length).toBeGreaterThan(0)
      const offenders = wrapper
        .findAll('*')
        .filter((el) => /\bRef\b/.test(el.element.textContent ?? ''))
      expect(offenders.length).toBe(0)
    })

    it('cards show the short id then the verb and date', async () => {
      vi.spyOn(onboardingDataSource, 'listMyOnboardingRequests').mockResolvedValue([
        closed({ id: '12345678-0000-4000-8000-000000000009', status: 'SentBack' }),
      ])

      const wrapper = await mountAt('/my-requests')

      expect(wrapper.get('[data-testid="my-application-reference"]').text()).toMatch(
        /^12345678 · Sent back /,
      )
    })

    it('sets the short id in its own mono element on a card and on a row', async () => {
      vi.spyOn(onboardingDataSource, 'listMyOnboardingRequests').mockResolvedValue([
        closed({ id: '12345678-0000-4000-8000-000000000009', status: 'SentBack' }),
        closed({ id: 'abcdef12-0000-4000-8000-000000000002' }),
      ])

      const wrapper = await mountAt('/my-requests')

      for (const [meta, id] of [
        ['my-application-reference', '12345678'],
        ['my-request-meta', 'abcdef12'],
      ]) {
        const line = wrapper.get(`[data-testid="${meta}"]`)
        const idElement = line.element.firstElementChild as HTMLElement
        expect(idElement.textContent).toBe(id)
        expect(idElement.classList.contains('font-mono')).toBe(true)
        expect(line.element.lastChild?.textContent).toMatch(/^ · (Sent back|Submitted) /)
      }
    })

    it('puts the chip beside the name on a closed row and starts the meta line with the short id', async () => {
      vi.spyOn(onboardingDataSource, 'listMyOnboardingRequests').mockResolvedValue([closed()])

      const wrapper = await mountAt('/my-requests')

      const row = wrapper.get('[data-testid="my-request-row"]')
      const nameLine = row.get('[data-testid="my-request-name-line"]')
      const chip = row.getComponent({ name: 'StatusChip' })
      expect(chip.element.parentElement).toBe(nameLine.element)
      expect(nameLine.get('[data-testid="my-request-name"]').text()).toBe('Closed B.V.')
      expect(row.get('[data-testid="my-request-meta"]').text()).toMatch(/^[0-9a-f]{8} · /)
    })
  })

  /**
   * A request filed against the caller's own claimed account has no wizard to
   * open yet: its row reads Review and leaves the question to the confirmation modal.
   */
  describe('requests awaiting holder confirmation', () => {
    beforeEach(() => vi.restoreAllMocks())

    it('labels an awaiting card Review and opens no wizard', async () => {
      const [first, second] = seedMockAwaitingHolderRequests(2)
      const wrapper = await mountAt('/my-requests')
      const store = useMyRequestsStore()
      const push = vi.spyOn(router, 'push')
      push.mockClear()

      await wrapper
        .get(`[data-testid="my-application-card"][data-request-id="${second!.id}"]`)
        .get('[data-testid="my-application-continue"]')
        .trigger('click')

      expect(
        wrapper
          .get(`[data-testid="my-application-card"][data-request-id="${second!.id}"]`)
          .get('[data-testid="my-application-continue"]')
          .text(),
      ).toContain('Review')
      expect(store.awaitingHolder.map((request) => request.id)).toEqual([first!.id, second!.id])
      expect(push).not.toHaveBeenCalled()
    })

    it.each([
      ['en-GB', 'Review'],
      ['nl-NL', 'Bekijken'],
      ['de-DE', 'Prüfen'],
    ] as const)('reads %s on an awaiting card', async (locale, label) => {
      const [first] = seedMockAwaitingHolderRequests(1)
      const wrapper = await mountAt('/my-requests')
      i18n.global.locale.value = locale
      await flushPromises()

      const action = wrapper
        .get(`[data-testid="my-application-card"][data-request-id="${first!.id}"]`)
        .get('[data-testid="my-application-continue"]')
      expect(action.text()).toContain(label)
      i18n.global.locale.value = 'en-GB'
    })

    it('shows a declined request as Cancelled in the list', async () => {
      const [awaiting] = seedMockAwaitingHolderRequests(1)
      const wrapper = await mountAt('/my-requests')
      const store = useMyRequestsStore()

      await store.answerHolder([{ requestId: awaiting!.id!, accept: false }])
      await flushPromises()

      const row = wrapper.get(`[data-testid="my-request-row"][data-request-id="${awaiting!.id}"]`)
      expect(row.get('[data-testid="my-request-name-line"]').text()).toContain('Cancelled')
    })
  })

  /**
   * The applications list is a responsive surface (TDR-CORE-0048). The prototype
   * gives it a wider content column than the wizard and the status page —
   * `--content: 880px` against their 720px — and drops both the ceiling and
   * the 36px page padding on a phone (`--content: 100%`, `--pad: 20px`).
   */
  describe('responsive content column', () => {
    it('goes full width below the desktop breakpoint and 880px above it', async () => {
      const wrapper = await mountAt('/my-requests')

      expectContentColumn(wrapper, 'my-requests', 'content')
    })
  })
})

// A withdrawn request is a plain Cancelled row.
describe('MyRequestsView cancelled request', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    resetMockOnboardingData()
    router = createRouter({ history: createMemoryHistory(), routes })
    i18n.global.locale.value = 'en-GB'
  })

  it.each([['a withdrawal', {}], ['a holder decline', { cancellationReason: 'HolderDeclined' as const }]])(
    'shows %s once, as its row, with no card above the list',
    async (_label, extra) => {
      vi.spyOn(onboardingDataSource, 'listMyOnboardingRequests').mockResolvedValueOnce([
        wire.onboardingRequest({
          createdAt: '2026-07-01T00:00:00.000Z',
          id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
          status: 'Cancelled',
          legalName: 'Cancelled B.V.',
          applicantName: 'Test',
          applicantEmail: 'test@example.com',
          intakeCountry: 'NL',
          submittedAt: '2026-07-01T00:00:00.000Z',
          updatedAt: '2026-07-02T00:00:00.000Z',
          ...extra,
        }),
      ])

      const wrapper = await mountAt('/my-requests')

      expect(wrapper.find('[data-testid="my-application-card"]').exists()).toBe(false)
      expect(wrapper.text().match(/Cancelled B\.V\./g)).toHaveLength(1)
      expect(wrapper.get('[data-request-id="dddddddd-dddd-4ddd-8ddd-dddddddddddd"]').text()).toContain('Cancelled')
    },
  )

  it('carries the reason through the mock when the owner declines a request filed against their account', async () => {
    const [awaiting] = seedMockAwaitingHolderRequests(1)
    await onboardingDataSource.declineHolderOnboardingRequest(awaiting!.id!)

    const mine = await onboardingDataSource.listMyOnboardingRequests()

    expect(mine.find((request) => request.id === awaiting!.id)?.cancellationReason).toBe('HolderDeclined')
  })
})
