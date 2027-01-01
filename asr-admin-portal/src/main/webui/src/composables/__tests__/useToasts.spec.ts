import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { TOAST_AUTO_DISMISS_MS, useToasts } from '@basic-data-infrastructure/core-ui/composables/useToasts.ts'

describe('useToasts', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    // The queue is module-level state shared across every caller — drain it
    // between tests so one test's toasts never leak into the next.
    const { toasts, dismiss } = useToasts()
    ;[...toasts].forEach((toast) => dismiss(toast.id))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('pushing a message adds it to the queue', () => {
    const { toasts, push } = useToasts()

    push('Request flagged')

    expect(toasts).toHaveLength(1)
    expect(toasts[0]!.message).toBe('Request flagged')
    expect(toasts[0]!.kind).toBe('success')
  })

  it('auto-expires at ~4.5s', () => {
    const { toasts, push } = useToasts()

    push('Request archived')
    expect(toasts).toHaveLength(1)

    vi.advanceTimersByTime(TOAST_AUTO_DISMISS_MS - 1)
    expect(toasts).toHaveLength(1)

    vi.advanceTimersByTime(1)
    expect(toasts).toHaveLength(0)
  })

  it('an explicit dismiss removes it sooner than the auto-expiry', () => {
    const { toasts, push, dismiss } = useToasts()

    const id = push('Request deleted')
    expect(toasts).toHaveLength(1)

    dismiss(id)
    expect(toasts).toHaveLength(0)

    // The cleared auto-dismiss timer must not later throw or double-remove.
    vi.advanceTimersByTime(TOAST_AUTO_DISMISS_MS)
    expect(toasts).toHaveLength(0)
  })

  it('several pushed in quick succession coexist as a list, in order', () => {
    const { toasts, push } = useToasts()

    push('Reminder sent')
    push('Request archived')
    push('Request deleted')

    expect(toasts.map((toast) => toast.message)).toEqual([
      'Reminder sent',
      'Request archived',
      'Request deleted',
    ])
  })

  it('a failure kind is preserved so the renderer can style it distinctly', () => {
    const { toasts, push } = useToasts()

    push('Action failed', 'error')

    expect(toasts[0]!.kind).toBe('error')
  })

  it('a loading toast stays until updated, then shows its outcome in place and dismisses itself', () => {
    const { toasts, push, update } = useToasts()

    const id = push('Fetching…', 'loading')
    vi.advanceTimersByTime(TOAST_AUTO_DISMISS_MS * 2)
    expect(toasts).toEqual([{ id, kind: 'loading', message: 'Fetching…' }])

    update(id, 'Fetched.', 'success')
    expect(toasts).toEqual([{ id, kind: 'success', message: 'Fetched.' }])

    vi.advanceTimersByTime(TOAST_AUTO_DISMISS_MS)
    expect(toasts).toHaveLength(0)
  })
})
