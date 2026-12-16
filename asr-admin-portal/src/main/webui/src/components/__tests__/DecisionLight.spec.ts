import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

import DecisionLight from '@basic-data-infrastructure/admin-portal/components/DecisionLight.vue'
import { i18n } from '@/i18n'
import type { CheckResult, AttributeRequirement } from '@/data'
import * as wire from '@/data/mock/wire'

const check = (over: Partial<CheckResult>): CheckResult =>
  wire.checkResult({
    checkId: 'check',
    outcome: 'SATISFIED',
    submitObs: 'ADVISORY',
    acceptObs: 'ADVISORY',
    messageKey: 'checks.check',
    defaultMessage: 'A check',
    ...over,
  })

const decision = (over: Partial<AttributeRequirement>): AttributeRequirement => wire.attributeRequirement({
  id: 'valid-registered-company',
  labelKey: 'onboarding.evaluation.decision.valid-registered-company',
  defaultLabel: 'Valid, registered company',
  suggestedRollup: 'GREEN',
  checks: [],
  ...over,
})

function mountLight(over: Partial<AttributeRequirement>) {
  return mount(DecisionLight, {
    props: { decision: decision(over) },
    global: { plugins: [i18n] },
    attachTo: document.body,
  })
}

describe('DecisionLight', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('renders no light at all when the response offers no suggested rollup (a decision with no evidence)', () => {
    const wrapper = mountLight({ suggestedRollup: undefined, checks: [] })

    expect(wrapper.find('[data-testid="decision-light"]').exists()).toBe(false)
  })

  it.each(['GREEN', 'ATTENTION', 'WAITING', 'RED'] as const)(
    'renders the %s the payload states',
    (suggestedRollup) => {
      const wrapper = mountLight({ suggestedRollup, checks: [check({})] })

      expect(wrapper.find('[data-testid="decision-light"]').attributes('data-rollup')).toBe(
        suggestedRollup,
      )
    },
  )

  it('renders the payload rollup even where a naive recomputation from the checks would disagree', () => {
    // Every check here is SATISFIED, so any client-side rule would say GREEN.
    // The backend says RED — its rule is the register's, and this screen has
    // no vote. A recomputing implementation fails exactly here.
    const wrapper = mountLight({
      suggestedRollup: 'RED',
      checks: [check({ checkId: 'a', outcome: 'SATISFIED' }), check({ checkId: 'b', outcome: 'SATISFIED' })],
    })

    expect(wrapper.find('[data-testid="decision-light"]').attributes('data-rollup')).toBe('RED')
  })

  it('renders no light for a suggestion-less decision even when it carries checks', () => {
    const wrapper = mountLight({ suggestedRollup: undefined, checks: [check({ outcome: 'FAILED' })] })

    expect(wrapper.find('[data-testid="decision-light"]').exists()).toBe(false)
  })

  it("opens a popup listing the decision's own evidence on click, and only that", async () => {
    const wrapper = mountLight({
      suggestedRollup: 'WAITING',
      checks: [
        check({ checkId: 'a', defaultMessage: 'Check A', outcome: 'SATISFIED' }),
        check({ checkId: 'b', defaultMessage: 'Check B', outcome: 'MISSING', acceptObs: 'BLOCKS' }),
      ],
    })

    expect(wrapper.find('[data-testid="decision-light-popup"]').exists()).toBe(false)

    await wrapper.find('[data-testid="decision-light"]').trigger('click')

    const popup = wrapper.find('[data-testid="decision-light-popup"]')
    expect(popup.exists()).toBe(true)
    expect(popup.findAll('[data-testid="decision-light-check"]')).toHaveLength(2)
    expect(popup.text()).toContain('Check A')
    expect(popup.text()).toContain('Check B')
  })

  it('filters out checks enforced at submission time from the popup (option A)', async () => {
    const wrapper = mountLight({
      suggestedRollup: 'GREEN',
      checks: [
        check({ checkId: 'submit-check', defaultMessage: 'Submit gate check', submitObs: 'BLOCKS' }),
        check({ checkId: 'review-check', defaultMessage: 'Review check', submitObs: 'ADVISORY' }),
      ],
    })

    await wrapper.find('[data-testid="decision-light"]').trigger('click')

    const popup = wrapper.find('[data-testid="decision-light-popup"]')
    expect(popup.exists()).toBe(true)
    expect(popup.findAll('[data-testid="decision-light-check"]')).toHaveLength(1)
    expect(popup.text()).not.toContain('Submit gate check')
    expect(popup.text()).toContain('Review check')
  })

  it('closes on a click outside the popup', async () => {
    const wrapper = mountLight({ suggestedRollup: 'GREEN', checks: [check({})] })
    await wrapper.find('[data-testid="decision-light"]').trigger('click')
    expect(wrapper.find('[data-testid="decision-light-popup"]').exists()).toBe(true)

    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await flushPromises()

    expect(wrapper.find('[data-testid="decision-light-popup"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('closes on Escape', async () => {
    const wrapper = mountLight({ suggestedRollup: 'GREEN', checks: [check({})] })
    await wrapper.find('[data-testid="decision-light"]').trigger('click')

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flushPromises()

    expect(wrapper.find('[data-testid="decision-light-popup"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('does not close on a click inside the popup', async () => {
    const wrapper = mountLight({ suggestedRollup: 'GREEN', checks: [check({})] })
    await wrapper.find('[data-testid="decision-light"]').trigger('click')

    await wrapper.find('[data-testid="decision-light-popup"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="decision-light-popup"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('closes on a second click of its own trigger, without immediately reopening', async () => {
    const wrapper = mountLight({ suggestedRollup: 'GREEN', checks: [check({})] })
    await wrapper.find('[data-testid="decision-light"]').trigger('click')
    expect(wrapper.find('[data-testid="decision-light-popup"]').exists()).toBe(true)

    await wrapper.find('[data-testid="decision-light"]').trigger('click')

    expect(wrapper.find('[data-testid="decision-light-popup"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('adds document listeners only while open and removes them on close and on unmount', async () => {
    const addSpy = vi.spyOn(document, 'addEventListener')
    const removeSpy = vi.spyOn(document, 'removeEventListener')

    const wrapper = mountLight({ suggestedRollup: 'GREEN', checks: [check({})] })
    expect(addSpy).not.toHaveBeenCalled()

    await wrapper.find('[data-testid="decision-light"]').trigger('click')
    expect(addSpy).toHaveBeenCalledWith('click', expect.any(Function), true)
    expect(addSpy).toHaveBeenCalledWith('keydown', expect.any(Function))

    await wrapper.find('[data-testid="decision-light"]').trigger('click')
    expect(removeSpy).toHaveBeenCalledWith('click', expect.any(Function), true)
    expect(removeSpy).toHaveBeenCalledWith('keydown', expect.any(Function))

    removeSpy.mockClear()
    await wrapper.find('[data-testid="decision-light"]').trigger('click')
    wrapper.unmount()
    expect(removeSpy).toHaveBeenCalledWith('click', expect.any(Function), true)
    expect(removeSpy).toHaveBeenCalledWith('keydown', expect.any(Function))
  })
})
