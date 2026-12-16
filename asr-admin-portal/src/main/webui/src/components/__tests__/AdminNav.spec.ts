import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import PrimeVue from 'primevue/config'

import AdminNav from '../AdminNav.vue'
import AccountMenu from '@/components/AccountMenu.vue'
import { NAV_COLLAPSED_STORAGE_KEY } from '@/composables/useNavCollapsed'
import LocaleSelector from '@/components/LocaleSelector.vue'
import { routes } from '@/router'
import { i18n } from '@/i18n'
import { fetchCurrentUser } from '@/auth'
import { useAuthStore } from '@/stores/auth'
import { onboardingDataSource } from '@/data'
import { resetMockOnboardingData } from '@/data/mock'
import * as wire from '@/data/mock/wire'

vi.mock('@/auth', () => ({
  fetchCurrentUser: vi.fn(),
  updateLocale: vi.fn().mockResolvedValue(undefined),
  reauthenticate: vi.fn(),
}))

let pinia: Pinia
let router: Router
async function mountNav(path = '/admin') {
  router.push(path)
  await router.isReady()
  // AdminShell resolves the identity the nav reacts to; stand in for it.
  await useAuthStore().ensureLoaded()
  const wrapper = mount(AdminNav, {
    global: { plugins: [pinia, router, i18n, PrimeVue] },
  })
  await flushPromises()
  return wrapper
}

