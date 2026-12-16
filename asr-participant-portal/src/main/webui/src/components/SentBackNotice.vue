<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import ConfirmModal from '@/components/ConfirmModal.vue'
import type { RejectedItem } from '@/lib/rejectedItems'

/**
 * What a sent-back request needs before it can go through, in the wizard. The register administrator's note and
 * the list of things to fix open in a modal as the applicant arrives, so it is the first thing seen; after closing,
 * a thin bar keeps the summary in view and opens the modal again.
 */
const props = defineProps<{ note?: string | null; items?: readonly RejectedItem[] }>()

const emit = defineEmits<{ 'open-item': [item: RejectedItem] }>()

const { t } = useI18n()

const open = ref(true)
/** The bar's button that opens the message again: focus returns there when the modal closes. */
const reopen = ref<HTMLButtonElement | null>(null)

function close() {
  open.value = false
  void nextTick(() => reopen.value?.focus())
}

const documentCount = computed(() => (props.items ?? []).filter((item) => item.kind === 'document').length)
const termsRejected = computed(() => (props.items ?? []).some((item) => item.kind === 'terms'))

/** "1 document vervangen · voorwaarden opnieuw ondertekenen": what is left, in one line. */
const summary = computed(() =>
  [
    documentCount.value > 0 ? t('applicant.apply.sentBack.summary.documents', documentCount.value) : '',
    termsRejected.value ? t('applicant.apply.sentBack.summary.terms') : '',
  ]
    .filter(Boolean)
    .join(' · '),
)

const first = computed(() => props.items?.[0])

function itemLabel(item: RejectedItem): string {
  if (item.kind === 'terms') return t('applicant.requestDetails.rejectedItems.terms')
  return t('applicant.requestDetails.rejectedItems.document', {
    name: item.label ?? t('applicant.apply.verification.document.unnamed'),
  })
}

function goToFirst() {
  open.value = false
  if (first.value) emit('open-item', first.value)
}
</script>

<template>
  <div>
    <div
      data-testid="sent-back-bar"
      class="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-card border border-status-review/40 bg-status-review-soft px-4 py-2.5 text-label"
    >
      <span class="flex-1 font-semibold text-status-review">
        {{ t('applicant.apply.sentBack.bar') }}<template v-if="summary"> · {{ summary }}</template>
      </span>
      <button
        type="button"
        ref="reopen"
        data-testid="sent-back-open"
        class="cursor-pointer font-medium text-accent underline underline-offset-2"
        @click="open = true"
      >
        {{ t('applicant.apply.sentBack.viewMessage') }}
      </button>
    </div>

    <ConfirmModal
      :visible="open"
      action="sendBack"
      test-id="sent-back-modal"
      :title="t('applicant.apply.sentBack.title')"
      :description="note ?? ''"
      :cancel-label="t('applicant.apply.sentBack.close')"
      :confirm-label="first?.kind === 'terms' ? t('applicant.apply.sentBack.toTerms') : t('applicant.apply.sentBack.toDocument')"
      :disabled="!first"
      @cancel="close"
      @confirm="goToFirst"
    >
      <ul v-if="items?.length" data-testid="sent-back-items" class="mb-6 flex flex-col gap-2">
        <li
          v-for="(item, index) in items"
          :key="item.kind === 'terms' ? 'terms' : (item.evidenceId ?? index)"
          class="flex items-center gap-3 rounded-control border border-line px-3 py-2 text-body"
        >
          <span
            aria-hidden="true"
            class="grid size-5.5 shrink-0 place-items-center rounded-full bg-status-review-soft text-label font-bold text-status-review"
          >{{ index + 1 }}</span>
          {{ itemLabel(item) }}
        </li>
      </ul>
    </ConfirmModal>
  </div>
</template>
