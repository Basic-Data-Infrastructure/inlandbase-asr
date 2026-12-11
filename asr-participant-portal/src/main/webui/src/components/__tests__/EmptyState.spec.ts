import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'

import EmptyState from '@/components/EmptyState.vue'

/**
 * COMP-1022: the shared empty-state presentation (icon well + heading + hint
 * text) both "My applications" and "My systems" render into when their list
 * is empty.
 */
describe('EmptyState', () => {
  it('renders the icon well, heading and hint text from props', () => {
    const wrapper = mount(EmptyState, {
      props: { heading: 'No applications yet', hint: 'Start your first application.' },
    })

    wrapper.get('[data-testid="empty-state-icon"]')
    expect(wrapper.text()).toContain('No applications yet')
    expect(wrapper.text()).toContain('Start your first application.')
  })

  it('lets a caller replace the default icon via the icon slot', () => {
    const wrapper = mount(EmptyState, {
      props: { heading: 'No systems yet', hint: 'Add your first system.' },
      slots: { icon: '<span data-testid="custom-icon">*</span>' },
    })

    expect(wrapper.find('[data-testid="custom-icon"]').exists()).toBe(true)
  })
})
