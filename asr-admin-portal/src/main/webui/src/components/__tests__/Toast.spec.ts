import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'

import Toast from '@basic-data-infrastructure/core-ui/components/Toast.vue'
import { useToasts } from '@/composables/useToasts'
import { i18n } from '@/i18n'

const mountToast = () => mount(Toast, { global: { plugins: [i18n] } })

describe('Toast', () => {
  beforeEach(() => {
    const { toasts, dismiss } = useToasts()
    ;[...toasts].forEach((toast) => dismiss(toast.id))
  })

  afterEach(() => {
    const { toasts, dismiss } = useToasts()
    ;[...toasts].forEach((toast) => dismiss(toast.id))
  })

  it('renders an always-present live region that carries each toast message', () => {
    const { push } = useToasts()
    push('Request flagged')
    const wrapper = mountToast()

    const region = wrapper.find('[data-testid="toast-region"]')
    expect(region.attributes('role')).toBe('status')
    expect(region.attributes('aria-live')).toBe('polite')
    expect(region.text()).toContain('Request flagged')
  })

  it('offers a working dismiss control', async () => {
    const { push, toasts } = useToasts()
    push('Request archived')
    const wrapper = mountToast()

    expect(wrapper.find(`[data-testid="toast-${toasts[0]!.id}"]`).exists()).toBe(true)
    await wrapper.find('[data-testid="toast-dismiss"]').trigger('click')

    expect(wrapper.find('[data-testid="toast-dismiss"]').exists()).toBe(false)
    expect(toasts).toHaveLength(0)
  })

  it('renders success and failure toasts with their own icon colour', () => {
    const { push, toasts } = useToasts()
    push('Request deleted', 'success')
    push('Action failed', 'error')
    const wrapper = mountToast()

    const [successToast, errorToast] = toasts.map((toast) =>
      wrapper.get(`[data-testid="toast-${toast.id}"]`),
    )
    expect(successToast!.attributes('data-kind')).toBe('success')
    expect(errorToast!.attributes('data-kind')).toBe('error')
    expect(successToast!.get('[data-testid="toast-icon"]').classes()).toContain('stroke-status-approved')
    expect(errorToast!.get('[data-testid="toast-icon"]').classes()).toContain('stroke-danger-on-dark')
  })
})
