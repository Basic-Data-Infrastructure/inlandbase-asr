import { afterEach, describe, expect, it } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import { nextTick } from 'vue'
import ConfirmModal from '@/components/ConfirmModal.vue'

const wrappers: ReturnType<typeof mount>[] = []
function open(overrides = {}) {
  const wrapper = mount(ConfirmModal, {
    attachTo: document.body,
    props: { visible: true, action: 'approve', title: 'Approve request?', description: 'Bauer Transport GmbH', confirmLabel: 'Approve', cancelLabel: 'Cancel', ...overrides },
    global: { plugins: [PrimeVue], stubs: { transition: false } },
  })
  wrappers.push(wrapper)
  return wrapper
}
afterEach(() => wrappers.splice(0).forEach((wrapper) => wrapper.unmount()))

describe('ConfirmModal', () => {
  it('names the dialog from its heading and emits cancellation from Escape', async () => {
    const wrapper = open()
    await flushPromises()
    const dialog = wrapper.get('[role="dialog"]')
    expect(document.getElementById(dialog.attributes('aria-labelledby')!)?.textContent).toBe('Approve request?')
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }))
    await nextTick()
    expect(wrapper.emitted('cancel')).toHaveLength(1)
  })

  it('keeps a failed decision and typed note visible so the parent can retry', async () => {
    const wrapper = open({ noteLabel: 'Reason', noteRequired: true, disabled: true })
    const confirm = wrapper.get('[data-testid="modal-confirm"]')
    expect(confirm.attributes('disabled')).toBeDefined()
    await wrapper.get('textarea').setValue('Checked the mandate')
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual(['Checked the mandate'])
    await wrapper.setProps({ modelValue: 'Checked the mandate', disabled: false, error: 'Could not save' })
    expect(wrapper.get('[role="alert"]').text()).toBe('Could not save')
    expect((wrapper.get('textarea').element as HTMLTextAreaElement).value).toBe('Checked the mandate')
    await confirm.trigger('click')
    expect(wrapper.emitted('confirm')).toHaveLength(1)
    expect(wrapper.find('[role="dialog"]').exists()).toBe(true)
  })
})
