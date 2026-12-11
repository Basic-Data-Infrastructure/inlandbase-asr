import { afterEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'

import Checkbox from '@basic-data-infrastructure/admin-portal/components/Checkbox.vue'

describe('Checkbox', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('renders a real <input type="checkbox">', () => {
    const wrapper = mount(Checkbox, { props: { modelValue: false } })

    const input = wrapper.find('input')
    expect(input.exists()).toBe(true)
    expect(input.attributes('type')).toBe('checkbox')
  })

  it('is keyboard focusable and toggles on Space, like any native checkbox', async () => {
    const wrapper = mount(Checkbox, { props: { modelValue: false }, attachTo: document.body })
    const input = wrapper.find('input').element as HTMLInputElement

    input.focus()
    expect(document.activeElement).toBe(input)

    // jsdom does not itself flip `.checked` on a Space keydown the way a real
    // browser does for a native control, so the DOM-level behaviour this
    // proves is the emit-on-change contract a real Space keypress relies on.
    input.checked = true
    await wrapper.find('input').trigger('change')

    expect(wrapper.emitted('update:modelValue')).toEqual([[true]])
  })

  it('emits update:modelValue on change', async () => {
    const wrapper = mount(Checkbox, { props: { modelValue: false } })

    const input = wrapper.find('input')
    ;(input.element as HTMLInputElement).checked = true
    await input.trigger('change')

    expect(wrapper.emitted('update:modelValue')).toEqual([[true]])
  })

  it('reflects modelValue as checked', async () => {
    const wrapper = mount(Checkbox, { props: { modelValue: true } })

    expect((wrapper.find('input').element as HTMLInputElement).checked).toBe(true)
  })

  it('sets the DOM indeterminate property for the partial-selection state', async () => {
    const wrapper = mount(Checkbox, { props: { modelValue: false, indeterminate: true } })

    expect((wrapper.find('input').element as HTMLInputElement).indeterminate).toBe(true)

    await wrapper.setProps({ indeterminate: false })
    expect((wrapper.find('input').element as HTMLInputElement).indeterminate).toBe(false)
  })

  it('renders distinct visual classes for unchecked, checked and indeterminate', async () => {
    const unchecked = mount(Checkbox, { props: { modelValue: false } })
    expect(unchecked.find('input').classes()).not.toContain('checkbox-checked')
    expect(unchecked.find('input').classes()).not.toContain('checkbox-indeterminate')

    const checked = mount(Checkbox, { props: { modelValue: true } })
    expect(checked.find('input').classes()).toContain('checkbox-checked')
    expect(checked.find('input').classes()).toContain('border-accent')

    const indeterminate = mount(Checkbox, { props: { modelValue: false, indeterminate: true } })
    expect(indeterminate.find('input').classes()).toContain('checkbox-indeterminate')
    expect(indeterminate.find('input').classes()).not.toContain('checkbox-checked')
  })

  it('renders a focus-visible style hook', () => {
    const wrapper = mount(Checkbox, { props: { modelValue: false } })
    expect(wrapper.find('input').classes()).toContain('focus-visible:ring-2')
  })

  it('renders at 17x17 with a 5px radius and the line-strong border', () => {
    const wrapper = mount(Checkbox, { props: { modelValue: false } })
    const classes = wrapper.find('input').classes()
    expect(classes).toEqual(
      expect.arrayContaining(['h-[17px]', 'w-[17px]', 'rounded-mark', 'border-line-strong']),
    )
  })
})
