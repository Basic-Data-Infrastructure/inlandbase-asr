import { defineComponent, h, nextTick, ref } from 'vue'
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'

import { useDismissable } from '@/composables/useDismissable'

/**
 * A trigger button plus an anchored panel, wired through {@link useDismissable}
 * exactly the way a real popover/menu would: `isOpen` drives the panel's
 * `v-if`, `close` flips it false, and `triggerRef` is the element whose own
 * click must never re-close-then-reopen in the same tick.
 */
const Harness = defineComponent({
  setup() {
    const isOpen = ref(true)
    const triggerRef = ref<HTMLElement | null>(null)
    const panelRef = ref<HTMLElement | null>(null)
    const insideClicks = ref(0)
    useDismissable(isOpen, () => (isOpen.value = false), { triggerRef, panelRef })
    return { isOpen, triggerRef, panelRef, insideClicks }
  },
  render() {
    return h('div', [
      h(
        'button',
        {
          ref: 'triggerRef',
          onClick: () => {
            this.isOpen = !this.isOpen
          },
        },
        'trigger',
      ),
      this.isOpen
        ? h(
            'div',
            {
              ref: 'panelRef',
              class: 'panel',
              onClick: () => {
                this.insideClicks++
              },
            },
            'panel',
          )
        : null,
      h('div', { class: 'outside' }, 'outside'),
    ])
  },
})

function click(el: Element) {
  el.dispatchEvent(new MouseEvent('click', { bubbles: true }))
}

describe('useDismissable', () => {
  it('closes on a click outside the panel', async () => {
    const wrapper = mount(Harness, { attachTo: document.body })
    click(wrapper.get('.outside').element)
    await nextTick()
    expect(wrapper.vm.isOpen).toBe(false)
    wrapper.unmount()
  })

  it('does not close on a click inside the panel', async () => {
    const wrapper = mount(Harness, { attachTo: document.body })
    click(wrapper.get('.panel').element)
    await nextTick()
    expect(wrapper.vm.isOpen).toBe(true)
    wrapper.unmount()
  })

  it('closes on Escape', async () => {
    const wrapper = mount(Harness, { attachTo: document.body })
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await nextTick()
    expect(wrapper.vm.isOpen).toBe(false)
    wrapper.unmount()
  })

  it('closes without reopening when the trigger itself is clicked while open', async () => {
    const wrapper = mount(Harness, { attachTo: document.body })
    click(wrapper.get('button').element)
    await nextTick()
    expect(wrapper.vm.isOpen).toBe(false)
    wrapper.unmount()
  })

  it('adds and removes exactly the listeners it registered, symmetrically, on unmount', () => {
    const addDocument = vi.spyOn(document, 'addEventListener')
    const removeDocument = vi.spyOn(document, 'removeEventListener')
    const wrapper = mount(Harness, { attachTo: document.body })

    const addedTypes = addDocument.mock.calls.map((call) => call[0]).sort()
    wrapper.unmount()
    const removedTypes = removeDocument.mock.calls.map((call) => call[0]).sort()

    expect(addedTypes.length).toBeGreaterThan(0)
    expect(removedTypes).toEqual(addedTypes)

    addDocument.mockRestore()
    removeDocument.mockRestore()
  })

  it('registers no listeners while closed, and starts listening once opened', async () => {
    const addDocument = vi.spyOn(document, 'addEventListener')
    const isOpen = ref(false)
    const close = vi.fn()
    const Comp = defineComponent({
      setup() {
        useDismissable(isOpen, close, {})
        return {}
      },
      render() {
        return h('div')
      },
    })
    mount(Comp, { attachTo: document.body })
    expect(addDocument).not.toHaveBeenCalled()

    isOpen.value = true
    await nextTick()
    expect(addDocument).toHaveBeenCalled()

    addDocument.mockRestore()
  })
})
