import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'

import EmptyStateCard from '@basic-data-infrastructure/admin-portal/components/EmptyStateCard.vue'

/**
 * The shared empty/unavailable-state card (2026-08-31 design drop): geometry contract plus
 * the icon-slot override and optional retry affordance. Three admin screens
 * (UsersView/ParticipantsListView/ParticipantDetailView) render this component instead of
 * their own hand-copied padding block; their own specs pin that each still shows the card at
 * its own anchor.
 */
describe('EmptyStateCard', () => {
  it('renders the 14px radius, 56/32 padding card geometry', () => {
    const wrapper = mount(EmptyStateCard)

    const card = wrapper.get('[data-testid="empty-state-card"]')
    expect(card.classes()).toContain('rounded-card')
    expect(card.classes()).toContain('py-[56px]')
    expect(card.classes()).toContain('px-[32px]')
  })

  it('renders a 54x54 accent-soft icon well with an accent-coloured stroke', () => {
    const wrapper = mount(EmptyStateCard)

    const well = wrapper.get('[data-testid="empty-state-icon-well"]')
    expect(well.classes()).toContain('h-[54px]')
    expect(well.classes()).toContain('w-[54px]')
    expect(well.classes()).toContain('bg-accent-soft')
    expect(well.classes()).toContain('text-accent')
    expect(well.find('svg').exists()).toBe(true)
  })

  it('renders a 17px/600 heading and 13.5px body when given', () => {
    const wrapper = mount(EmptyStateCard, {
      props: { heading: 'Nothing here yet', body: 'Come back later.' },
    })

    const heading = wrapper.get('[data-testid="empty-state-heading"]')
    expect(heading.classes()).toContain('text-[17px]')
    expect(heading.classes()).toContain('font-semibold')
    expect(heading.text()).toBe('Nothing here yet')

    const body = wrapper.get('[data-testid="empty-state-body"]')
    expect(body.classes()).toContain('text-[13.5px]')
    expect(body.text()).toBe('Come back later.')
  })

  it('renders neither heading nor body when neither is given', () => {
    const wrapper = mount(EmptyStateCard)

    expect(wrapper.find('[data-testid="empty-state-heading"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="empty-state-body"]').exists()).toBe(false)
  })

  it('overrides the default icon via the icon slot', () => {
    const wrapper = mount(EmptyStateCard, {
      slots: { icon: '<span data-testid="custom-icon">*</span>' },
    })

    expect(wrapper.find('[data-testid="custom-icon"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="empty-state-icon-well"]').find('svg').exists()).toBe(false)
  })

  it('renders no retry control when no retry label is given', () => {
    const wrapper = mount(EmptyStateCard)

    expect(wrapper.find('[data-testid="empty-state-retry"]').exists()).toBe(false)
  })

  it('renders and emits the retry control when a retry label is given', async () => {
    const wrapper = mount(EmptyStateCard, { props: { retryLabel: 'Try again' } })

    const retry = wrapper.get('[data-testid="empty-state-retry"]')
    expect(retry.text()).toBe('Try again')

    await retry.trigger('click')

    expect(wrapper.emitted('retry')).toHaveLength(1)
  })

  it('honours a caller-supplied root data-testid (attrs fallthrough) and retryTestId, for an existing screen to keep its own anchor', () => {
    const wrapper = mount(EmptyStateCard, {
      props: { retryTestId: 'retry-button', retryLabel: 'Retry' },
      attrs: { 'data-testid': 'service-unavailable' },
    })

    expect(wrapper.find('[data-testid="service-unavailable"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="retry-button"]').exists()).toBe(true)
  })
})
