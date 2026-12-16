<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, useId } from 'vue'
import { useI18n } from 'vue-i18n'
import Dialog from 'primevue/dialog'

/**
 * The reason an assessment write asks for — a document's approve/reject/expire or an identifier's
 * verify/reject — in a modal over the page, so it is in view wherever the admin chose the action. It
 * names the action (`title`) and what it applies to (`subject`), and takes focus on the reason field.
 * It owns no state: the typed reason is the parent's `v-model`, `error` is the failed write the parent
 * reports back, and closing it (Cancel, Escape, the mask) emits `cancel`.
 */
export type ReasonTone = 'approve' | 'reject' | 'neutral'

const props = defineProps<{
  readonly title: string
  readonly subject: string
  /** What the action does, in a sentence or two, when that is not plain from the title (revoking a document). */
  readonly description?: string
  readonly tone: ReasonTone
  readonly pending: boolean
  readonly error: string | null
}>()
const reason = defineModel<string>({ required: true })
const emit = defineEmits<{ cancel: []; confirm: [] }>()

const { t } = useI18n()
const input = ref<HTMLTextAreaElement | null>(null)
// The dialog shows no PrimeVue header, so its accessible name is the heading below.
const titleId = useId()

const BADGE: Record<ReasonTone, string> = {
  approve: 'bg-status-approved-soft text-status-approved',
  reject: 'bg-status-rejected-soft text-status-rejected',
  neutral: 'bg-status-review-soft text-status-review',
}
const CONFIRM: Record<ReasonTone, string> = {
  approve: 'bg-status-approved',
  reject: 'bg-status-rejected',
  neutral: 'bg-accent',
}

async function focusReason() {
  await nextTick()
  input.value?.focus()
}
// Opened in the same tick as the dialog mounts, so focus the field once it is in the DOM.
void focusReason()

// The control that opened the prompt (the button the admin pressed) gets focus back when it closes, however it
// closes: Cancel, Escape or the mask. Otherwise focus drops to the page body and a keyboard user starts over at the top.
const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
onBeforeUnmount(() => {
  const back = opener
  if (!back) return
  void nextTick(() => {
    if (back.isConnected && (document.activeElement === document.body || document.activeElement === null)) back.focus()
  })
})
</script>

<template>
  <Dialog
    :visible="true"
    modal
    dismissable-mask
    append-to="self"
    :draggable="false"
    :show-header="false"
    data-testid="reason-prompt-dialog"
    :aria-labelledby="titleId"
    :pt="{ mask: { 'data-testid': 'reason-prompt-dialog-mask' } }"
    class="w-full max-w-modal rounded-modal p-8 shadow-modal"
    @show="focusReason"
    @update:visible="(value: boolean) => { if (!value) emit('cancel') }"
  >
    <div data-testid="reason-prompt" class="flex flex-col">
      <div
        class="mb-4 flex h-12 w-12 items-center justify-center rounded-full"
        :class="BADGE[props.tone]"
        aria-hidden="true"
      >
        <svg v-if="props.tone === 'approve'" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
          <path d="M20 6 9 17l-5-5" />
        </svg>
        <svg v-else-if="props.tone === 'reject'" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
          <path d="M18 6 6 18M6 6l12 12" />
        </svg>
        <svg v-else width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
      </div>
      <h2 :id="titleId" data-testid="reason-prompt-title" class="mb-1 text-modal-title font-bold tracking-tight">
        {{ props.title }}
      </h2>
      <p data-testid="reason-prompt-subject" class="text-body leading-relaxed text-ink-secondary" :class="props.description ? 'mb-3' : 'mb-6'">
        {{ props.subject }}
      </p>
      <p v-if="props.description" data-testid="reason-prompt-description" class="mb-6 text-body leading-relaxed text-ink">
        {{ props.description }}
      </p>
      <label class="mb-6 flex flex-col gap-1.5 text-label font-medium">
        <!-- Required, without a mark: most fields are, and the confirm button waits for a note. -->
        <span>{{ t('details.modal.noteLabel') }}</span>
        <textarea
          ref="input"
          v-model="reason"
          data-testid="reason-prompt-input"
          rows="3"
          required
          class="rounded-control border border-line-strong p-3 text-body font-normal"
          :placeholder="t('details.modal.reasonPlaceholder')"
        ></textarea>
      </label>
      <p
        v-if="props.error"
        data-testid="reason-prompt-error"
        role="alert"
        class="-mt-3 mb-6 text-label font-medium text-status-rejected"
      >
        {{ props.error }}
      </p>
      <div class="flex justify-start gap-2.5">
        <button
          type="button"
          data-testid="reason-prompt-cancel"
          class="h-(--control-h-md) cursor-pointer rounded-control border border-line-strong bg-white px-4.5 text-body font-medium"
          @click="emit('cancel')"
        >
          {{ t('details.modal.cancel') }}
        </button>
        <button
          type="button"
          data-testid="reason-prompt-confirm"
          :disabled="reason.trim() === '' || props.pending"
          class="h-(--control-h-md) cursor-pointer rounded-control px-5 text-body font-semibold text-white disabled:cursor-not-allowed disabled:opacity-45"
          :class="CONFIRM[props.tone]"
          @click="emit('confirm')"
        >
          {{ props.title }}
        </button>
      </div>
    </div>
  </Dialog>
</template>
