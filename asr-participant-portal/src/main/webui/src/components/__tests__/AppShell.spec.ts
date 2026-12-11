import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import PrimeVue from 'primevue/config'

import AppShell from '../AppShell.vue'
import { routes } from '@/router'
import { i18n } from '@/i18n'
import { fetchCurrentUser, reauthenticate, refreshSession, updateLocale, type CurrentUser } from '@/auth'
import { resetSessionRecovery } from '@/auth/sessionRecovery'
import { APP_ERROR_PATH } from '@/router/paths'
import {
  resetMockOnboardingData,
  seedMockAwaitingHolderRequests,
  setMockParticipantSummaries,
} from '@/data/mock'
import {
  PARTICIPANT_ID,
  PARTICIPANT_SUMMARIES_MULTI,
  PARTICIPANT_SUMMARIES_SINGLE,
  SECOND_PARTICIPANT_ID,
} from '@/data/mock/participantFixtures'
import { ConflictError, onboardingDataSource, type OnboardingRequest } from '@/data'
import { useSessionKeepAlive } from '@/composables/useSessionKeepAlive'
import { CANCELLED_NOTICE_MS, useMyRequestsStore } from '@/stores/myRequests'
import { IDENTITY_RETRY_DELAY_MS, useAuthStore } from '@/stores/auth'

// Every call hands out its own copy of the entry list, so two consumers that
// each made their own call would hold different arrays. The spy counts calls.
const navCalls = vi.hoisted(() => ({ count: 0 }))
vi.mock('@/composables/useNavEntries', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/composables/useNavEntries')>()
  const { computed } = await import('vue')
  return {
    ...original,
    useNavEntries: () => {
      navCalls.count++
      const real = original.useNavEntries()
      return computed(() => ({ ...real.value, sidebarEntries: [...real.value.sidebarEntries] }))
    },
  }
})

const actualAuth = await vi.importActual<typeof import('@/auth')>('@/auth')

vi.mock('@/auth', () => ({
  fetchCurrentUser: vi.fn(),
  updateLocale: vi.fn().mockResolvedValue(undefined),
  reauthenticate: vi.fn(),
  refreshSession: vi.fn().mockResolvedValue('refreshed'),
}))

const keepAliveStart = vi.fn()
const keepAliveStop = vi.fn()

// AppShell imports useSessionKeepAlive directly, with no injection point, so
// the only way to observe its lifecycle wiring from a mount test is through
// this module mock — the composable itself is unit-tested separately.
vi.mock('@/composables/useSessionKeepAlive', () => ({
  useSessionKeepAlive: vi.fn(() => ({ start: keepAliveStart, stop: keepAliveStop })),
}))

let pinia: Pinia
let router: Router

async function mountShell(path = '/my-requests', { attach = false } = {}) {
  router.push(path)
  await router.isReady()
  const wrapper = mount(AppShell, {
    global: { plugins: [pinia, router, i18n, PrimeVue] },
    ...(attach ? { attachTo: document.body } : {}),
  })
  await flushPromises()
  return wrapper
}

