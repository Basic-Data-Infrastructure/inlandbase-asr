import { reactive } from 'vue'

/**
 * The shared toast/snackbar primitive (2026-08-31 admin-portal drop): row
 * actions across the admin portal today succeed or fail with no visible
 * confirmation, only the (already-existing) inline error banner on failure.
 * A single module-level list — not a per-component `ref` — so any admin
 * screen's own `<Toast />` reads the SAME queue `useToasts()` pushes to,
 * without wiring a store or prop-drilling a shared instance through the
 * component tree; `RequestsListView` is the first caller, not the only one.
 */
export type ToastKind = 'success' | 'error' | 'loading'

export interface ToastEntry {
  readonly id: number
  readonly kind: ToastKind
  readonly message: string
}

/** ~4.5s: long enough to read a short confirmation, short enough not to pile up. */
export const TOAST_AUTO_DISMISS_MS = 4500

const toasts = reactive<ToastEntry[]>([])
let nextId = 0
const timers = new Map<number, ReturnType<typeof setTimeout>>()

function dismiss(id: number) {
  const index = toasts.findIndex((toast) => toast.id === id)
  if (index !== -1) toasts.splice(index, 1)
  const timer = timers.get(id)
  if (timer) {
    clearTimeout(timer)
    timers.delete(id)
  }
}

function startTimer(id: number) {
  timers.set(
    id,
    setTimeout(() => dismiss(id), TOAST_AUTO_DISMISS_MS),
  )
}

/** A `loading` toast stays until {@link update} says how it went; the others dismiss themselves. */
function push(message: string, kind: ToastKind = 'success'): number {
  const id = ++nextId
  toasts.push({ id, kind, message })
  if (kind !== 'loading') startTimer(id)
  return id
}

/** Turns a toast (a `loading` one, typically) into its outcome in place, so one pill tells the whole story. */
function update(id: number, message: string, kind: ToastKind): void {
  const index = toasts.findIndex((toast) => toast.id === id)
  if (index === -1) {
    push(message, kind)
    return
  }
  toasts.splice(index, 1, { id, kind, message })
  if (kind !== 'loading' && !timers.has(id)) startTimer(id)
}

export function useToasts() {
  return { toasts, push, update, dismiss }
}
