import { afterEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import PrimeVue from 'primevue/config'

import AccountMenu from '@/components/AccountMenu.vue'
import { i18n, LOCALE_OPTIONS } from '@/i18n'

/**
 * COMP-1023: the account popover opened from the topbar avatar in AppTopbar —
 * identity, the language switch (reusing LocaleSelector's own i18n wiring)
 * and sign-out, in one place instead of three separate footer controls.
 */
describe('AccountMenu', () => {
  afterEach(() => {
    i18n.global.locale.value = 'en-GB'
  })

  function mountMenu(props: Record<string, unknown> = {}) {
    return mount(AccountMenu, {
      props: { name: 'Anneke Boekeloo-van der Smit', ...props },
      global: { plugins: [i18n, PrimeVue] },
    })
  }

  it('shows the signed-in user name', () => {
    const wrapper = mountMenu()

    expect(wrapper.get('[data-testid="account-menu-name"]').text()).toBe(
      'Anneke Boekeloo-van der Smit',
    )
    expect(wrapper.find('[data-testid="account-menu-email"]').exists()).toBe(false)
  })

  it('shows the email when one is present', () => {
    const wrapper = mountMenu({ email: 'anneke@example.org' })

    expect(wrapper.get('[data-testid="account-menu-email"]').text()).toBe('anneke@example.org')
  })

  it('lists the three languages as radio menu items, checking the active one', () => {
    i18n.global.locale.value = 'en-GB'
    const wrapper = mountMenu()

    const items = wrapper.findAll('[role="menuitemradio"]')
    expect(items.map((i) => i.attributes('data-testid'))).toEqual(
      LOCALE_OPTIONS.map((o) => `account-menu-locale-${o.locale}`),
    )
    for (const item of items) {
      const active = item.attributes('data-testid') === 'account-menu-locale-en-GB'
      expect(item.attributes('aria-checked')).toBe(String(active))
      expect(item.find('svg').exists()).toBe(active)
    }
  })

  it('switches the locale when another language is chosen', async () => {
    i18n.global.locale.value = 'en-GB'
    const wrapper = mountMenu()

    await wrapper.get('[data-testid="account-menu-locale-de-DE"]').trigger('click')

    expect(i18n.global.locale.value).toBe('de-DE')
    expect(wrapper.get('[data-testid="account-menu-locale-de-DE"]').attributes('aria-checked')).toBe('true')
  })

  it('labels the Log out item "Log out" in each locale', () => {
    const expected = { 'en-GB': 'Log out', 'nl-NL': 'Uitloggen', 'de-DE': 'Abmelden' } as const
    for (const [locale, label] of Object.entries(expected)) {
      i18n.global.locale.value = locale as keyof typeof expected
      expect(mountMenu().get('[data-testid="nav-logout"]').text()).toBe(label)
    }
  })

  it('offers Log out as a real, navigable /logout link, not a click handler', () => {
    const wrapper = mountMenu()

    const logout = wrapper.get('[data-testid="nav-logout"]')
    expect(logout.element.tagName).toBe('A')
    expect(logout.attributes('href')).toBe('/logout')
  })
})
