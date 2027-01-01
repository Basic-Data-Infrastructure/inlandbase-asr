<script setup lang="ts">
import { useI18n } from 'vue-i18n'

defineProps<{ message: string }>()
defineEmits<{ dismiss: [] }>()
const { t } = useI18n()
</script>

<template>
  <!-- Keep the live region mounted so assistive technology announces new messages. -->
  <div role="status" aria-live="polite" data-testid="copy-notification"
    class="pointer-events-none fixed inset-x-4 bottom-6 z-60 flex justify-center">
    <Transition name="toast">
      <div v-if="message"
        class="pointer-events-auto flex max-w-xl items-center gap-3 rounded-row border border-sidebar bg-sidebar px-4 py-3 text-body-sm font-semibold text-sidebar-ink-active shadow-modal">
        <span>{{ message }}</span>
        <button type="button" :aria-label="t('importTask.dismiss')"
          class="-my-1 -mr-1.5 flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-icon text-sidebar-ink hover:bg-sidebar-raised hover:text-sidebar-ink-active"
          @click="$emit('dismiss')">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true">
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.toast-enter-active {
  transition:
    opacity 200ms ease-out,
    transform 200ms ease-out;
}
.toast-leave-active {
  transition: opacity 150ms ease-in;
}
.toast-enter-from {
  opacity: 0;
  transform: translateY(0.75rem);
}
.toast-leave-to {
  opacity: 0;
}
@media (prefers-reduced-motion: reduce) {
  .toast-enter-from {
    transform: none;
  }
}
</style>