describe('AppShell', () => {
  beforeEach(() => {
    pinia = createPinia()
    setActivePinia(pinia)
    router = createRouter({ history: createMemoryHistory(), routes })
    i18n.global.locale.value = 'en-GB'
    vi.mocked(fetchCurrentUser).mockResolvedValue({ name: 'Kees', roles: ['requestor'] })
    keepAliveStart.mockClear()
    keepAliveStop.mockClear()
    vi.mocked(useSessionKeepAlive).mockClear()
  })

  // AppShell is the one place the session keep-alive is started and stopped;
  // this pins that mount/unmount contract.
  it('starts the session keep-alive on mount and stops it on unmount', async () => {
    const wrapper = await mountShell('/my-requests')

    expect(useSessionKeepAlive).toHaveBeenCalledTimes(1)
    // The currentPath option is load-bearing: without it the composable falls
    // back to window.location.pathname and a recovery redirect loses the SPA
    // route whenever the path carries a hash or a query.
    expect(vi.mocked(useSessionKeepAlive).mock.calls[0][0]?.currentPath?.()).toBe('/my-requests')
    expect(keepAliveStart).toHaveBeenCalledTimes(1)
    expect(keepAliveStop).not.toHaveBeenCalled()

    wrapper.unmount()

    expect(keepAliveStop).toHaveBeenCalledTimes(1)
  })

  it('lays out the topbar above the routed screen', async () => {
    const wrapper = await mountShell()

    expect(wrapper.findComponent({ name: 'AppTopbar' }).exists()).toBe(true)
    expect(wrapper.find('main').exists()).toBe(true)
  })

  // One shell serves every signed-in audience. The root still carries an
  // audience-named test id, which the end-to-end drivers anchor on and which
  // means which space the caller is in.
  it('keeps naming the audience on its root, for the same shell', async () => {
    const applicant = await mountShell('/my-requests')
    expect(applicant.find('[data-testid="applicant-shell"]').exists()).toBe(true)

    const participant = await mountShell('/participant/profile')
    expect(participant.find('[data-testid="participant-shell"]').exists()).toBe(true)
  })

  it('renders the routed screen inside the content zone', async () => {
    const wrapper = await mountShell()

    expect(wrapper.find('main').findComponent({ name: 'MyRequestsView' }).exists()).toBe(true)
  })

  // COMP-1183: the frame must be pinned to the viewport height (so the
  // account-menu trigger in the topbar stays reachable without scrolling), and
  // the main column — not the frame — must be the one that scrolls with the page.
  it('pins the shell to the viewport height and makes the main column the scrolling one', async () => {
    const wrapper = await mountShell()

    const root = wrapper.find('[data-testid="applicant-shell"]')
    expect(root.classes()).toContain('h-dvh')
    expect(root.classes()).not.toContain('min-h-screen')

    expect(wrapper.find('main').classes()).toContain('overflow-y-auto')
  })

  it('renders the OrgChip in the topbar and the sidebar beside the routed screen in the participant layout', async () => {
    const wrapper = await mountShell('/participant/profile')

    expect(wrapper.findComponent({ name: 'AppTopbar' }).findComponent({ name: 'OrgChip' }).exists()).toBe(
      true,
    )
    expect(wrapper.findComponent({ name: 'ParticipantSidebar' }).exists()).toBe(true)
    expect(wrapper.find('main').findComponent({ name: 'ParticipantSidebar' }).exists()).toBe(false)
  })

  /**
   * A suspended participant sees one amber banner above every participant
   * screen; an active one sees none.
   */
  describe('participant suspension banner', () => {
    const BANNER = '[data-testid="participant-suspended-banner"]'
    const setStatus = (status: 'Active' | 'Suspended') =>
      setMockParticipantSummaries([{ ...PARTICIPANT_SUMMARIES_SINGLE[0]!, status }])

    afterEach(() => {
      setMockParticipantSummaries([...PARTICIPANT_SUMMARIES_SINGLE])
      const details = onboardingDataSource.getMySystemDetails
      if (vi.isMockFunction(details)) details.mockRestore()
    })

    it.each(['/participant', '/participant/profile', '/participant/systems'])(
      'shows the banner for a suspended participant on %s',
      async (path) => {
        setStatus('Suspended')

        const wrapper = await mountShell(path)

        expect(wrapper.get(BANNER).text()).toContain('Your participation is suspended')
      },
    )

    it.each(['/participant', '/participant/profile', '/participant/systems'])(
      'shows no banner for an active participant on %s',
      async (path) => {
        setStatus('Active')

        const wrapper = await mountShell(path)

        expect(wrapper.find(BANNER).exists()).toBe(false)
      },
    )

    it.each([
      ['/participant', 'participant-overview'],
      ['/participant/profile', 'participant-profile'],
      ['/participant/systems', 'participant-systems'],
    ])('renders the banner inside the padded container of the screen on %s', async (path, screen) => {
      setStatus('Suspended')

      const wrapper = await mountShell(path)

      const container = wrapper.get(`[data-testid="${screen}"]`)
      expect(container.classes()).toContain('px-5')
      expect(container.find(BANNER).exists()).toBe(true)
    })

    it('draws the banner as a bordered, rounded amber card with an icon well left of the text', async () => {
      setStatus('Suspended')

      const wrapper = await mountShell('/participant')

      const banner = wrapper.get(BANNER)
      for (const cls of ['border', 'rounded-card', 'bg-status-review-soft']) expect(banner.classes()).toContain(cls)
      const well = banner.get('[data-testid="participant-suspended-banner-icon"]')
      expect(well.classes().some((cls) => cls.startsWith('bg-'))).toBe(true)
      expect(well.get('svg').attributes('aria-hidden')).toBe('true')
      expect(banner.element.firstElementChild).toBe(well.element)
    })

    it('carries the drop copy', async () => {
      setStatus('Suspended')

      const wrapper = await mountShell('/participant')

      const banner = wrapper.get(BANNER)
      expect(banner.get('[data-testid="participant-suspended-banner-title"]').text()).toBe(
        'Your participation is suspended',
      )
      expect(banner.get('[data-testid="participant-suspended-banner-body"]').text()).toBe(
        "Your organisation's access to the Connected Trade Network is currently suspended. You are not able to use CTN while the suspension is in place. Contact the ASR team to discuss the next steps for your organisation.",
      )
    })

    it('speaks Dutch and German', async () => {
      setStatus('Suspended')
      try {
        i18n.global.locale.value = 'nl-NL'
        expect((await mountShell('/participant')).get(BANNER).text()).toContain('Uw deelname is geschorst')
        i18n.global.locale.value = 'de-DE'
        expect((await mountShell('/participant')).get(BANNER).text()).toContain('Ihre Teilnahme ist gesperrt')
      } finally {
        i18n.global.locale.value = 'en-GB'
      }
    })

    it('shows the banner on system detail for the participant that owns the system, with two participants held', async () => {
      setMockParticipantSummaries([...PARTICIPANT_SUMMARIES_MULTI])
      const systemId = '00000000-0000-4000-8000-000000000c01'
      const owned = await onboardingDataSource.getMySystemDetails(systemId)
      vi.spyOn(onboardingDataSource, 'getMySystemDetails').mockResolvedValue({
        ...owned!,
        participantId: SECOND_PARTICIPANT_ID,
      })

      const wrapper = await mountShell(`/participant/systems/detail/${systemId}`)

      expect(wrapper.find(BANNER).exists()).toBe(true)
    })

    it('shows no banner on system detail when the owning participant is active, even if another is suspended', async () => {
      setMockParticipantSummaries([...PARTICIPANT_SUMMARIES_MULTI])
      const systemId = '00000000-0000-4000-8000-000000000c01'
      const owned = await onboardingDataSource.getMySystemDetails(systemId)
      vi.spyOn(onboardingDataSource, 'getMySystemDetails').mockResolvedValue({ ...owned!, participantId: PARTICIPANT_ID })

      const wrapper = await mountShell(`/participant/systems/detail/${systemId}`)

      expect(wrapper.find(BANNER).exists()).toBe(false)
    })
  })

  /**
   * The shell decision (2026-09-21 drop): a topbar for every signed-in caller,
   * a sidebar only for a caller who holds an accepted organisation, and a dot on
   * the Requests icon exactly while a request awaits the applicant's answer.
   */
  describe('shell decision', () => {
    const awaiting = [{ id: 'r1', status: 'SentBack' }] as never
    const notAwaiting = [{ id: 'r1', status: 'InProgress' }] as never

    afterEach(() => {
      setMockParticipantSummaries([...PARTICIPANT_SUMMARIES_SINGLE])
      const list = onboardingDataSource.listMyOnboardingRequests
      if (vi.isMockFunction(list)) list.mockRestore()
    })

    it('gives an applicant with no accepted organisation the topbar and no sidebar element at all', async () => {
      setMockParticipantSummaries([])

      const wrapper = await mountShell('/my-requests')

      expect(wrapper.find('[data-testid="app-topbar"]').exists()).toBe(true)
      expect(wrapper.find('[data-testid="participant-sidebar"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="participant-nav-overview"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="org-chip"]').exists()).toBe(false)
    })

    it('gives a participant the topbar with brand, org chip, Requests icon and account trigger, and the sidebar', async () => {
      const wrapper = await mountShell('/participant')

      const topbar = wrapper.get('[data-testid="app-topbar"]')
      expect(topbar.find('[data-testid="nav-brand"]').exists()).toBe(true)
      expect(topbar.find('[data-testid="org-chip"]').exists()).toBe(true)
      expect(topbar.find('[data-testid="nav-my-requests"]').exists()).toBe(true)
      expect(topbar.find('[data-testid="nav-account-trigger"]').exists()).toBe(true)
      const sidebar = wrapper.get('[data-testid="participant-sidebar"]')
      expect(sidebar.findAll('a').map((link) => link.text())).toEqual([
        'Overview',
        'Organisation',
        'Systems',
      ])
    })

    it('shows the dot on the Requests icon while a request awaits the answer of a participant', async () => {
      vi.spyOn(onboardingDataSource, 'listMyOnboardingRequests').mockResolvedValue(awaiting)

      const wrapper = await mountShell('/participant')

      expect(wrapper.find('[data-testid="nav-requests-dot"]').exists()).toBe(true)
    })

    it('shows no dot while no request awaits the answer', async () => {
      vi.spyOn(onboardingDataSource, 'listMyOnboardingRequests').mockResolvedValue(notAwaiting)

      const wrapper = await mountShell('/participant')

      expect(wrapper.find('[data-testid="nav-my-requests"]').exists()).toBe(true)
      expect(wrapper.find('[data-testid="nav-requests-dot"]').exists()).toBe(false)
    })

    it('feeds the sidebar and the compact menu from one entry list', async () => {
      navCalls.count = 0
      const wrapper = await mountShell('/participant')

      const sidebar = wrapper.findComponent({ name: 'ParticipantSidebar' })
      const topbar = wrapper.findComponent({ name: 'AppTopbar' })
      expect(navCalls.count).toBe(1)
      expect(sidebar.props('entries')).toBe(topbar.props('menuEntries'))
      expect(sidebar.props('entries')).toHaveLength(3)
    })

    it('navigates to the Requests list when the icon is clicked', async () => {
      const wrapper = await mountShell('/participant')

      await wrapper.get('[data-testid="nav-my-requests"]').trigger('click')
      await flushPromises()

      expect(router.currentRoute.value.path).toBe('/my-requests')
    })
  })

  /**
   * Requests filed against the caller's own claimed account: the shell asks
   * the owner about them on every signed-in page, and the Requests dot follows
   * what is still unanswered.
   */
  describe('holder confirmation', () => {
    const MODAL = '[data-testid="holder-confirmation-modal"]'
    const DOT = '[data-testid="nav-requests-dot"]'

    beforeEach(() => resetMockOnboardingData())
    afterEach(() => {
      resetMockOnboardingData()
      vi.restoreAllMocks()
    })

    /** Narrows the caller's list to the seeded awaiting requests, so the seeded SentBack fixture cannot light the dot. */
    function onlyHolderRequests() {
      const list = onboardingDataSource.listMyOnboardingRequests.bind(onboardingDataSource)
      vi.spyOn(onboardingDataSource, 'listMyOnboardingRequests').mockImplementation(async () =>
        (await list()).filter((request) => request.id?.startsWith('aaaa0000')),
      )
    }

    it('renders the modal after mount for one awaiting request, wherever the caller landed', async () => {
      seedMockAwaitingHolderRequests(1)

      const wrapper = await mountShell('/participant')

      expect(wrapper.get('[data-testid="holder-modal-title"]').text()).toBe(
        'New application linked to your account',
      )
      expect(wrapper.get('[data-testid="holder-modal-body"]').text()).toBe(
        'This registration was submitted on your behalf using your email address. Confirm whether it belongs to your account.',
      )
      expect(wrapper.get('[data-testid="holder-modal-country"]').text()).toBe('Netherlands')
      expect(wrapper.get('[data-testid="holder-modal-kvk"]').text()).toBe('70000001')
      expect(wrapper.get('[data-testid="holder-modal-accept"]').text()).toBe('Yes, add to my account')
      expect(wrapper.get('[data-testid="holder-modal-deny"]').text()).toBe('No, this is not mine')
    })

    it('renders no modal when no request awaits an answer', async () => {
      const wrapper = await mountShell('/participant')

      expect(wrapper.find(MODAL).exists()).toBe(false)
    })

    it('stays open on Escape and on a backdrop click', async () => {
      seedMockAwaitingHolderRequests(1)
      const wrapper = await mountShell('/my-requests')

      await wrapper.get(MODAL).trigger('keydown', { key: 'Escape' })
      await wrapper.get(MODAL).trigger('click')

      expect(wrapper.find(MODAL).exists()).toBe(true)
    })

    it('lights the Requests dot for an awaiting request and puts it out once none remain', async () => {
      seedMockAwaitingHolderRequests(1)
      onlyHolderRequests()
      const wrapper = await mountShell('/participant')
      expect(wrapper.find(DOT).exists()).toBe(true)

      await wrapper.get('[data-testid="holder-modal-deny"]').trigger('click')
      await flushPromises()

      expect(wrapper.find(DOT).exists()).toBe(false)
      expect(wrapper.find(MODAL).exists()).toBe(false)
    })

    it('lands on the Requests list with the added notice after a confirm, whichever page it came from', async () => {
      seedMockAwaitingHolderRequests(1)
      const wrapper = await mountShell('/participant')

      await wrapper.get('[data-testid="holder-modal-accept"]').trigger('click')
      await flushPromises()

      expect(router.currentRoute.value.path).toBe('/my-requests')
      expect(wrapper.get('[data-testid="holder-toast"]').text()).toContain(
        'Holder Request 1 B.V. was added to your applications.',
      )
    })

    it('reads both outcomes back when several were answered', async () => {
      const seeded = seedMockAwaitingHolderRequests(2)
      const ids = seeded.map((request) => request.id!)
      const confirm = vi.spyOn(onboardingDataSource, 'confirmHolderOnboardingRequest')
      const decline = vi.spyOn(onboardingDataSource, 'declineHolderOnboardingRequest')
      const wrapper = await mountShell('/participant')

      await wrapper.findAll('[data-testid="holder-pick-no"]')[1]!.trigger('click')
      await wrapper.get('[data-testid="holder-modal-confirm"]').trigger('click')
      await flushPromises()

      expect(confirm).toHaveBeenCalledExactlyOnceWith(ids[0])
      expect(decline).toHaveBeenCalledExactlyOnceWith(ids[1])
      expect(wrapper.get('[data-testid="holder-toast"]').text()).toContain(
        'Holder Request 1 B.V. was added to your applications. Holder Request 2 B.V. was removed from your account.',
      )
    })

    it.each([
      ['accept', 'confirmHolderOnboardingRequest'],
      ['deny', 'declineHolderOnboardingRequest'],
    ] as const)('stays open on the same page when the %s call is refused', async (button, method) => {
      vi.spyOn(onboardingDataSource, method).mockRejectedValueOnce(new ConflictError('already answered'))
      seedMockAwaitingHolderRequests(1)
      const wrapper = await mountShell('/participant')

      await wrapper.get(`[data-testid="holder-modal-${button}"]`).trigger('click')
      await flushPromises()

      expect(wrapper.find(MODAL).exists()).toBe(true)
      expect(wrapper.find('[data-testid="holder-modal-error"]').exists()).toBe(true)
      expect(router.currentRoute.value.path).toBe('/participant')
    })

    it('stays open on the same page when a later call in the batch is refused', async () => {
      vi.spyOn(onboardingDataSource, 'declineHolderOnboardingRequest').mockRejectedValueOnce(
        new ConflictError('already answered'),
      )
      const [, second] = seedMockAwaitingHolderRequests(2)
      const wrapper = await mountShell('/participant')

      await wrapper.findAll('[data-testid="holder-pick-no"]')[1]!.trigger('click')
      await wrapper.get('[data-testid="holder-modal-confirm"]').trigger('click')
      await flushPromises()

      expect(wrapper.find(MODAL).exists()).toBe(true)
      expect(wrapper.find('[data-testid="holder-modal-error"]').exists()).toBe(true)
      expect(router.currentRoute.value.path).toBe('/participant')
      const rows = wrapper.findAll('[data-testid="holder-modal-row"]')
      expect(rows.map((row) => row.attributes('data-request-id'))).toEqual([second!.id])
    })

    it('stops at the first refused call and leaves the later requests unanswered', async () => {
      vi.spyOn(onboardingDataSource, 'confirmHolderOnboardingRequest').mockRejectedValueOnce(
        new ConflictError('already answered'),
      )
      const decline = vi.spyOn(onboardingDataSource, 'declineHolderOnboardingRequest')
      seedMockAwaitingHolderRequests(2)
      const wrapper = await mountShell('/participant')

      await wrapper.findAll('[data-testid="holder-pick-no"]')[1]!.trigger('click')
      await wrapper.get('[data-testid="holder-modal-confirm"]').trigger('click')
      await flushPromises()

      expect(decline).not.toHaveBeenCalled()
      expect(wrapper.find(MODAL).exists()).toBe(true)
      expect(wrapper.find('[data-testid="holder-modal-error"]').exists()).toBe(true)
    })

    describe('after a refused answer', () => {
      it('reloads, so a request answered elsewhere is no longer offered', async () => {
        const [row] = seedMockAwaitingHolderRequests(1)
        const wrapper = await mountShell('/participant')
        await onboardingDataSource.confirmHolderOnboardingRequest(row!.id!)

        await wrapper.get('[data-testid="holder-modal-accept"]').trigger('click')
        await flushPromises()

        expect(wrapper.find(MODAL).exists()).toBe(false)
      })

      it('goes to the requests list with the already-answered notice when nothing is left awaiting', async () => {
        const [row] = seedMockAwaitingHolderRequests(1)
        const wrapper = await mountShell('/participant')
        await onboardingDataSource.confirmHolderOnboardingRequest(row!.id!)

        await wrapper.get('[data-testid="holder-modal-accept"]').trigger('click')
        await flushPromises()

        expect(router.currentRoute.value.path).toBe('/my-requests')
        expect(wrapper.get('[data-testid="holder-toast"]').text()).toBe(
          'One or more requests no longer require your confirmation. The list has been updated. ×',
        )
      })

      it('speaks the nothing-saved notice in Dutch', async () => {
        vi.mocked(updateLocale).mockResolvedValue(undefined)
        const [row] = seedMockAwaitingHolderRequests(1)
        const wrapper = await mountShell('/participant')
        try {
          i18n.global.locale.value = 'nl-NL'
          await onboardingDataSource.confirmHolderOnboardingRequest(row!.id!)

          await wrapper.get('[data-testid="holder-modal-accept"]').trigger('click')
          await flushPromises()

          expect(wrapper.get('[data-testid="holder-toast"]').text()).toBe(
            'Een of meer aanvragen hebben uw bevestiging niet meer nodig. De lijst is bijgewerkt. ×',
          )
        } finally {
          i18n.global.locale.value = 'en-GB'
        }
      })

      it('speaks the saved-first notice in Dutch without a doubled full stop', async () => {
        vi.mocked(updateLocale).mockResolvedValue(undefined)
        const [first, second] = seedMockAwaitingHolderRequests(2)
        const wrapper = await mountShell('/participant')
        try {
          i18n.global.locale.value = 'nl-NL'
          await onboardingDataSource.confirmHolderOnboardingRequest(second!.id!)

          await wrapper.get('[data-testid="holder-modal-confirm"]').trigger('click')
          await flushPromises()

          expect(wrapper.get('[data-testid="holder-toast"]').text()).toBe(
            `${first!.legalName} is toegevoegd aan uw aanvragen. Een of meer aanvragen hebben uw bevestiging niet meer nodig. De lijst is bijgewerkt. ×`,
          )
        } finally {
          i18n.global.locale.value = 'en-GB'
        }
      })

      it('reads back what was added before the refusal that left nothing awaiting', async () => {
        const [first, second] = seedMockAwaitingHolderRequests(2)
        const wrapper = await mountShell('/participant')
        await onboardingDataSource.confirmHolderOnboardingRequest(second!.id!)

        await wrapper.get('[data-testid="holder-modal-confirm"]').trigger('click')
        await flushPromises()

        expect(router.currentRoute.value.path).toBe('/my-requests')
        expect(wrapper.get('[data-testid="holder-toast"]').text()).toBe(
          `${first!.legalName} was added to your applications. One or more requests no longer require your confirmation. The list has been updated. ×`,
        )
      })

      it('stays put and shows the error when the refusal leaves requests awaiting', async () => {
        const [first] = seedMockAwaitingHolderRequests(2)
        const wrapper = await mountShell('/participant')
        await onboardingDataSource.confirmHolderOnboardingRequest(first!.id!)

        await wrapper.get('[data-testid="holder-modal-confirm"]').trigger('click')
        await flushPromises()

        expect(router.currentRoute.value.path).toBe('/participant')
        expect(wrapper.find('[data-testid="holder-modal-error"]').exists()).toBe(true)
      })

      it('renders a later awaiting request without the stale error', async () => {
        const [row] = seedMockAwaitingHolderRequests(1)
        const wrapper = await mountShell('/participant')
        await onboardingDataSource.confirmHolderOnboardingRequest(row!.id!)
        await wrapper.get('[data-testid="holder-modal-accept"]').trigger('click')
        await flushPromises()

        seedMockAwaitingHolderRequests(1)
        await useMyRequestsStore().load({ force: true })
        await flushPromises()

        expect(wrapper.find(MODAL).exists()).toBe(true)
        expect(wrapper.find('[data-testid="holder-modal-error"]').exists()).toBe(false)
      })

      it('reads back the organisations of a refused batch and its retry together', async () => {
        const [first, second, third] = seedMockAwaitingHolderRequests(3)
        const wrapper = await mountShell('/participant')
        await onboardingDataSource.confirmHolderOnboardingRequest(second!.id!)
        await wrapper.get('[data-testid="holder-modal-confirm"]').trigger('click')
        await flushPromises()

        await wrapper.get('[data-testid="holder-modal-accept"]').trigger('click')
        await flushPromises()

        expect(router.currentRoute.value.path).toBe('/my-requests')
        expect(wrapper.get('[data-testid="holder-toast"]').text()).toBe(
          `${first!.legalName} and ${third!.legalName} were added to your applications. ×`,
        )
      })

      it('reopens without the error after the awaiting request was answered elsewhere', async () => {
        const [first, second] = seedMockAwaitingHolderRequests(2)
        const wrapper = await mountShell('/participant')
        await onboardingDataSource.confirmHolderOnboardingRequest(first!.id!)
        await wrapper.get('[data-testid="holder-modal-confirm"]').trigger('click')
        await flushPromises()
        expect(wrapper.find('[data-testid="holder-modal-error"]').exists()).toBe(true)

        await onboardingDataSource.confirmHolderOnboardingRequest(second!.id!)
        await useMyRequestsStore().load({ force: true })
        await flushPromises()
        expect(wrapper.find(MODAL).exists()).toBe(false)
        seedMockAwaitingHolderRequests(1)
        await useMyRequestsStore().load({ force: true })
        await flushPromises()

        expect(wrapper.find(MODAL).exists()).toBe(true)
        expect(wrapper.find('[data-testid="holder-modal-error"]').exists()).toBe(false)
      })

      it('does not repeat the call for a request the reload showed as answered', async () => {
        const [row] = seedMockAwaitingHolderRequests(1)
        const wrapper = await mountShell('/participant')
        await onboardingDataSource.confirmHolderOnboardingRequest(row!.id!)
        const confirm = vi.spyOn(onboardingDataSource, 'confirmHolderOnboardingRequest')

        await wrapper.get('[data-testid="holder-modal-accept"]').trigger('click')
        await flushPromises()
        const again = wrapper.find('[data-testid="holder-modal-accept"]')
        if (again.exists()) await again.trigger('click')
        await flushPromises()

        expect(confirm).toHaveBeenCalledTimes(1)
      })
    })
  })

  describe('cancelled notice', () => {
    const TOAST = '[data-testid="cancelled-toast"]'
    const ANNOUNCER = '[data-testid="notice-announcer"]'
    // A shell mounted onto document.body; unmounted here so a failed assertion cannot leak it into later tests.
    let attached: VueWrapper | undefined

    async function mountAttached(path = '/my-requests') {
      attached = await mountShell(path, { attach: true })
      return attached
    }

    beforeEach(() => resetMockOnboardingData())
    afterEach(() => {
      attached?.unmount()
      attached = undefined
      vi.useRealTimers()
      resetMockOnboardingData()
      vi.restoreAllMocks()
    })

    /**
     * Cancels the first open request the mock seeds, the way the details page does.
     * `prepare` adjusts the cached request before the cancel goes out.
     */
    async function cancelOpenRequest(prepare: (request: OnboardingRequest) => void = () => {}) {
      const store = useMyRequestsStore()
      await store.load({ force: true })
      const open = store.requests.find((request) => request.status === 'NeedsReview')!
      prepare(open)
      const ok = await store.cancel(open.id!)
      await flushPromises()
      return { ok, open }
    }

    it('names the withdrawn request after the details page confirm, and still on the list after navigating there', async () => {
      const wrapper = await mountShell('/my-requests')
      const store = useMyRequestsStore()
      await store.load({ force: true })
      const open = store.requests.find((request) => request.status === 'NeedsReview')!
      await router.push(`/my-requests/${open.id}`)
      await flushPromises()

      await wrapper.get('[data-testid="cancel-application"]').trigger('click')
      await wrapper.get('[data-testid="cancel-application-confirm"]').trigger('click')
      await flushPromises()
      expect(wrapper.get(TOAST).text()).toContain(`Application for ${open.legalName} cancelled.`)

      await router.push('/my-requests')
      await flushPromises()
      expect(router.currentRoute.value.path).toBe('/my-requests')
      expect(wrapper.get(TOAST).text()).toContain(`Application for ${open.legalName} cancelled.`)
    })

    it('announces only the notice text, not its dismiss label', async () => {
      const wrapper = await mountShell('/my-requests')
      const { open } = await cancelOpenRequest()

      const announcer = wrapper.get(ANNOUNCER)
      expect(announcer.attributes('role')).toBe('status')
      expect(announcer.text()).toBe(`Application for ${open.legalName} cancelled.`)
      expect(announcer.find('button').exists()).toBe(false)
      expect(wrapper.get(TOAST).element.closest('[role="status"]')).toBeNull()
    })

    it('closes by itself once its time is up', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      const wrapper = await mountShell('/my-requests')

      await cancelOpenRequest()
      expect(wrapper.find(TOAST).exists()).toBe(true)

      vi.advanceTimersByTime(CANCELLED_NOTICE_MS - 1)
      await flushPromises()
      expect(wrapper.find(TOAST).exists()).toBe(true)

      vi.advanceTimersByTime(1)
      await flushPromises()
      expect(wrapper.find(TOAST).exists()).toBe(false)
    })

    it('closes on dismiss before its time is up', async () => {
      const wrapper = await mountShell('/my-requests')
      await cancelOpenRequest()

      await wrapper.get('[data-testid="cancelled-toast-dismiss"]').trigger('click')

      expect(wrapper.find(TOAST).exists()).toBe(false)
    })

    it.each([
      ['its time is up', () => vi.advanceTimersByTime(CANCELLED_NOTICE_MS)],
      ['dismiss', () => (document.activeElement as HTMLElement).click()],
    ])('hands focus to the page when it closes on %s while focused', async (_how, close) => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      const wrapper = await mountAttached()
      await cancelOpenRequest()
      ;(wrapper.get('[data-testid="cancelled-toast-dismiss"]').element as HTMLElement).focus()

      close()
      await flushPromises()

      expect(wrapper.find(TOAST).exists()).toBe(false)
      expect(document.activeElement).toBe(wrapper.get('main').element)
    })

    it('hands focus to the pill still open when the focused one closes', async () => {
      const wrapper = await mountAttached()
      useMyRequestsStore().holderToast = { added: ['North Sea Logistics B.V.'], removed: [], alreadyAnswered: false }
      await cancelOpenRequest()
      ;(wrapper.get('[data-testid="cancelled-toast-dismiss"]').element as HTMLElement).focus()

      await wrapper.get('[data-testid="cancelled-toast-dismiss"]').trigger('click')
      await flushPromises()

      expect(document.activeElement).toBe(wrapper.get('[data-testid="holder-toast-dismiss"]').element)
    })

    it('falls back to the unnamed notice for a request whose name is blank', async () => {
      const wrapper = await mountShell('/my-requests')

      await cancelOpenRequest((request) => {
        request.legalName = '   '
      })

      expect(wrapper.get(TOAST).text()).toContain('Application cancelled.')
      expect(wrapper.get(TOAST).text()).not.toContain('Application for')
    })

    it('says nothing when the withdrawal is refused', async () => {
      vi.spyOn(onboardingDataSource, 'cancelMyOnboardingRequest').mockRejectedValueOnce(
        new ConflictError('already decided'),
      )
      const wrapper = await mountShell('/my-requests')

      const { ok } = await cancelOpenRequest()

      expect(ok).toBe(false)
      expect(wrapper.find(TOAST).exists()).toBe(false)
    })
  })

  /**
   * COMP-984 (2026-08-31 design drop): a display-only affordance naming the
   * organisation the participant is currently signed in as, since KC26 has no
   * client-side org switch (COMP-670/673) — the explainer exists precisely
   * because there is no button to press instead.
   */
  describe('active-organisation chip (COMP-984)', () => {
    beforeEach(() => {
      vi.mocked(fetchCurrentUser).mockResolvedValue({ name: 'Arda Yilmaz', roles: ['requestor'] })
    })

    it('renders an org chip with the active organisation name in the participant shell header', async () => {
      const wrapper = await mountShell('/participant/profile')

      const chip = wrapper.find('[data-testid="org-chip"]')
      expect(chip.exists()).toBe(true)
      expect(chip.text()).toContain('North Sea Logistics B.V.')
    })

    it('opens a popover explaining the sign-out-to-switch model on click, and no org-switch call is made', async () => {
      const wrapper = await mountShell('/participant/profile')

      expect(wrapper.find('[data-testid="org-chip-popover"]').exists()).toBe(false)

      await wrapper.find('[data-testid="org-chip"]').trigger('click')

      const popover = wrapper.find('[data-testid="org-chip-popover"]')
      expect(popover.exists()).toBe(true)
      expect(popover.text().toLowerCase()).toContain('sign out')

      // No org-switch affordance exists yet anywhere on the onboarding data
      // source seam — asserted by absence, since inventing a method name to
      // spy on would only prove the spy itself was never called.
      const switchMethodNames = Object.keys(onboardingDataSource).filter((key) =>
        key.toLowerCase().includes('switch'),
      )
      expect(switchMethodNames).toEqual([])
    })
  })
})

