import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'

import ControlButton from '@/components/ControlButton.vue'

/**
 * Hover and the unavailable look hang on `aria-disabled`, because `:enabled`/`:disabled` never match a link. So the
 * attribute must be there exactly when the control is unavailable, for a button and for a link alike.
 */
describe('ControlButton', () => {
  it('is a plain, available button by default', () => {
    const button = mount(ControlButton, { slots: { default: 'Save' } }).get('button')

    expect(button.attributes('type')).toBe('button')
    expect(button.attributes()).not.toHaveProperty('disabled')
    expect(button.attributes()).not.toHaveProperty('aria-disabled')
  })

  it('marks a disabled button both natively and with aria-disabled', () => {
    const button = mount(ControlButton, { props: { disabled: true } }).get('button')

    expect(button.attributes()).toHaveProperty('disabled')
    expect(button.attributes('aria-disabled')).toBe('true')
  })

  it('marks a disabled link with aria-disabled, takes it out of the tab order and swallows its click', async () => {
    const navigate = vi.fn()
    const wrapper = mount(ControlButton, { props: { as: 'a', disabled: true }, attrs: { href: '#new', onClick: navigate } })
    const link = wrapper.get('a')

    expect(link.attributes('aria-disabled')).toBe('true')
    expect(link.attributes('tabindex')).toBe('-1')
    expect(link.attributes()).not.toHaveProperty('type')

    await link.trigger('click')
    expect(navigate).not.toHaveBeenCalled()
  })

  it('lets an available link through to its caller', async () => {
    const navigate = vi.fn()
    const link = mount(ControlButton, { props: { as: 'a' }, attrs: { href: '#new', onClick: navigate } }).get('a')

    expect(link.attributes()).not.toHaveProperty('aria-disabled')
    await link.trigger('click')
    expect(navigate).toHaveBeenCalledOnce()
  })

  it('still takes the click when the caller only sets aria-disabled, so it can explain why it cannot act', async () => {
    const explain = vi.fn()
    const button = mount(ControlButton, { attrs: { 'aria-disabled': true, onClick: explain } }).get('button')

    expect(button.attributes('aria-disabled')).toBe('true')
    expect(button.attributes()).not.toHaveProperty('disabled')
    await button.trigger('click')
    expect(explain).toHaveBeenCalledOnce()
  })

  it('dims an unavailable control at one level, and never dims a selected one', () => {
    const plain = mount(ControlButton, { props: { disabled: true } }).get('button')
    const selected = mount(ControlButton, { props: { disabled: true, selected: true, variant: 'accept' } }).get('button')

    expect(plain.classes()).toContain('aria-disabled:opacity-50')
    expect(selected.classes()).not.toContain('aria-disabled:opacity-50')
  })
})
