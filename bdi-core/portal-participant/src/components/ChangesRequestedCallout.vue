<script setup lang="ts">
import { useI18n } from 'vue-i18n'

import type { RejectedItem, RejectedItemStep } from '@/lib/rejectedItems'

/**
 * The amber "Note from the register administrator" callout shown while a
 * request is SentBack: the reviewer's `lastDecisionNote`, in place. Both the
 * application-status page and every step of the wizard render it. It is
 * deliberately amber (the status-review tone), NOT the admin queue's muted grey
 * "sentback", so the member reads it as an action they must take rather than a
 * neutral status.
 *
 * Under the note it lists the rejected items the applicant can fix (`items`);
 * each line asks its host to open the step where the fix happens. With no items
 * the list is not rendered at all.
 */
defineProps<{ note?: string | null; items?: readonly RejectedItem[] }>()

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
  <div
    data-testid="changes-requested-callout"
    class="rounded-card border border-status-review/40 bg-status-review-soft px-5 py-4"
  >
    <p class="flex items-center gap-2 text-[14px] font-semibold text-status-review">
      <span aria-hidden="true">⚑</span>
      {{ t('applicant.requestDetails.feedback.title') }}
    </p>
    <p v-if="note" data-testid="changes-requested-note" class="mt-2 text-[13.5px] leading-relaxed text-ink">
      {{ note }}
    </p>
    <ul v-if="items?.length" class="mt-3 flex flex-col gap-1 text-[13.5px]">
      <li v-for="(item, index) in items" :key="item.kind === 'terms' ? 'terms' : (item.evidenceId ?? index)">
        <button
          type="button"
          data-testid="rejected-item"
          class="text-left font-medium text-accent underline underline-offset-2"
          @click="emit('open-step', item.step)"
        >
          {{ itemLabel(item) }}
        </button>
      </li>
    </ul>
  </div>
</template>
