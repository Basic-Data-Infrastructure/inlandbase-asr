import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'

import ColumnSplitter from '../ColumnSplitter.vue'
import { i18n } from '@/i18n'

function mountSplitter(modelValue = 50) {
  return mount(ColumnSplitter, {
    props: { modelValue, min: 40, max: 65, initial: 54.5, controls: 'left', label: 'Column width' },
    global: { plugins: [i18n] },
  })
}

const emitted = (wrapper: ReturnType<typeof mountSplitter>) =>
  (wrapper.emitted('update:modelValue') ?? []).map(([value]) => value)

describe('ColumnSplitter', () => {
  it('is a vertical separator that names the column it resizes and its limits', () => {
    const bar = mountSplitter().get('[role="separator"]')
    expect(bar.attributes()).toMatchObject({
      'aria-orientation': 'vertical',
      'aria-controls': 'left',
      'aria-valuenow': '50',
      'aria-valuemin': '40',
      'aria-valuemax': '65',
      tabindex: '0',
    })
  })

  it('moves in steps with the arrow keys, and to its limits with Home and End', async () => {
    const wrapper = mountSplitter()
    const bar = wrapper.get('[role="separator"]')
    await bar.trigger('keydown', { key: 'ArrowRight' })
    await bar.trigger('keydown', { key: 'ArrowLeft' })
    await bar.trigger('keydown', { key: 'Home' })
    await bar.trigger('keydown', { key: 'End' })
    expect(emitted(wrapper)).toEqual([52, 48, 40, 65])
  })

  it('never goes past its limits', async () => {
    const wrapper = mountSplitter(65)
    await wrapper.get('[role="separator"]').trigger('keydown', { key: 'ArrowRight' })
    expect(emitted(wrapper)).toEqual([65])
  })

  it('goes back to its starting width on a double click', async () => {
    const wrapper = mountSplitter(62)
    await wrapper.get('[role="separator"]').trigger('dblclick')
    expect(emitted(wrapper)).toEqual([54.5])
  })
})
