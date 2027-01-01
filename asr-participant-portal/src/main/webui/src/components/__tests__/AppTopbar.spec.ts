import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import PrimeVue from 'primevue/config'

import AppTopbar from '../AppTopbar.vue'
import LocaleSelector from '@/components/LocaleSelector.vue'
import { routes } from '@/router'
import { i18n } from '@/i18n'
import { fetchCurrentUser } from '@/auth'
import { useAuthStore } from '@/stores/auth'
import { expectEntryIcon } from './navIconContract'
import { expectLayoutTiers } from '@/__tests__/responsiveContract'
import { buildNavEntries } from '@/composables/useNavEntries'
import { resetMockOnboardingData } from '@/data/mock'
import { useParticipantsStore } from '@/stores/participants'
import * as wire from '@/data/mock/wire'
import { installWizardDraftHygiene } from '@/auth/wizardDraftHygiene'
import { allowWizardDraftWrites, readWizardDraft, writeWizardDraft } from '@/lib/wizardDraftStorage'

vi.mock('@/auth', () => ({
  fetchCurrentUser: vi.fn(),
  updateLocale: vi.fn().mockResolvedValue(undefined),
  reauthenticate: vi.fn(),
}))

let pinia: Pinia
let router: Router
async function mountTopbar(
  path = '/participant',
  awaitingAnswerCount = 0,
  participantCount = 1,
) {
  router.push(path)
  await router.isReady()
  // AppShell resolves the identity the topbar reacts to; stand in for it.
  await useAuthStore().ensureLoaded()
  const nav = buildNavEntries({ participantCount, awaitingAnswerCount })
  const wrapper = mount(AppTopbar, {
    props: { requests: nav.requests, menuEntries: nav.sidebarEntries },
    global: { plugins: [pinia, router, i18n, PrimeVue] },
  })
  await flushPromises()
  return wrapper
}

