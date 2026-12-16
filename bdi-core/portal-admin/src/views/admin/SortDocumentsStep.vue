<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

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
const done = computed(() => props.untagged === 0)
const share = computed(() => (props.total === 0 ? 100 : Math.round((tagged.value / props.total) * 100)))
</script>

<template>
  <article
    data-testid="review-step-0"
    :data-tone="done ? 'good' : 'toReview'"
    class="overflow-hidden rounded-card border bg-canvas"
    :class="done ? 'border-transparent pb-2' : 'border-accent pb-5'"
  >
    <header class="flex items-center gap-3 px-5 pt-5 pb-3">
      <span
        class="mt-px flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 text-note font-bold"
        :class="done ? 'border-status-approved bg-status-approved text-white' : 'border-accent text-accent'"
        aria-hidden="true"
        >{{ done ? '✓' : '0' }}</span
      >
      <h3 class="min-w-0 flex-1 text-body-lg font-bold text-ink">{{ t('details.review.sortStep.title') }}</h3>
      <span
        data-testid="review-step-0-status"
        class="shrink-0 rounded-pill border border-current px-2.5 py-0.5 text-hint font-semibold whitespace-nowrap"
        :class="done ? 'text-status-approved' : 'text-status-review'"
        >{{ t('details.review.sortStep.progress', { tagged, total }) }}</span
      >
    </header>

    <div v-if="!done" class="flex flex-col gap-3 px-5 pl-15">
      <p class="text-label text-ink-secondary">{{ t('details.review.sortStep.lead') }}</p>
      <div
        class="h-1.5 overflow-hidden rounded-pill bg-line-soft"
        role="progressbar"
        :aria-valuenow="tagged"
        aria-valuemin="0"
        :aria-valuemax="total"
        :aria-label="t('details.review.sortStep.progress', { tagged, total })"
      >
        <div class="h-full rounded-pill bg-status-approved transition-[width]" :style="{ width: `${share}%` }" />
      </div>
      <div v-if="untagged > 0" class="flex flex-wrap items-center gap-3">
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
      </div>
    </div>
  </article>
</template>
