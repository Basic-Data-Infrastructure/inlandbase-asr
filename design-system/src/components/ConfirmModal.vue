<script setup lang="ts">
import { onMounted, ref, useId, watch } from 'vue'
import Dialog from 'primevue/dialog'
import ConfirmationBadge, { confirmationActions, type ConfirmationAction } from './ConfirmationBadge.vue'
import ControlButton from './ControlButton.vue'
import FormField from './FormField.vue'
import MessageBox from './MessageBox.vue'

const props = withDefaults(defineProps<{
  visible: boolean
  action: ConfirmationAction
  title: string
  /** Left out when the default slot says it, e.g. the message being answered. */
  description?: string
  confirmLabel: string
  cancelLabel: string
  focusCancel?: boolean
  disabled?: boolean
  noteLabel?: string
  notePlaceholder?: string
  noteRequired?: boolean
  /** The note is a message that leaves the register: who gets it, worded, heads the field's message box in blue. */
  noteRecipient?: string
  /** The most characters the note takes; set, the field stops there and counts down under it. */
  noteMaxLength?: number
  /** What is wrong with the note, under the field (a required note left empty); the action's own failure is `error`. */
  noteError?: string | null
  error?: string | null
  testId?: string
  testIds?: Record<string, string>
}>(), { testId: 'confirm-modal', testIds: () => ({}) })
const note = defineModel<string>({ default: '' })
const emit = defineEmits<{ cancel: []; confirm: [] }>()
const titleId = useId()
const noteId = useId()
const errorId = useId()
const noteErrorId = useId()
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
const buttonVariant = { approved: 'approve', rejected: 'destructive', review: 'primary', caution: 'caution' } as const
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
      <p v-if="description" class="mb-4 text-body leading-relaxed text-ink-secondary desktop:mb-6">{{ description }}</p>
      <slot />
      <FormField v-if="noteLabel" :label="noteLabel" :optional="!noteRequired" class="mb-6">
        <component :is="noteRecipient ? MessageBox : 'div'" class="flex flex-col" :class="{ 'has-focus-visible:outline-2 has-focus-visible:outline-accent has-aria-invalid:border-status-rejected has-aria-invalid:bg-status-rejected-soft': noteRecipient }" v-bind="noteRecipient ? { tone: 'sent', white: true, label: noteRecipient } : {}">
        <textarea
          :id="noteId" v-model="note" :data-testid="testIds.note ?? 'modal-note'" rows="3" :required="noteRequired"
          :maxlength="noteMaxLength" :aria-invalid="noteError ? true : undefined"
          :aria-describedby="[noteError ? noteErrorId : '', error ? errorId : ''].join(' ').trim() || undefined"
          class="p-3 text-body font-normal aria-invalid:border-status-rejected aria-invalid:bg-status-rejected-soft"
          :class="noteRecipient ? 'block w-full bg-transparent px-4 pt-2 outline-none' : 'rounded-control border border-line-strong'"
          :placeholder="notePlaceholder"
        />
        </component>
        <span v-if="noteError || noteMaxLength" class="flex items-start justify-between gap-3 text-hint">
          <span v-if="noteError" :id="noteErrorId" :data-testid="testIds.noteError ?? 'modal-note-error'" class="font-medium text-status-rejected">{{ noteError }}</span>
          <span v-if="noteMaxLength" :data-testid="testIds.noteCount ?? 'modal-note-count'" class="ml-auto shrink-0 font-normal tabular-nums text-ink-muted">{{ note.length }}/{{ noteMaxLength }}</span>
        </span>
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
