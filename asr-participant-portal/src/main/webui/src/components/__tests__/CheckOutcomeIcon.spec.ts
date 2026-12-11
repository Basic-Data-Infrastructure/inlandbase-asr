import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'

import CheckOutcomeIcon from '@/components/CheckOutcomeIcon.vue'
import type { CheckResult } from '@/data'

/**
 * COMP-1184: every marker is 18x18, and the undecided branch is a filled
 * #f1f2f5 chip with a `?` glyph rather than the empty ring it used to render.
 */
describe('CheckOutcomeIcon', () => {
  it('renders the decided outcomes at 18x18', () => {
    for (const outcome of ['SATISFIED', 'FAILED', 'MISSING'] as const) {
      const wrapper = mount(CheckOutcomeIcon, { props: { outcome } })
      expect(wrapper.classes()).toContain('h-[18px]')
      expect(wrapper.classes()).toContain('w-[18px]')
    }
  })

  it.each(['PENDING', 'AWAITING_JUDGEMENT', 'NOT_APPLICABLE'] as const)(
    'renders %s as a filled #f1f2f5 chip with a ? glyph, at 18x18',
    (outcome) => {
      const wrapper = mount(CheckOutcomeIcon, { props: { outcome } })
      const chip = wrapper.get('[data-testid="check-outcome-undecided"]')

      expect(chip.classes()).toContain('bg-line-soft')
      expect(chip.classes()).toContain('h-[18px]')
      expect(chip.classes()).toContain('w-[18px]')
      expect(chip.text()).toBe('?')
      // Not the old empty-ring rendering.
      expect(chip.classes()).not.toContain('border-line-strong')
    },
  )

  it('renders SATISFIED as a filled green check, unaffected by the undecided-chip change', () => {
    const wrapper = mount(CheckOutcomeIcon, { props: { outcome: 'SATISFIED' satisfies CheckResult['outcome'] } })
    expect(wrapper.find('[data-testid="check-outcome-undecided"]').exists()).toBe(false)
    expect(wrapper.classes()).toContain('bg-status-approved-soft')
  })
})