// On a fresh page load a guard
// that awaits the identity is a blank document for the whole round-trip. The
// shell paints first and resolves the identity itself.
describe('AppShell resolves who is signed in after it has painted', () => {
  function deferredIdentity() {
    let resolve: (user: CurrentUser | 'unauthenticated') => void = () => {}
    vi.mocked(fetchCurrentUser).mockReturnValue(new Promise((settle) => (resolve = settle)))
    return (user: CurrentUser | 'unauthenticated') => resolve(user)
  }

  async function mountAt(path: string) {
    await router.push(path)
    return mount(AppShell, { global: { plugins: [pinia, router, i18n, PrimeVue] } })
  }

  beforeEach(() => {
    pinia = createPinia()
    setActivePinia(pinia)
    router = createRouter({ history: createMemoryHistory(), routes })
    i18n.global.locale.value = 'en-GB'
    resetMockOnboardingData()
    resetSessionRecovery()
    vi.mocked(reauthenticate).mockClear()
    vi.mocked(fetchCurrentUser).mockClear()
  })

  it('paints the menu and a signing-in state while the identity is outstanding, but not the routed screen', async () => {
    deferredIdentity()

    const wrapper = await mountAt('/my-requests')
    await flushPromises()

    expect(wrapper.find('[data-testid="nav-brand"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="signing-in"]').exists()).toBe(true)
    expect(
      wrapper.findComponent({ name: 'MyRequestsView' }).exists(),
      'mounted before the identity, the screen would fire its first call on a session that may not exist',
    ).toBe(false)
  })

  it('mounts the routed screen once the caller is known, on one identity round-trip', async () => {
    const identify = deferredIdentity()
    const wrapper = await mountAt('/my-requests')

    identify({ name: 'Kees', roles: ['requestor'] })
    await flushPromises()

    expect(wrapper.findComponent({ name: 'MyRequestsView' }).exists()).toBe(true)
    expect(wrapper.find('[data-testid="signing-in"]').exists()).toBe(false)
    expect(fetchCurrentUser, 'the shell and its menu share one /api/me').toHaveBeenCalledTimes(1)
  })

  it('sends a caller without a session back through the login exactly once, to where they were going', async () => {
    const identify = deferredIdentity()
    await mountAt('/participant/profile')

    identify('unauthenticated')
    await flushPromises()

    expect(reauthenticate).toHaveBeenCalledTimes(1)
    expect(reauthenticate).toHaveBeenCalledWith('/participant/profile')
  })

  it('lands on the error card when the identity cannot be resolved at all', async () => {
    vi.mocked(fetchCurrentUser).mockRejectedValue(new Error('GET /api/me failed with 502'))
    vi.spyOn(console, 'error').mockImplementation(() => {})

    await mountAt('/my-requests')
    await flushPromises()

    expect(router.currentRoute.value.path).toBe(APP_ERROR_PATH)
  })

  // /api/me getting no response at all (a dropped connection, a restarting proxy) is not a verdict on
  // the session: the shell asks once more before it gives up. A server that ANSWERED with a failure is.
  describe('when /api/me gets no response', () => {
    function stubMe(...answers: Array<TypeError | { status: number; body?: unknown }>) {
      const fetchStub = vi.fn()
      for (const answer of answers) {
        if (answer instanceof TypeError) fetchStub.mockRejectedValueOnce(answer)
        else
          fetchStub.mockResolvedValueOnce({
            status: answer.status,
            ok: answer.status >= 200 && answer.status < 300,
            json: () => Promise.resolve(answer.body),
          })
      }
      vi.stubGlobal('fetch', fetchStub)
      vi.mocked(fetchCurrentUser).mockImplementation(actualAuth.fetchCurrentUser)
      vi.spyOn(console, 'error').mockImplementation(() => {})
      return fetchStub
    }

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    })

    afterEach(() => {
      vi.useRealTimers()
      vi.unstubAllGlobals()
      vi.restoreAllMocks()
      vi.mocked(fetchCurrentUser).mockReset()
    })

    it('retries once and mounts the routed screen when the retry answers 200', async () => {
      const fetchStub = stubMe(new TypeError('Failed to fetch'), {
        status: 200,
        body: { name: 'Kees', roles: ['requestor'] },
      })
      const wrapper = await mountAt('/my-requests')

      await vi.advanceTimersByTimeAsync(IDENTITY_RETRY_DELAY_MS)
      await flushPromises()

      expect(fetchStub.mock.calls.filter(([url]) => String(url).includes('/api/me'))).toHaveLength(2)
      expect(router.currentRoute.value.path).not.toBe(APP_ERROR_PATH)
      expect(useAuthStore().status).toBe('authenticated')
      expect(wrapper.findComponent({ name: 'MyRequestsView' }).exists()).toBe(true)
    })

    it('lands on the error card when the retry gets no response either', async () => {
      const fetchStub = stubMe(new TypeError('Failed to fetch'), new TypeError('Failed to fetch'))
      await mountAt('/my-requests')

      await vi.advanceTimersByTimeAsync(IDENTITY_RETRY_DELAY_MS)
      await flushPromises()

      expect(fetchStub).toHaveBeenCalledTimes(2)
      expect(router.currentRoute.value.path).toBe(APP_ERROR_PATH)
    })

    it.each([500, 502, 503])('goes to the error card at once, with no retry, when the server answers %i', async (status) => {
      const fetchStub = stubMe({ status })
      await mountAt('/my-requests')

      await vi.advanceTimersByTimeAsync(IDENTITY_RETRY_DELAY_MS)
      await flushPromises()

      expect(fetchStub).toHaveBeenCalledTimes(1)
      expect(router.currentRoute.value.path).toBe(APP_ERROR_PATH)
    })
  })

  it('fills in the sole participant id on a first load of a bare participant screen, before the screen mounts', async () => {
    const identify = deferredIdentity()
    const wrapper = await mountAt('/participant/profile')
    expect(wrapper.findComponent({ name: 'ParticipantProfileView' }).exists()).toBe(false)

    identify({ name: 'Kees', roles: ['requestor'] })
    await flushPromises()

    expect(router.currentRoute.value.params.participantId).toBe(PARTICIPANT_ID)
    expect(wrapper.findComponent({ name: 'ParticipantProfileView' }).exists()).toBe(true)
  })

  it('leaves a multi-holding caller on the bare participant screen', async () => {
    setMockParticipantSummaries(PARTICIPANT_SUMMARIES_MULTI)
    const identify = deferredIdentity()
    const wrapper = await mountAt('/participant/profile')

    identify({ name: 'Kees', roles: ['requestor'] })
    await flushPromises()

    expect(router.currentRoute.value.params.participantId).toBe('')
    expect(wrapper.findComponent({ name: 'ParticipantProfileView' }).exists()).toBe(true)
  })
})

