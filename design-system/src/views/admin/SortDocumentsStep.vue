<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import ReviewProgressCard from '@/components/ReviewProgressCard.vue'

/**
 * Step 0 of the review, before Organisation: every document gets a kind. The kind decides which step a document counts
 * as evidence for, so steps 1 to 3 stay locked until every document has one, then open by themselves.
 * Tagging itself happens in the Documents panel; this step shows how far it is and leads there.
 */
const props = defineProps<{
  total: number
  untagged: number
}>()

const emit = defineEmits<{ showUntagged: [] }>()

const { t } = useI18n()

const tagged = computed(() => props.total - props.untagged)
</script>

<template>
  <ReviewProgressCard
    testid="review-step-0"
    mark="0"
    :title="t('details.review.sortStep.title')"
    :done="tagged"
    :total="total"
    :count="t('details.review.sortStep.progress', { tagged, total })"
    :lead="t('details.review.sortStep.lead')"
  >
    <template v-if="untagged > 0">
      <span
        data-testid="review-step-0-untagged"
        class="inline-flex h-6 items-center rounded-pill border border-dashed border-status-rejected/60 bg-white px-2 text-hint font-semibold text-status-rejected"
        >{{ t('details.review.sortStep.untagged', untagged) }}</span
      >
      <button
        type="button"
        data-testid="review-step-0-show"
        class="cursor-pointer text-note font-medium text-accent hover:underline"
        @click="emit('showUntagged')"
      >
        {{ t('details.review.sortStep.showInPanel') }} <span aria-hidden="true">→</span>
      </button>
    </template>
  </ReviewProgressCard>
</template>
