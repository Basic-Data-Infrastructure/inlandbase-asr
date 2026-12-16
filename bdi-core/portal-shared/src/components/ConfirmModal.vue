<script setup lang="ts">
import { onMounted, ref, useId, watch } from 'vue'
import Dialog from 'primevue/dialog'
import ConfirmationBadge, { confirmationActions, type ConfirmationAction } from './ConfirmationBadge.vue'
import ControlButton from './ControlButton.vue'
import FormField from './FormField.vue'

const props = withDefaults(defineProps<{
  visible: boolean
  action: ConfirmationAction
  title: string
  description: string
  confirmLabel: string
  cancelLabel: string
  focusCancel?: boolean
  disabled?: boolean
  noteLabel?: string
  notePlaceholder?: string
  noteRequired?: boolean
  error?: string | null
  testId?: string
  testIds?: Record<string, string>
}>(), { testId: 'confirm-modal', testIds: () => ({}) })
const note = defineModel<string>({ default: '' })
const emit = defineEmits<{ cancel: []; confirm: [] }>()
const titleId = useId()
const noteId = useId()
const errorId = useId()
/**
 * Whether the dialog shows. It follows `visible`, but a modal that is open as the page arrives opens one tick after
 * mounting: PrimeVue moves focus into the dialog (and keeps it there) only on an opening it sees, and without one the
 * first Tab lands on the page behind it.
 */
const shown = ref(false)
onMounted(() => {
  shown.value = props.visible
})
watch(
  () => props.visible,
  (visible) => {
    shown.value = visible
  },
)

/**
 * Focus goes into the dialog as it opens, on its first button (Cancel, the safe choice), unless a control inside
 * already took it: PrimeVue keeps Tab inside a modal, but does not move focus into one without an `autofocus`.
 */
const body = ref<HTMLElement | null>(null)
function focusInside() {
  requestAnimationFrame(() => {
    const root = body.value
    if (!root || root.contains(document.activeElement)) return
    root.querySelector<HTMLElement>('button:not([disabled]), [href], input, textarea, select, [tabindex]:not([tabindex="-1"])')?.focus()
  })
}
const buttonVariant = { approved: 'approve', rejected: 'destructive', review: 'primary' } as const
const buttonClass = 'min-h-11 max-w-full grow wrap-anywhere text-center desktop:min-h-10.5 desktop:grow-0 desktop:text-body'
</script>

<template>
  <Dialog
    :visible="shown"
    modal dismissable-mask append-to="self"
    :draggable="false" :show-header="false"
    :data-testid="testId" :aria-labelledby="titleId"
    :pt="{
      mask: { 'data-testid': `${testId}-mask`, class: 'px-4' },
      content: { class: 'max-desktop:p-0' },
    }"
    class="w-full max-w-modal rounded-modal p-5 shadow-modal desktop:p-8"
    @update:visible="(value: boolean) => { if (!value) emit('cancel') }"
    @show="focusInside"
  >
    <div v-if="visible" ref="body">
      <ConfirmationBadge :action="action" :data-testid="testIds.icon ?? 'modal-icon-badge'" class="mb-4" />
      <h2 :id="titleId" class="mb-2 text-modal-title font-bold tracking-tight">{{ title }}</h2>
      <p class="mb-4 text-body leading-relaxed text-ink-secondary desktop:mb-6">{{ description }}</p>
      <slot />
      <FormField v-if="noteLabel" :label="noteLabel" :optional="!noteRequired" class="mb-6">
        <textarea :id="noteId" v-model="note" :data-testid="testIds.note ?? 'modal-note'" rows="3" :required="noteRequired" :aria-describedby="error ? errorId : undefined" class="rounded-control border border-line-strong p-3 text-body font-normal" :placeholder="notePlaceholder" />
      </FormField>
      <slot name="after-note" />
      <p v-if="error" :id="errorId" :data-testid="testIds.error ?? 'modal-error'" role="alert" class="-mt-3 mb-6 text-label font-medium text-status-rejected">{{ error }}</p>
      <div class="flex flex-wrap gap-2.5">
        <ControlButton
          size="md"
          :autofocus="focusCancel"
          :data-testid="testIds.cancel ?? 'modal-cancel'"
          :class="buttonClass"
          @click="emit('cancel')"
        >{{ cancelLabel }}</ControlButton>
        <ControlButton
          size="md"
          :variant="buttonVariant[confirmationActions[action].tone]"
          :data-testid="testIds.confirm ?? 'modal-confirm'"
          :disabled="disabled"
          :class="buttonClass"
          @click="emit('confirm')"
        >{{ confirmLabel }}</ControlButton>
      </div>
    </div>
  </Dialog>
</template>
