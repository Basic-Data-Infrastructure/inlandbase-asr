<script setup lang="ts">
import { useI18n } from 'vue-i18n'

import ImportStateIcon from './ImportStateIcon.vue'
import { useToasts, type ToastKind } from '../composables/useToasts'
import type { ImportTaskState } from '../lib/importTaskState'

// `Toast` alone trips vue/multi-word-component-names; kept as the file name the
// drop's own file list names, disambiguated here instead of renaming the file.
defineOptions({ name: 'AppToast' })

/**
 * Renders whatever {@link useToasts} currently holds, as dark pills (the import pill's look) stacked bottom centre —
 * any admin screen can mount this once and every `push()` call from anywhere
 * shows up here, since the queue itself lives in the composable, not in this
 * component's own state.
 *
 * `role="status"`/`aria-live="polite"` (rather than `alert`/`assertive`):
 * these are confirmations of something the admin just did themselves, not an
 * interruption that needs to preempt whatever they are doing — `alert` is
 * reserved for the existing inline failure banners this deliberately stays
 * visually distinct from.
 *
 * The live-region role sits on the always-rendered `toast-region` wrapper,
 * not on the per-toast `v-for` nodes: assistive technology only announces
 * mutations *inside* a region that already existed, so a node that is itself
 * freshly inserted — role and message together — is commonly not announced
 * at all. The wrapper is present from mount; toasts arrive as content
 * mutations inside it.
 */
const { toasts, dismiss } = useToasts()
const { t } = useI18n()

const ICON_STATE: Record<ToastKind, ImportTaskState> = { loading: 'RUNNING', success: 'SUCCEEDED', error: 'FAILED' }
const ICON_STROKE: Record<ToastKind, string> = {
  loading: 'stroke-current',
  success: 'stroke-status-approved',
  error: 'stroke-danger-on-dark',
}
</script>

<template>
  <!-- Each pill rises in from the bottom and sinks back down when it goes; who asks for reduced motion gets a plain fade. -->
  <TransitionGroup
    tag="div"
    name="toast"
    data-testid="toast-region"
    role="status"
    aria-live="polite"
    aria-atomic="false"
    class="pointer-events-none fixed inset-x-4 bottom-6 z-60 flex flex-col items-center gap-2"
  >
    <!-- The dark pill of the import progress, so every "this is happening / this happened" reads the same; the icon
         carries the outcome's colour. -->
    <div
      v-for="toast in toasts"
      :key="toast.id"
      :data-testid="`toast-${toast.id}`"
      :data-kind="toast.kind"
      class="pointer-events-auto flex max-w-xl items-center gap-3 rounded-row border border-sidebar bg-sidebar px-4 py-3 text-body-sm font-semibold text-sidebar-ink-active shadow-modal"
    >
      <ImportStateIcon
        data-testid="toast-icon"
        :state="ICON_STATE[toast.kind]"
        width="16"
        height="16"
        class="shrink-0"
        :class="ICON_STROKE[toast.kind]"
      />
      <span class="flex-1">{{ toast.message }}</span>
      <button
        v-if="toast.kind !== 'loading'"
        type="button"
        data-testid="toast-dismiss"
        class="-my-1 -mr-1.5 flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-icon text-sidebar-ink hover:bg-sidebar-raised hover:text-sidebar-ink-active"
        :aria-label="t('importTask.dismiss')"
        @click="dismiss(toast.id)"
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true">
          <path d="M18 6 6 18M6 6l12 12" />
        </svg>
      </button>
    </div>
  </TransitionGroup>
</template>

<style scoped>
.toast-enter-active {
  transition:
    opacity 200ms ease-out,
    transform 200ms ease-out;
}
.toast-leave-active {
  transition:
    opacity 200ms ease-in,
    transform 200ms ease-in;
}
.toast-enter-from {
  opacity: 0;
  transform: translateY(0.75rem);
}
.toast-leave-to {
  opacity: 0;
  transform: translateY(0.75rem);
}
@media (prefers-reduced-motion: reduce) {
  .toast-enter-from,
  .toast-leave-to {
    transform: none;
  }
}
</style>