describe('AdminNav', () => {
  afterEach(() => {
    localStorage.clear()
  })

  beforeEach(() => {
    localStorage.clear()
    pinia = createPinia()
    setActivePinia(pinia)
    router = createRouter({ history: createMemoryHistory(), routes })
    i18n.global.locale.value = 'en-GB'
    resetMockOnboardingData()
    vi.mocked(fetchCurrentUser).mockResolvedValue({
      name: 'Anneke Boekeloo-van der Smit',
      roles: ['association-admin'],
    })
  })

  // The rail is a flex child that must fill its parent's viewport height
  // (h-full, from AppShell's h-dvh root). The rail itself must NOT be the
  // scroll container: an `overflow-y-auto` rail computes `overflow-x` to
  // `auto` too, clipping the account footer's absolutely-positioned popover
  // and risking a horizontal scrollbar on the rail. Only the link list in
  // between scrolls; the account footer is a non-scrolling sibling of it.
  it('fills its parent height without itself scrolling, and scrolls only the link list', async () => {
    const wrapper = await mountNav()

    const nav = wrapper.find('nav')
    expect(nav.classes()).toContain('h-full')
    expect(nav.classes()).not.toContain('min-h-full')
    expect(nav.classes()).not.toContain('overflow-y-auto')
    expect(nav.classes()).toContain('shrink-0')

    const linkList = wrapper.get('[data-testid="nav-dashboard"]').element.parentElement
    expect(linkList?.classList).toContain('overflow-y-auto')
    expect(linkList?.classList).toContain('min-h-0')

    // The account footer is the rail's own direct child, not the scrolling
    // link list's — a sibling the link list's overflow cannot clip.
    const footerWrapper = wrapper.get('[data-testid="nav-account-trigger"]').element.parentElement
    expect(footerWrapper?.parentElement).toBe(nav.element)
    expect(footerWrapper).not.toBe(linkList)
  })

  it('renders the design entries under the brand header', async () => {
    const wrapper = await mountNav()

    const text = wrapper.text()
    expect(text).toContain('Association register')
    for (const entry of ['Dashboard', 'Onboarding', 'Participants', 'Users', 'Settings']) {
      expect(text).toContain(entry)
    }
  })

  it('brands the rail Association register under an ADMIN overline and names the footer role Administrator', async () => {
    const wrapper = await mountNav()

    expect(wrapper.get('[data-testid="nav-brand"]').text()).toBe('Association register')
    const overline = wrapper.get('[data-testid="nav-overline"]')
    expect(overline.text().toUpperCase()).toBe('ADMIN')
    expect(overline.classes()).toContain('uppercase')
    expect(wrapper.get('[data-testid="nav-user-role"]').text()).toBe('Administrator')
  })

  it('shows the needs-action badge on the Onboarding entry', async () => {
    const wrapper = await mountNav()

    // Mock fixtures: three NeedsReview rows are the only ones the
    // badge counts — DELTA-2026086 §5's Needs action tab, not the raw Open tab.
    const badge = wrapper.find('[data-testid="nav-open-count"]')
    expect(badge.exists()).toBe(true)
    expect(badge.text()).toBe('3')
  })

  // The badge is the only queue consumer that never navigates through
  // DashboardView/RequestsListView/RequestDetailsView, so it is the one
  // surface that could compute needsActionCount off the fallback 7 while the
  // backend answers a tighter threshold. AdminNav's own onMounted must
  // therefore also see the fetched settings, not just the requests list.
  it('counts the badge against the fetched threshold, not the fallback', async () => {
    const fiveDaysStale = wire.adminOnboardingRequest({
      id: '99999999-9999-9999-9999-999999999990',
      status: 'NeedsReview' as const,
      legalName: 'Five Days Stale B.V.',
      intakeCountry: 'NL',
      createdAt: '2026-08-05T12:00:00Z',
      submittedAt: '2026-08-05T12:00:00Z',
      updatedAt: '2026-08-05T12:00:00Z',
    })
    vi.setSystemTime(new Date('2026-08-10T12:00:00Z'))
    vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockResolvedValueOnce([fiveDaysStale])
    vi.spyOn(onboardingDataSource, 'getOnboardingSettings').mockResolvedValueOnce({
      overdueThresholdDays: 3,
      overdueThresholdDaysByStatus: {},
    })

    const wrapper = await mountNav()

    // At the fallback 7-day threshold this row would not be overdue and the
    // badge would read 0; at the backend's real 3-day threshold it is.
    const badge = wrapper.find('[data-testid="nav-open-count"]')
    expect(badge.text()).toBe('1')

    vi.useRealTimers()
  })

  /**
   * The badge is the design's amber "review" pill (bg-status-review-soft /
   * text-status-review), never the accent-blue solid.
   */
  it('renders the Onboarding count badge with the amber review-pill treatment, sized for 1/2/3+ digits', async () => {
    const wrapper = await mountNav()

    const badge = wrapper.get('[data-testid="nav-open-count"]')
    expect(badge.classes()).toContain('bg-status-review-soft')
    expect(badge.classes()).toContain('text-status-review')
    expect(badge.classes()).toContain('text-[11px]')
    expect(badge.classes()).toContain('min-w-[20px]')
    expect(badge.classes()).toContain('h-[20px]')
    expect(badge.classes()).toContain('px-[6px]')
    expect(badge.classes()).not.toContain('bg-accent')
    expect(badge.classes()).not.toContain('text-white')

    for (const count of [1, 22, 333]) {
      // Fresh pinia per iteration: the onboardingRequests store caches after its
      // first load, so reusing one across mounts would keep answering the
      // fixture's count instead of picking up this iteration's mock.
      pinia = createPinia()
      setActivePinia(pinia)
      router = createRouter({ history: createMemoryHistory(), routes })
      vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockResolvedValueOnce(
        Array.from({ length: count }, (_unused, index) =>
          wire.adminOnboardingRequest({
            id: `99999999-9999-9999-9999-${String(index).padStart(12, '0')}`,
            status: 'NeedsReview' as const,
            legalName: `Overdue ${index}`,
            intakeCountry: 'NL',
            createdAt: '2026-06-01T00:00:00Z',
            submittedAt: '2026-06-01T00:00:00Z',
            updatedAt: '2026-06-01T00:00:00Z',
          }),
        ),
      )
      const sized = await mountNav()
      const sizedBadge = sized.get('[data-testid="nav-open-count"]')
      expect(sizedBadge.text()).toBe(String(count))
      expect(sizedBadge.classes()).toContain('min-w-[20px]')
      expect(sizedBadge.classes()).toContain('h-[20px]')
      const row = sized.get('[data-testid="nav-onboarding"]')
      expect(row.classes()).toContain('py-[10px]')
    }
  })

  it('marks Dashboard active on /admin and Onboarding active under /admin/requests', async () => {
    const onDashboard = await mountNav('/admin')
    expect(onDashboard.find('[data-testid="nav-dashboard"]').attributes('aria-current')).toBe(
      'page',
    )
    expect(
      onDashboard.find('[data-testid="nav-onboarding"]').attributes('aria-current'),
    ).toBeUndefined()

    const onDetails = await mountNav('/admin/requests/11111111-1111-1111-1111-111111111111')
    expect(onDetails.find('[data-testid="nav-onboarding"]').attributes('aria-current')).toBe(
      'page',
    )

    const onSettings = await mountNav('/admin/settings')
    expect(onSettings.find('[data-testid="nav-settings"]').attributes('aria-current')).toBe('page')

    const onUsers = await mountNav('/admin/users')
    expect(onUsers.find('[data-testid="nav-users"]').attributes('aria-current')).toBe('page')

    const onSystems = await mountNav('/admin/systems')
    expect(onSystems.find('[data-testid="nav-systems"]').attributes('aria-current')).toBe('page')
    expect(onSystems.find('[data-testid="nav-systems"]').attributes('href')).toBe('/admin/systems')
  })

  it('renders Participants as an active link to its screen, not a parked entry', async () => {
    const wrapper = await mountNav()

    const participants = wrapper.find('[data-testid="nav-participants"]')
    expect(participants.element.tagName).toBe('A')
    expect(participants.attributes('href')).toBe('/admin/participants')
    expect(participants.attributes('aria-disabled')).toBeUndefined()
    expect(wrapper.findAll('[data-testid="nav-participants"][aria-disabled]')).toHaveLength(0)
  })

  it('highlights Participants active exactly like the sibling admin entries', async () => {
    const wrapper = await mountNav('/admin/participants')

    const participants = wrapper.find('[data-testid="nav-participants"]')
    expect(participants.attributes('aria-current')).toBe('page')
  })

  it('renders Users as an active link to its screen, not a parked entry', async () => {
    const wrapper = await mountNav()

    const users = wrapper.find('[data-testid="nav-users"]')
    expect(users.element.tagName).toBe('A')
    expect(users.attributes('href')).toBe('/admin/users')
    expect(users.attributes('aria-disabled')).toBeUndefined()
  })

  it('translates the entries when the locale switches', async () => {
    i18n.global.locale.value = 'nl-NL'

    const wrapper = await mountNav()

    expect(wrapper.text()).toContain('Deelnemers')
    expect(wrapper.text()).toContain('Gebruikers')
  })

  it('shows the logged-in user in the account footer, never a placeholder name', async () => {
    const auth = useAuthStore()
    auth.user = { name: 'Anneke Boekeloo-van der Smit', email: 'a@example.org', roles: ['association-admin'] }
    auth.status = 'authenticated'

    const wrapper = await mountNav()

    expect(wrapper.find('[data-testid="nav-user-name"]').text()).toBe('Anneke Boekeloo-van der Smit')
    expect(wrapper.text()).toContain('AS')
    expect(wrapper.text()).not.toContain('A. Smit')
  })

  // The avatar is the AccountMenu trigger, not itself the sign-out link — Log
  // out only exists once the popover is open.
  it('opens the account popover from the avatar, showing the signed-in user and offering RP-initiated logout as a plain full-page link', async () => {
    const wrapper = await mountNav()
    expect(wrapper.find('[data-testid="nav-logout"]').exists()).toBe(false)

    await wrapper.get('[data-testid="nav-account-trigger"]').trigger('click')

    expect(wrapper.get('[data-testid="account-menu-name"]').text()).toBe(
      'Anneke Boekeloo-van der Smit',
    )
    const logout = wrapper.get('[data-testid="nav-logout"]')
    expect(logout.element.tagName).toBe('A')
    expect(logout.attributes('href')).toBe('/logout')
  })

  it('keeps the avatar initials aria-hidden on the trigger', async () => {
    const wrapper = await mountNav()

    const trigger = wrapper.get('[data-testid="nav-account-trigger"]')
    expect(trigger.text()).toContain('AS')
    const initials = trigger.find('span[aria-hidden="true"]')
    expect(initials.exists()).toBe(true)
    expect(initials.text()).toBe('AS')
  })

  it('renders exactly one logout control once the popover is open, with no icon', async () => {
    const wrapper = await mountNav()
    await wrapper.get('[data-testid="nav-account-trigger"]').trigger('click')

    expect(wrapper.findAll('[data-testid="nav-logout"]')).toHaveLength(1)
    expect(wrapper.findAll('a[href="/logout"]')).toHaveLength(1)
    expect(wrapper.get('[data-testid="nav-logout"]').find('svg').exists()).toBe(false)
  })

  it('closes the account popover on a click outside it', async () => {
    const wrapper = await mountNav()
    await wrapper.get('[data-testid="nav-account-trigger"]').trigger('click')
    expect(wrapper.find('[data-testid="account-menu-name"]').exists()).toBe(true)

    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await flushPromises()

    expect(wrapper.find('[data-testid="account-menu-name"]').exists()).toBe(false)
  })

  it('closes the account popover on Escape', async () => {
    const wrapper = await mountNav()
    await wrapper.get('[data-testid="nav-account-trigger"]').trigger('click')

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flushPromises()

    expect(wrapper.find('[data-testid="account-menu-name"]').exists()).toBe(false)
  })

  it('closes without reopening when the avatar trigger is clicked again while open', async () => {
    const wrapper = await mountNav()
    const trigger = wrapper.get('[data-testid="nav-account-trigger"]')
    await trigger.trigger('click')
    expect(wrapper.find('[data-testid="account-menu-name"]').exists()).toBe(true)

    await trigger.trigger('click')

    expect(wrapper.find('[data-testid="account-menu-name"]').exists()).toBe(false)
  })

  it('closes the account popover on a route change', async () => {
    const wrapper = await mountNav()
    await wrapper.get('[data-testid="nav-account-trigger"]').trigger('click')
    expect(wrapper.find('[data-testid="account-menu-name"]').exists()).toBe(true)

    router.push('/admin/settings')
    await flushPromises()

    expect(wrapper.find('[data-testid="account-menu-name"]').exists()).toBe(false)
  })

  it('gives the sign-out control a visible focus ring', async () => {
    const wrapper = await mountNav()
    await wrapper.get('[data-testid="nav-account-trigger"]').trigger('click')

    expect(wrapper.get('[data-testid="nav-logout"]').classes()).toEqual(
      expect.arrayContaining(['focus-visible:ring-2', 'focus-visible:ring-accent']),
    )
  })

  it('nav-user-name still renders beside the sign-out avatar', async () => {
    const wrapper = await mountNav()

    expect(wrapper.get('[data-testid="nav-user-name"]').text()).toBe('Anneke Boekeloo-van der Smit')
  })

  it('allows changing the locale via the language options in the account popover', async () => {
    const wrapper = await mountNav()
    await wrapper.get('[data-testid="nav-account-trigger"]').trigger('click')

    expect(i18n.global.locale.value).toBe('en-GB')

    await wrapper.get('[data-testid="account-menu-locale-nl-NL"]').trigger('click')

    expect(i18n.global.locale.value).toBe('nl-NL')
  })

  it('keeps the association admin on the dark rail', async () => {
    const wrapper = await mountNav('/admin')

    const rail = wrapper.get('nav')
    expect(rail.classes()).toContain('bg-sidebar')
    expect(rail.classes()).not.toContain('bg-white')
    expect(wrapper.get('[data-testid="nav-dashboard"]').classes()).toEqual(
      expect.arrayContaining(['bg-sidebar-raised', 'text-white']),
    )
    expect(wrapper.get('[data-testid="nav-users"]').classes()).toContain('text-sidebar-ink')
  })

  /** The active row reads at 600, every other row stays at 500 (design/admin-portal 2026-08-31). */
  it('weights the active row at 600 and every inactive row at 500, keeping the active tone', async () => {
    const wrapper = await mountNav('/admin')

    const active = wrapper.get('[data-testid="nav-dashboard"]')
    expect(active.classes()).toContain('font-semibold')
    expect(active.classes()).not.toContain('font-medium')
    expect(active.classes()).toEqual(expect.arrayContaining(['bg-sidebar-raised', 'text-white']))

    for (const testId of ['nav-onboarding', 'nav-participants', 'nav-users', 'nav-settings']) {
      const inactive = wrapper.get(`[data-testid="${testId}"]`)
      expect(inactive.classes()).toContain('font-medium')
      expect(inactive.classes()).not.toContain('font-semibold')
    }
  })

  // The account popover floats over the dark rail as one fixed white
  // surface and deliberately does NOT re-tone its language list/Log out — the
  // brand mark and the always-visible trigger name carry the rail's tone.
  it('carries the dark tone through the brand mark and the account trigger, and renders an untoned popover', async () => {
    const admin = await mountNav('/admin')
    expect(admin.get('[data-testid="nav-brand"]').classes()).toContain('text-sidebar-ink-active')
    expect(admin.get('[data-testid="nav-user-name"]').classes()).toContain('text-sidebar-ink-active')
    await admin.get('[data-testid="nav-account-trigger"]').trigger('click')
    expect(admin.findComponent(LocaleSelector).exists()).toBe(false)
  })

  it('offers no participant-side entries: those belong to the participant portal (ADR-00033)', async () => {
    const wrapper = await mountNav('/admin')

    expect(wrapper.findAll('[data-testid^="nav-my-"]')).toHaveLength(0)
  })

  describe('collapsible rail', () => {
    const NAV_LINKS = ['nav-dashboard', 'nav-onboarding', 'nav-participants', 'nav-users', 'nav-settings']

    it('renders expanded at 216px with labels when nothing is stored', async () => {
      const wrapper = await mountNav()

      const nav = wrapper.get('nav')
      expect(nav.classes()).toContain('w-[216px]')
      expect(nav.classes()).not.toContain('w-[64px]')
      expect(wrapper.get('[data-testid="nav-dashboard"]').text()).toContain('Dashboard')
      expect(wrapper.get('[data-testid="nav-collapse-toggle"]').attributes('aria-label')).toBe('Collapse menu')
    })

    it('collapses to 64px, hides labels and keeps an accessible name on every link', async () => {
      const wrapper = await mountNav()

      await wrapper.get('[data-testid="nav-collapse-toggle"]').trigger('click')

      const nav = wrapper.get('nav')
      expect(nav.classes()).toContain('w-[64px]')
      expect(nav.classes()).not.toContain('w-[216px]')
      expect(wrapper.find('[data-testid="nav-brand"]').exists()).toBe(false)
      for (const testId of NAV_LINKS) {
        const link = wrapper.get(`[data-testid="${testId}"]`)
        expect(link.text()).not.toMatch(/Dashboard|Onboarding|Participants|Users|Settings/)
        expect(link.attributes('aria-label')).toBeTruthy()
        expect(link.attributes('title')).toBe(link.attributes('aria-label'))
      }
      expect(wrapper.get('[data-testid="nav-collapse-toggle"]').attributes('aria-label')).toBe('Expand menu')
    })

    it('expands again on a second click', async () => {
      const wrapper = await mountNav()

      await wrapper.get('[data-testid="nav-collapse-toggle"]').trigger('click')
      await wrapper.get('[data-testid="nav-collapse-toggle"]').trigger('click')

      expect(wrapper.get('nav').classes()).toContain('w-[216px]')
      expect(wrapper.get('[data-testid="nav-dashboard"]').text()).toContain('Dashboard')
    })

    it('remembers the choice across a remount', async () => {
      const first = await mountNav()
      await first.get('[data-testid="nav-collapse-toggle"]').trigger('click')
      first.unmount()

      const second = await mountNav()

      expect(second.get('nav').classes()).toContain('w-[64px]')
    })

    it('falls back to expanded when the stored value is corrupt', async () => {
      localStorage.setItem(NAV_COLLAPSED_STORAGE_KEY, 'garbage')

      const wrapper = await mountNav()

      expect(wrapper.get('nav').classes()).toContain('w-[216px]')
    })

    it.each([false, true])('opens the account menu clear of the rail (collapsed: %s)', async (collapsed) => {
      if (collapsed) localStorage.setItem(NAV_COLLAPSED_STORAGE_KEY, 'true')
      const wrapper = await mountNav()

      await wrapper.get('[data-testid="nav-account-trigger"]').trigger('click')

      const menu = wrapper.findComponent(AccountMenu)
      expect(menu.exists()).toBe(true)
      expect(menu.isVisible()).toBe(true)
      // The 220px popover must not be laid out inside the 64px rail: collapsed, it anchors to the rail's right edge.
      expect(menu.classes()).toContain(collapsed ? 'left-full' : 'bottom-full')
      expect(wrapper.get('[data-testid="nav-account-trigger"]').attributes('aria-label')).toBe(
        collapsed ? 'Anneke Boekeloo-van der Smit' : undefined,
      )
    })

    it.each([false, true])('keeps the Onboarding open-count badge visible (collapsed: %s)', async (collapsed) => {
      if (collapsed) localStorage.setItem(NAV_COLLAPSED_STORAGE_KEY, 'true')
      const wrapper = await mountNav()

      const badge = wrapper.get('[data-testid="nav-open-count"]')
      expect(badge.isVisible()).toBe(true)
      expect(badge.attributes('aria-label')).toBe('3 open onboarding requests')
    })

    it('names the collapsed Onboarding link with its open-request count', async () => {
      localStorage.setItem(NAV_COLLAPSED_STORAGE_KEY, 'true')
      const wrapper = await mountNav()

      const link = wrapper.get('[data-testid="nav-onboarding"]')
      expect(link.attributes('aria-label')).toBe('Onboarding, 3 open onboarding requests')
      expect(link.attributes('title')).toBe('Onboarding, 3 open onboarding requests')
    })

    it('names the collapsed Onboarding link plainly when nothing is open', async () => {
      localStorage.setItem(NAV_COLLAPSED_STORAGE_KEY, 'true')
      vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockResolvedValueOnce([])
      const wrapper = await mountNav()

      expect(wrapper.find('[data-testid="nav-open-count"]').exists()).toBe(false)
      expect(wrapper.get('[data-testid="nav-onboarding"]').attributes('aria-label')).toBe('Onboarding')
    })
  })

  // The 2026-09-21 admin drop draws an inbox for Onboarding and a building for Participants.
  it("draws the drop's inbox and building glyphs for Onboarding and Participants", async () => {
    const wrapper = await mountNav()

    const paths = (testid: string) =>
      wrapper.findAll(`[data-testid="${testid}"] svg path`).map((path) => path.attributes('d'))
    expect(paths('nav-onboarding')).toEqual([
      'M22 12h-6l-2 3h-4l-2-3H2M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z',
    ])
    expect(paths('nav-participants')).toEqual([
      'M3 21h18M6 21V4a1 1 0 0 1 1-1h7a1 1 0 0 1 1 1v17M15 9h3a1 1 0 0 1 1 1v11M9 7h3M9 11h3M9 15h3',
    ])
  })
})
