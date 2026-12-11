import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'

import UsersView from '@basic-data-infrastructure/admin-portal/views/admin/UsersView.vue'
import { i18n } from '@/i18n'

describe('UsersView', () => {
  it('renders the coming-soon empty state (DELTA-2026086.md §8)', () => {
    i18n.global.locale.value = 'en-GB'
    const wrapper = mount(UsersView, { global: { plugins: [i18n] } })

    const emptyState = wrapper.find('[data-testid="users-empty-state"]')
    expect(emptyState.exists()).toBe(true)
    expect(emptyState.text()).toContain('User management is coming soon')
    // Renders through the shared EmptyStateCard, not a second hand-copied card.
    expect(emptyState.find('[data-testid="empty-state-icon-well"]').exists()).toBe(true)
  })

  it('translates the empty state when the locale switches', () => {
    i18n.global.locale.value = 'nl-NL'
    const wrapper = mount(UsersView, { global: { plugins: [i18n] } })

    expect(wrapper.text()).toContain('Gebruikersbeheer komt binnenkort')
  })
})
