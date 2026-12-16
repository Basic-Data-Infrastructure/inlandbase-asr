import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'

import DashboardView from '@basic-data-infrastructure/admin-portal/views/admin/DashboardView.vue'
import { routes } from '@/router'
import { i18n } from '@/i18n'
import {
  ApiError,
  UpstreamTimeoutError,
  onboardingDataSource,
  type AdminOnboardingRequest,
} from '@/data'
import { resetMockOnboardingData, setMockActivity } from '@/data/mock'
import { useOnboardingRequestsStore } from '@/stores/onboardingRequests'
import { overridableApprovalBlocks } from '@/lib/checkSeverityRules'
import * as wire from '@/data/mock/wire'

const UNREACHABLE_DETAIL = 'The backend is unreachable'
const TIMEOUT_DETAIL = 'The backend did not answer in time'
const UNREACHABLE_NL = 'De server is op dit moment niet bereikbaar. Probeer het later opnieuw.'
const TIMEOUT_EN =
  'The server did not answer in time. Your action may still have been processed; check before you try again.'

let pinia: Pinia
let router: Router

async function mountDashboard() {
  router.push('/admin')
  await router.isReady()
  const wrapper = mount(DashboardView, {
    global: { plugins: [pinia, router, i18n] },
  })
  await flushPromises()
  return wrapper
}