describe('AppTopbar', () => {
  afterEach(() => {
    i18n.global.locale.value = 'en-GB'
  })

  beforeEach(() => {
    pinia = createPinia()
    setActivePinia(pinia)
    router = createRouter({ history: createMemoryHistory(), routes })
    resetMockOnboardingData()
    vi.mocked(fetchCurrentUser).mockResolvedValue({
      name: 'Kees van Dijk',
      roles: ['requestor'],
    })
  })

  it('is a header of at least the design height that never shrinks, holding the brand first', async () => {
    const wrapper = await mountTopbar()

    const header = wrapper.get('[data-testid="app-topbar"]')
    expect(header.element.tagName).toBe('HEADER')
    expect(header.classes()).toEqual(expect.arrayContaining(['min-h-[60px]', 'shrink-0', 'border-b']))
    expect(wrapper.get('[data-testid="nav-brand"]').text()).toBe('Association register')
  })

  /**
   * Below the wide breakpoint the sidebar is gone and the topbar carries a menu
   * button that lists the same entries. Width behaviour is asserted through the
   * compiled wide: and desktop: classes, never through a viewport.
   */
  describe('compact menu', () => {
    it('is closed by default, with the button reporting aria-expanded false', async () => {
      const wrapper = await mountTopbar()

      const button = wrapper.get('[data-testid="nav-menu-button"]')
      expect(button.attributes('aria-expanded')).toBe('false')
      expect(button.attributes('aria-label')).toBe('Menu')
      expect(wrapper.find('[data-testid="nav-menu"]').exists()).toBe(false)
    })

    it.each([
      ['overview', '/participant'],
      ['profile', '/participant/profile'],
      ['systems', '/participant/systems'],
    ] as const)('renders the decorative %s glyph before its menu row label', async (key, path) => {
      const wrapper = await mountTopbar(path)
      await wrapper.get('[data-testid="nav-menu-button"]').trigger('click')

      expectEntryIcon(wrapper.get(`[data-testid="nav-menu-${key}"]`), key, true)
    })

    it('draws the glyph, but no accent, on the two menu rows that are not current', async () => {
      const wrapper = await mountTopbar('/participant')
      await wrapper.get('[data-testid="nav-menu-button"]').trigger('click')

      for (const key of ['profile', 'systems'] as const) {
        expectEntryIcon(wrapper.get(`[data-testid="nav-menu-${key}"]`), key, false)
      }
    })

    it('is a disclosure: aria-controls names the rendered panel, and there is no aria-haspopup', async () => {
      const wrapper = await mountTopbar()
      const button = wrapper.get('[data-testid="nav-menu-button"]')
      expect(button.attributes('aria-haspopup')).toBeUndefined()

      await button.trigger('click')

      const panelId = wrapper.get('[data-testid="nav-menu"]').attributes('id')
      expect(panelId).toBeTruthy()
      expect(button.attributes('aria-controls')).toBe(panelId)
      expect(button.attributes('aria-haspopup')).toBeUndefined()
    })

    it('draws the panel with the drop`s line-strong border, card radius and shadow', async () => {
      const wrapper = await mountTopbar()
      await wrapper.get('[data-testid="nav-menu-button"]').trigger('click')

      expect(wrapper.get('[data-testid="nav-menu"]').classes()).toEqual(
        expect.arrayContaining(['border-line-strong', 'rounded-card', 'shadow-[0_18px_40px_rgba(24,27,36,0.14)]']),
      )
    })

    it('opens on click and lists exactly the entries the sidebar lists', async () => {
      const wrapper = await mountTopbar()

      await wrapper.get('[data-testid="nav-menu-button"]').trigger('click')

      expect(wrapper.get('[data-testid="nav-menu-button"]').attributes('aria-expanded')).toBe('true')
      const items = wrapper.get('[data-testid="nav-menu"]').findAll('a')
      expect(items.map((item) => item.text())).toEqual(['Overview', 'Organisation', 'Systems'])
      expect(items.map((item) => item.attributes('href'))).toEqual([
        '/participant',
        '/participant/profile',
        '/participant/systems',
      ])
    })

    it('navigates to the selected entry and closes', async () => {
      const wrapper = await mountTopbar()
      await wrapper.get('[data-testid="nav-menu-button"]').trigger('click')

      await wrapper.get('[data-testid="nav-menu-systems"]').trigger('click')
      await flushPromises()

      expect(router.currentRoute.value.path).toBe('/participant/systems')
      expect(wrapper.find('[data-testid="nav-menu"]').exists()).toBe(false)
      expect(wrapper.get('[data-testid="nav-menu-button"]').attributes('aria-expanded')).toBe('false')
    })

    it('closes when the entry for the current route is selected', async () => {
      const wrapper = await mountTopbar('/participant/systems')
      await wrapper.get('[data-testid="nav-menu-button"]').trigger('click')

      await wrapper.get('[data-testid="nav-menu-systems"]').trigger('click')
      await flushPromises()

      expect(router.currentRoute.value.path).toBe('/participant/systems')
      expect(wrapper.find('[data-testid="nav-menu"]').exists()).toBe(false)
    })

    it('closes on Escape and on a click outside it', async () => {
      const wrapper = await mountTopbar()
      await wrapper.get('[data-testid="nav-menu-button"]').trigger('click')
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await flushPromises()
      expect(wrapper.find('[data-testid="nav-menu"]').exists()).toBe(false)

      await wrapper.get('[data-testid="nav-menu-button"]').trigger('click')
      document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      await flushPromises()
      expect(wrapper.find('[data-testid="nav-menu"]').exists()).toBe(false)
    })

    it('renders neither the button nor a menu for an account with no accepted organisation', async () => {
      const wrapper = await mountTopbar('/my-requests', 0, 0)

      expect(wrapper.find('[data-testid="nav-menu-button"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="nav-menu"]').exists()).toBe(false)
    })

    it('hides the button and its menu from the wide breakpoint up', async () => {
      const wrapper = await mountTopbar()
      await wrapper.get('[data-testid="nav-menu-button"]').trigger('click')

      expect(wrapper.get('[data-testid="nav-menu-button"]').classes()).toContain('wide:hidden')
      expect(wrapper.get('[data-testid="nav-menu"]').classes()).toContain('wide:hidden')
    })

    it('shows the brand label from the desktop breakpoint up, and the mark always', async () => {
      const wrapper = await mountTopbar()

      const label = wrapper.get('[data-testid="nav-brand"]')
      expectLayoutTiers(label.classes(), { mobile: ['hidden'], tablet: ['inline'] })
      expect(wrapper.get('[data-testid="app-topbar"]').find('[aria-hidden="true"].rotate-45').exists()).toBe(true)
    })
  })

  it('shows the Requests icon linking to the requests list, with an accessible name', async () => {
    const wrapper = await mountTopbar()

    const link = wrapper.get('[data-testid="nav-my-requests"]')
    expect(link.attributes('href')).toBe('/my-requests')
    expect(link.attributes('aria-label')).toBe('Requests')
    expect(link.text()).toBe('')
  })

  it('shows the dot, and names the waiting answer, while a request awaits the applicant', async () => {
    const wrapper = await mountTopbar('/participant', 1)

    expect(wrapper.find('[data-testid="nav-requests-dot"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="nav-my-requests"]').attributes('aria-label')).toBe(
      'Requests, an answer from you is awaited',
    )
  })

  it('shows no dot when no request awaits the applicant', async () => {
    const wrapper = await mountTopbar('/participant', 0)

    expect(wrapper.find('[data-testid="nav-requests-dot"]').exists()).toBe(false)
  })

  it('marks the Requests icon current on the list and on a request, not elsewhere', async () => {
    expect((await mountTopbar('/my-requests/r1')).get('[data-testid="nav-my-requests"]').attributes('aria-current')).toBe('page')
    expect((await mountTopbar('/participant')).get('[data-testid="nav-my-requests"]').attributes('aria-current')).toBeUndefined()
  })

  it('translates the Requests name when the locale switches', async () => {
    i18n.global.locale.value = 'nl-NL'

    const wrapper = await mountTopbar()

    expect(wrapper.get('[data-testid="nav-my-requests"]').attributes('aria-label')).toBe('Aanvragen')
  })

  it('shows the logged-in user in the account control, never a placeholder name', async () => {
    const auth = useAuthStore()
    auth.user = { name: 'Kees van Dijk', email: 'k@example.org', roles: ['requestor'] }
    auth.status = 'authenticated'

    const wrapper = await mountTopbar()

    expect(wrapper.text()).toContain('KD')
    expect(wrapper.text()).not.toContain('Kees van Dijk')
    expect(wrapper.text()).not.toContain('A. Smit')
  })

  // COMP-1023: the avatar is the AccountMenu trigger, not itself the
  // sign-out link — Log out only exists once the popover is open.
  it('opens the account popover from the avatar, showing the signed-in user and offering RP-initiated logout as a plain full-page link', async () => {
    const wrapper = await mountTopbar()
    expect(wrapper.find('[data-testid="nav-logout"]').exists()).toBe(false)

    await wrapper.get('[data-testid="nav-account-trigger"]').trigger('click')

    expect(wrapper.get('[data-testid="account-menu-name"]').text()).toBe(
      'Kees van Dijk',
    )
    const logout = wrapper.get('[data-testid="nav-logout"]')
    expect(logout.element.tagName).toBe('A')
    expect(logout.attributes('href')).toBe('/logout')
  })

  it('keeps the avatar initials aria-hidden on the trigger', async () => {
    const wrapper = await mountTopbar()

    const trigger = wrapper.get('[data-testid="nav-account-trigger"]')
    expect(trigger.text()).toContain('KD')
    const initials = trigger.find('span[aria-hidden="true"]')
    expect(initials.exists()).toBe(true)
    expect(initials.text()).toBe('KD')
  })

  it('renders exactly one logout control once the popover is open, with no icon', async () => {
    const wrapper = await mountTopbar()
    await wrapper.get('[data-testid="nav-account-trigger"]').trigger('click')

    expect(wrapper.findAll('[data-testid="nav-logout"]')).toHaveLength(1)
    expect(wrapper.findAll('a[href="/logout"]')).toHaveLength(1)
    expect(wrapper.get('[data-testid="nav-logout"]').find('svg').exists()).toBe(false)
  })

  it('closes the account popover on a click outside it', async () => {
    const wrapper = await mountTopbar()
    await wrapper.get('[data-testid="nav-account-trigger"]').trigger('click')
    expect(wrapper.find('[data-testid="account-menu-name"]').exists()).toBe(true)

    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await flushPromises()

    expect(wrapper.find('[data-testid="account-menu-name"]').exists()).toBe(false)
  })

  it('closes the account popover on Escape', async () => {
    const wrapper = await mountTopbar()
    await wrapper.get('[data-testid="nav-account-trigger"]').trigger('click')

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flushPromises()

    expect(wrapper.find('[data-testid="account-menu-name"]').exists()).toBe(false)
  })

  it('closes without reopening when the avatar trigger is clicked again while open', async () => {
    const wrapper = await mountTopbar()
    const trigger = wrapper.get('[data-testid="nav-account-trigger"]')
    await trigger.trigger('click')
    expect(wrapper.find('[data-testid="account-menu-name"]').exists()).toBe(true)

    await trigger.trigger('click')

    expect(wrapper.find('[data-testid="account-menu-name"]').exists()).toBe(false)
  })

  it('closes the account popover on a route change', async () => {
    const wrapper = await mountTopbar()
    await wrapper.get('[data-testid="nav-account-trigger"]').trigger('click')
    expect(wrapper.find('[data-testid="account-menu-name"]').exists()).toBe(true)

    router.push('/my-requests')
    await flushPromises()

    expect(wrapper.find('[data-testid="account-menu-name"]').exists()).toBe(false)
  })

  it('gives the sign-out control a visible focus ring', async () => {
    const wrapper = await mountTopbar()
    await wrapper.get('[data-testid="nav-account-trigger"]').trigger('click')

    expect(wrapper.get('[data-testid="nav-logout"]').classes()).toEqual(
      expect.arrayContaining(['focus-visible:ring-2', 'focus-visible:ring-accent']),
    )
  })

  it('allows changing the locale via the language options in the account popover', async () => {
    const wrapper = await mountTopbar()
    await wrapper.get('[data-testid="nav-account-trigger"]').trigger('click')
    expect(i18n.global.locale.value).toBe('en-GB')

    await wrapper.get('[data-testid="account-menu-locale-nl-NL"]').trigger('click')

    expect(i18n.global.locale.value).toBe('nl-NL')
  })

  it('gives the brand mark the ink tone and renders no LocaleSelector component inside the account popover', async () => {
    const wrapper = await mountTopbar()
    expect(wrapper.get('[data-testid="nav-brand"]').classes()).toContain('text-ink')
    await wrapper.get('[data-testid="nav-account-trigger"]').trigger('click')
    expect(wrapper.findComponent(LocaleSelector).exists()).toBe(false)
  })

  it('renders the account trigger as the avatar alone, without the user name', async () => {
    const wrapper = await mountTopbar()

    const trigger = wrapper.get('[data-testid="nav-account-trigger"]')
    expect(trigger.text()).toBe('KD')
    expect(trigger.text()).not.toContain('Kees')
    expect(wrapper.find('[data-testid="nav-user-name"]').exists()).toBe(false)
    expect(trigger.attributes('aria-label')).toBeTruthy()
  })

  describe('organisation chip', () => {
    function seed(status: 'Active' | 'Suspended') {
      useParticipantsStore(pinia).summaries = [
        wire.participantSummary({ createdAt: '2026-01-04T09:00:00Z', participantId: 'p-1', legalName: 'Acme Logistics B.V.', status }),
      ]
    }

    it('sits in the right cluster, before the Requests icon and the account trigger', async () => {
      seed('Active')
      const wrapper = await mountTopbar()

      const requests = wrapper.get('[data-testid="nav-my-requests"]').element
      const chip = wrapper.get('[data-testid="org-chip"]').element
      const account = wrapper.get('[data-testid="nav-account-trigger"]').element
      expect(requests.compareDocumentPosition(chip) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy()
      expect(chip.compareDocumentPosition(account) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(requests.compareDocumentPosition(account) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    it('shows a green dot for an Active participant', async () => {
      seed('Active')
      const wrapper = await mountTopbar()

      const dot = wrapper.get('[data-testid="org-chip-status-dot"]')
      expect(dot.classes()).toContain('bg-status-approved')
      expect(dot.classes()).not.toContain('bg-status-review')
    })

    it('shows an amber dot for a Suspended participant', async () => {
      seed('Suspended')
      const wrapper = await mountTopbar()

      const dot = wrapper.get('[data-testid="org-chip-status-dot"]')
      expect(dot.classes()).toContain('bg-status-review')
      expect(dot.classes()).not.toContain('bg-status-approved')
    })
  })

  it('offers no admin entries: those belong to the admin portal (ADR-00033)', async () => {
    const wrapper = await mountTopbar()

    for (const entry of ['nav-dashboard', 'nav-onboarding', 'nav-participants', 'nav-users', 'nav-settings']) {
      expect(wrapper.find(`[data-testid="${entry}"]`).exists()).toBe(false)
    }
  })

  it('clears every unsaved wizard entry when Log out is clicked, through the menu that stops the click', async () => {
    localStorage.clear()
    // jsdom does not navigate, it only reports that it cannot.
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const uninstall = installWizardDraftHygiene()
    const wrapper = await mountTopbar()
    document.body.appendChild(wrapper.element)
    try {
      await wrapper.get('[data-testid="nav-account-trigger"]').trigger('click')
      writeWizardDraft('u@example.com', 'r1', { base: 't', form: {} as never, termsAccepted: false })

      wrapper.get('[data-testid="nav-logout"]').element.dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }),
      )
      // The hook acts once the click has finished dispatching.
      await new Promise((resolve) => setTimeout(resolve))

      expect(readWizardDraft('u@example.com', 'r1', 't')).toBeNull()
    } finally {
      uninstall()
      wrapper.unmount()
      allowWizardDraftWrites()
      localStorage.clear()
      consoleError.mockRestore()
    }
  })
})