describe('AppShell catches up a session that predates an approval', () => {
  const approved = [{ id: 'r1', status: 'Approved' }] as never
  const approvedAndNew = [
    { id: 'r1', status: 'Approved' },
    { id: 'r2', status: 'NeedsReview' },
  ] as never

  async function mountAt(path: string) {
    await router.push(path)
    const wrapper = mount(AppShell, { global: { plugins: [pinia, router, i18n, PrimeVue] } })
    await flushPromises()
    return wrapper
  }

  /** The token names the organisation only once the session has been refreshed. */
  function organisationAfterRefresh() {
    vi.spyOn(onboardingDataSource, 'listMyParticipants')
      .mockResolvedValueOnce([])
      .mockResolvedValue([...PARTICIPANT_SUMMARIES_SINGLE])
  }

  beforeEach(() => {
    pinia = createPinia()
    setActivePinia(pinia)
    router = createRouter({ history: createMemoryHistory(), routes })
    i18n.global.locale.value = 'en-GB'
    resetMockOnboardingData()
    window.sessionStorage.clear()
    vi.mocked(reauthenticate).mockClear()
    vi.mocked(fetchCurrentUser).mockResolvedValue({ name: 'Tess', roles: ['requestor'] })
    vi.mocked(refreshSession).mockClear().mockResolvedValue('refreshed')
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('takes a caller refreshing their request list to the participant the approval created', async () => {
    vi.spyOn(onboardingDataSource, 'listMyOnboardingRequests').mockResolvedValue(approved)
    organisationAfterRefresh()

    const wrapper = await mountAt('/my-requests')

    expect(refreshSession).toHaveBeenCalledOnce()
    expect(router.currentRoute.value.path).toBe('/participant')
    expect(wrapper.find('[data-testid="participant-sidebar"]').exists()).toBe(true)
  })

  it('takes a caller refreshing a request they just submitted to the participant too', async () => {
    vi.spyOn(onboardingDataSource, 'listMyOnboardingRequests').mockResolvedValue(approvedAndNew)
    organisationAfterRefresh()

    await mountAt('/my-requests/r2')

    expect(router.currentRoute.value.path).toBe('/participant')
  })

  it('leaves a caller in the middle of an application where they are', async () => {
    vi.spyOn(onboardingDataSource, 'listMyOnboardingRequests').mockResolvedValue(approvedAndNew)
    organisationAfterRefresh()

    await mountAt('/my-requests/apply?requestId=r2')

    expect(router.currentRoute.value.path).toBe('/my-requests/apply')
  })

  it('keeps a caller the refresh could not catch up on their requests, offering a new login', async () => {
    vi.spyOn(onboardingDataSource, 'listMyOnboardingRequests').mockResolvedValue(approved)
    vi.spyOn(onboardingDataSource, 'listMyParticipants').mockResolvedValue([])

    const wrapper = await mountAt('/my-requests')

    expect(router.currentRoute.value.path).toBe('/my-requests')
    expect(reauthenticate).not.toHaveBeenCalled()
    expect(wrapper.get('[data-testid="approved-relogin-link"]').attributes('href')).toBe('/logout')
  })

  it('offers no new login to a caller with nothing approved', async () => {
    vi.spyOn(onboardingDataSource, 'listMyOnboardingRequests').mockResolvedValue([
      { id: 'r2', status: 'NeedsReview' },
    ] as never)
    setMockParticipantSummaries([])

    const wrapper = await mountAt('/my-requests')

    expect(refreshSession).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="approved-relogin"]').exists()).toBe(false)
  })

  it('offers no new login when the refresh itself failed, since a new login is not what is missing', async () => {
    vi.spyOn(onboardingDataSource, 'listMyOnboardingRequests').mockResolvedValue(approved)
    vi.spyOn(onboardingDataSource, 'listMyParticipants').mockResolvedValue([])
    vi.mocked(refreshSession).mockResolvedValue('failed')

    const wrapper = await mountAt('/my-requests')

    expect(router.currentRoute.value.path).toBe('/my-requests')
    expect(wrapper.find('[data-testid="approved-relogin"]').exists()).toBe(false)
  })
})
