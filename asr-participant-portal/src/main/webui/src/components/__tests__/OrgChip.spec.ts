import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

import OrgChip from '@basic-data-infrastructure/participant-portal/components/OrgChip.vue'
import AccountMenu from '@/components/AccountMenu.vue'
import { expectLayoutTiers } from '@/__tests__/responsiveContract'
import { i18n } from '@/i18n'
import { useParticipantsStore } from '@/stores/participants'
import * as wire from '@/data/mock/wire'

/**
 * A single-holding participant chip, mounted straight against the pinia
 * store rather than through a load — {@link useParticipantsStore}'s own
 * fetch is exercised elsewhere, this component only reads `summaries`.
 */
function mountChip() {
  const participants = useParticipantsStore()
  participants.summaries = [
    wire.participantSummary({
      createdAt: '2026-01-04T09:00:00Z',
      participantId: 'p-1',
      legalName: 'Acme Logistics B.V.',
      status: 'Active',
    }),
  ]
  return mount(OrgChip, {
    global: { plugins: [i18n] },
    attachTo: document.body,
  })
}

describe('OrgChip', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  afterEach(() => {
    i18n.global.locale.value = 'en-GB'
  })

  it('renders the single-holding org name as the chip trigger', () => {
    const wrapper = mountChip()
    expect(wrapper.find('[data-testid="org-chip"]').text()).toBe('Acme Logistics B.V.')
  })

  it('opens the popover with an appropriate ARIA role, not tooltip', async () => {
    const wrapper = mountChip()
    await wrapper.find('[data-testid="org-chip"]').trigger('click')

    const popover = wrapper.get('[data-testid="org-chip-popover"]')
    expect(popover.attributes('role')).not.toBe('tooltip')
    expect(popover.attributes('role')).toBeTruthy()
  })

  it('offers Sign out to switch as a real link to the same RP-initiated logout (ADR-00027)', async () => {
    const wrapper = mountChip()
    await wrapper.find('[data-testid="org-chip"]').trigger('click')

    const signOut = wrapper.get('[data-testid="org-chip-sign-out"]')
    expect(signOut.element.tagName).toBe('A')
    expect(signOut.text()).toBe('Sign out to switch')
    const accountMenu = mount(AccountMenu, {
      props: { name: 'x' },
      global: { plugins: [i18n] },
    })
    try {
      expect(signOut.attributes('href')).toBe(accountMenu.get('[data-testid="nav-logout"]').attributes('href'))
      expect(signOut.attributes('href')).toBe('/logout')
    } finally {
      accountMenu.unmount()
      wrapper.unmount()
    }
  })

  it('closes on a click outside the chip', async () => {
    const wrapper = mountChip()
    await wrapper.find('[data-testid="org-chip"]').trigger('click')
    expect(wrapper.find('[data-testid="org-chip-popover"]').exists()).toBe(true)

    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await flushPromises()

    expect(wrapper.find('[data-testid="org-chip-popover"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('closes on Escape', async () => {
    const wrapper = mountChip()
    await wrapper.find('[data-testid="org-chip"]').trigger('click')

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flushPromises()

    expect(wrapper.find('[data-testid="org-chip-popover"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('does not close on a click inside the popover', async () => {
    const wrapper = mountChip()
    await wrapper.find('[data-testid="org-chip"]').trigger('click')

    await wrapper.find('[data-testid="org-chip-popover"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="org-chip-popover"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('truncates its name at 88px on mobile, 150px from tablet and 190px at wide', () => {
    const wrapper = mountChip()

    expectLayoutTiers(wrapper.get('[data-testid="org-chip-name"]').classes(), {
      mobile: ['truncate', 'max-w-[88px]'],
      tablet: ['max-w-[150px]'],
      wide: ['max-w-[190px]'],
    })
  })
})