describe('DashboardView', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-07-06T12:00:00Z'))
    resetMockOnboardingData()
    pinia = createPinia()
    setActivePinia(pinia)
    router = createRouter({ history: createMemoryHistory(), routes })
    i18n.global.locale.value = 'en-GB'
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  describe('Open tasks — one shared definition with the Needs action tab', () => {
    it('groups the NeedsReview requests into one open-task row reading how many need review', async () => {
      const flagged = (n: number): AdminOnboardingRequest => (wire.adminOnboardingRequest({
        createdAt: '2026-07-05T00:00:00.000Z',
        id: `0000000${n}-0000-4000-8000-000000000000`,
        status: 'NeedsReview',
        legalName: `Flagged Org ${n}`,
        applicantName: 'Test',
        applicantEmail: 'test@example.com',
        intakeCountry: 'NL',
        submittedAt: '2026-07-05T00:00:00.000Z',
        updatedAt: '2026-07-05T00:00:00.000Z',
        flaggedAt: '2026-07-05T12:00:00.000Z',
      }))
      vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockResolvedValueOnce([
        flagged(1),
        flagged(2),
        flagged(3),
      ])

      const wrapper = await mountDashboard()

      const rows = wrapper.findAll('[data-testid="open-task-row"]')
      expect(rows.length).toBe(1)
      expect(rows[0].text()).toContain('3 onboarding requests need review')
      expect(rows[0].attributes('href')).toBe('/admin/requests')
      expect(wrapper.find('[data-testid="open-tasks-chip"]').text()).toBe('3 open')
    })

    it('words the grouped row hint as submitted requests needing manual assessment', async () => {
      const wrapper = await mountDashboard()

      expect(wrapper.get('[data-testid="open-task-row"]').text()).toContain(
        'Submitted requests that need manual assessment',
      )
    })

    it('lands on the Needs action tab when Review → is clicked, whatever tab the queue last showed', async () => {
      const wrapper = await mountDashboard()
      const store = useOnboardingRequestsStore()
      store.activeTab = 'archived'

      await wrapper.get('[data-testid="open-task-row"]').trigger('click')
      await flushPromises()

      expect(store.activeTab).toBe('needsAction')
      expect(router.currentRoute.value.path).toBe('/admin/requests')
    })

    it('holds the Needs action requests in one grouped row, with a matching count', async () => {
      const wrapper = await mountDashboard()

      const rows = wrapper.findAll('[data-testid="open-task-row"]')
      // All three NeedsReview fixtures (Submitted and UnderReview are one state).
      expect(rows.length).toBe(1)
      expect(rows[0].text()).toContain('3 onboarding requests need review')
      expect(wrapper.find('[data-testid="open-tasks-chip"]').text()).toBe('3 open')
    })

    it('leads with the design-drop sentence', async () => {
      const wrapper = await mountDashboard()

      expect(wrapper.text()).toContain(
        'Track onboarding progress and handle the requests that need your attention.',
      )
    })

    it('links the grouped row to the requests queue', async () => {
      const wrapper = await mountDashboard()

      expect(wrapper.get('[data-testid="open-task-row"]').attributes('href')).toBe('/admin/requests')
    })

    it('promotes an overdue OPEN-tab request into Open tasks, which a needs-review-only count would miss', async () => {
      // A SentBack request, live but untouched for 10 days — over the 7-day
      // overdue threshold — promoted out of Open into Needs action (DELTA-2026086
      // §5), even though its own status is not NeedsReview.
      const overdue: AdminOnboardingRequest = wire.adminOnboardingRequest({
        createdAt: '2026-06-20T00:00:00.000Z',
        id: '99999999-9999-4999-8999-999999999999',
        status: 'SentBack',
        legalName: 'Stale Sent-Back Ltd',
        applicantName: 'Test',
        applicantEmail: 'test@example.com',
        intakeCountry: 'NL',
        submittedAt: '2026-06-20T00:00:00.000Z',
        updatedAt: '2026-06-20T00:00:00.000Z',
      })
      vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockResolvedValueOnce([
        overdue,
        ...(await onboardingDataSource.listOnboardingRequests()),
      ])

      const wrapper = await mountDashboard()

      expect(wrapper.text()).toContain('Stale Sent-Back Ltd')
      expect(wrapper.find('[data-testid="open-tasks-chip"]').text()).toBe('4 open')
    })

    it('shows a quiet empty state when nothing needs review', async () => {
      // Every fixture row here is already NeedsReview — Submitted and UnderReview are
      // one state — so approve reaches them directly, with no separate admin
      // claim step in between. Each carries a standing overridable block, so the
      // approve has to waive it (COMP-913); emptying the queue is all this spec
      // wants from them. The stuck request's company decision is seeded flagged
      // No, which the service refuses to promote, so it is answered Yes first.
      await onboardingDataSource.verifyDecision(
        '12121212-1212-4121-8121-121212121212',
        'valid-registered-company',
        'Register checked by hand.',
      )
      for (const id of [
        '11111111-1111-1111-1111-111111111111',
        '22222222-2222-2222-2222-222222222222',
        '12121212-1212-4121-8121-121212121212',
      ]) {
        const evaluation = await onboardingDataSource.getEvaluation(id)
        await onboardingDataSource.approve(
          id,
          'All checks satisfied.',
          overridableApprovalBlocks(evaluation?.checks ?? []).map((check) => ({
            checkId: check.checkId!,
            reason: 'All checks satisfied.',
          })),
        )
      }

      const wrapper = await mountDashboard()

      expect(wrapper.find('[data-testid="open-task-row"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="open-tasks-empty"]').exists()).toBe(true)
      expect(wrapper.text()).toContain('Nothing needs review right now.')
    })
  })

  describe('Recent activity — recorded events, never values derived from status', () => {
    it('renders recorded events newest first, with the legal name and a status phrase', async () => {
      setMockActivity('11111111-1111-1111-1111-111111111111', [
        wire.onboardingActivity({ kind: 'flagged', actor: null, occurredAt: '2026-07-06T09:00:00.000Z', reason: 'Needs a second look' }),
      ])
      setMockActivity('22222222-2222-2222-2222-222222222222', [
        wire.onboardingActivity({ kind: 'note-added', actor: null, occurredAt: '2026-07-05T09:00:00.000Z', reason: 'Called the applicant' }),
      ])

      const wrapper = await mountDashboard()

      const rows = wrapper.findAll('[data-testid="activity-row"]')
      expect(rows.length).toBe(2)
      expect(rows[0].text()).toContain('Acme Logistics B.V.')
      expect(rows[1].text()).toContain('Nordwind Fracht GmbH')
    })

    it('renders a note-added event with no status change alongside a flagged event', async () => {
      setMockActivity('11111111-1111-1111-1111-111111111111', [
        wire.onboardingActivity({ kind: 'flagged', actor: null, occurredAt: '2026-07-06T09:00:00.000Z', reason: 'Flag reason' }),
        wire.onboardingActivity({ kind: 'note-added', actor: null, occurredAt: '2026-07-06T08:00:00.000Z', reason: 'A note' }),
      ])

      const wrapper = await mountDashboard()

      const rows = wrapper.findAll('[data-testid="activity-row"]')
      expect(rows.length).toBe(2)
      expect(rows[0].text()).toContain('Flagged')
      expect(rows[1].text()).toContain('Note added')
    })

    it('never shows an approved request that carries no recorded activity of its own', async () => {
      // 44444444 is Approved in the fixtures but nothing has ever recorded an
      // event against it in this test — a status-derived feed would show it
      // anyway ("was approved"); the recorded-events feed must not.
      const wrapper = await mountDashboard()

      expect(wrapper.text()).not.toContain('Rotterdam Freight Union B.V.')
    })

    it('shows a quiet empty state when nothing has been recorded yet', async () => {
      const wrapper = await mountDashboard()

      expect(wrapper.find('[data-testid="activity-row"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="recent-activity-empty"]').exists()).toBe(true)
    })
  })

  it('offers the New request action routed to the intake form', async () => {
    const wrapper = await mountDashboard()

    const action = wrapper.find('[data-testid="action-new-request"]')
    expect(action.text()).toContain('New request')
    expect(action.attributes('href')).toBe('/admin/requests/new')
  })

  it('says why the queue could not be fetched instead of showing zero counts', async () => {
    vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockRejectedValueOnce(
      new ApiError(502, UNREACHABLE_DETAIL, 'upstream-unreachable'),
    )

    const wrapper = await mountDashboard()

    const banner = wrapper.find('[data-testid="load-error"]')
    expect(banner.text()).toContain('The onboarding queue could not be loaded')
    expect(banner.text()).toContain('The server cannot be reached right now.')
  })

  it('shows an unreachable backend in Dutch and a timed-out one in English, never the backend\'s detail', async () => {
    vi.spyOn(onboardingDataSource, 'listOnboardingRequests')
      .mockRejectedValueOnce(new ApiError(502, UNREACHABLE_DETAIL, 'upstream-unreachable'))
      .mockRejectedValueOnce(new UpstreamTimeoutError(TIMEOUT_DETAIL))
    i18n.global.locale.value = 'nl-NL'

    const wrapper = await mountDashboard()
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

  describe('Open tasks while the requests load', () => {
    it('shows a loading state and neither the empty text nor the count chip until the requests have loaded', async () => {
      vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockReturnValue(new Promise(() => {}))
      const wrapper = await mountDashboard()

      expect(wrapper.find('[data-testid="open-tasks-loading"]').exists()).toBe(true)
      expect(wrapper.find('[data-testid="open-tasks-empty"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="open-tasks-chip"]').exists()).toBe(false)
      expect(wrapper.text()).not.toContain('Nothing needs review right now.')
    })

    it('lists no open task from a single-row read while the first list read is pending', async () => {
      vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockReturnValue(new Promise(() => {}))
      vi.spyOn(onboardingDataSource, 'getOnboardingRequest').mockResolvedValue({
        id: '99999999-9999-9999-9999-999999999999',
        legalName: 'Fresh BV',
        status: 'NeedsReview',
      } as never)
      const store = useOnboardingRequestsStore(pinia)
      await store.refreshOne('99999999-9999-9999-9999-999999999999')
      const wrapper = await mountDashboard()

      expect(store.requests.length).toBe(1)
      expect(wrapper.find('[data-testid="open-tasks-loading"]').exists()).toBe(true)
      expect(wrapper.findAll('[data-testid="open-task-row"]').length).toBe(0)
      expect(wrapper.find('[data-testid="open-tasks-chip"]').exists()).toBe(false)
    })

    it('shows the empty text and a 0 chip once loaded with no open tasks', async () => {
      vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockResolvedValue([])
      const wrapper = await mountDashboard()

      expect(wrapper.find('[data-testid="open-tasks-loading"]').exists()).toBe(false)
      expect(wrapper.get('[data-testid="open-tasks-empty"]').text()).toBe('Nothing needs review right now.')
      expect(wrapper.get('[data-testid="open-tasks-chip"]').text()).toBe('0 open')
    })

    it('shows neither the empty text, the chip nor the loading line when the first read fails', async () => {
      vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockRejectedValue(
        new ApiError(502, UNREACHABLE_DETAIL, 'upstream-unreachable'),
      )
      const wrapper = await mountDashboard()

      expect(wrapper.find('[data-testid="load-error"]').exists()).toBe(true)
      expect(wrapper.find('[data-testid="open-tasks-empty"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="open-tasks-chip"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="open-tasks-loading"]').exists()).toBe(false)
      expect(wrapper.text()).not.toContain('Nothing needs review right now.')
    })
  })
})
