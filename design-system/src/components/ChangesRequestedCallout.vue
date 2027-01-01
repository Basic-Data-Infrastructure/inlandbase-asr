<script setup lang="ts">
import { useI18n } from 'vue-i18n'

import AdminMessage from '@/components/AdminMessage.vue'
import type { RejectedItem, RejectedItemStep } from '@/lib/rejectedItems'

/**
 * What the register administrator wrote when they sent the request back, on the request's status page: the
 * reviewer's `lastDecisionNote`, in the blue message box every message from the administrator has.
 *
 * Under the note it lists the rejected items the applicant can fix (`items`);
 * each line asks its host to open the step where the fix happens. With no items
 * the list is not rendered at all.
 */
defineProps<{ note?: string | null; sentAt?: string | null; items?: readonly RejectedItem[] }>()

const emit = defineEmits<{ 'open-step': [step: RejectedItemStep] }>()

const { t } = useI18n()

function itemLabel(item: RejectedItem): string {
  if (item.kind === 'terms') return t('applicant.requestDetails.rejectedItems.terms')
  return t('applicant.requestDetails.rejectedItems.document', {
    name: item.label ?? t('applicant.apply.verification.document.unnamed'),
  })
}
</script>

<template>
  <AdminMessage
    data-testid="changes-requested-callout"
    message-testid="changes-requested-note"
    :message="note"
    :sent-at="sentAt"
  >
    <ul v-if="items?.length" class="flex flex-col gap-1">
      <li v-for="(item, index) in items" :key="item.kind === 'terms' ? 'terms' : (item.evidenceId ?? index)">
        <button
          type="button"
          data-testid="rejected-item"
          class="cursor-pointer text-left font-medium text-accent underline underline-offset-2"
          @click="emit('open-step', item.step)"
        >
          {{ itemLabel(item) }}
        </button>
      </li>
    </ul>
  </AdminMessage>
</template>
