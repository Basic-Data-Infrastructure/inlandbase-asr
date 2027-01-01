<script setup lang="ts">
import { useI18n } from 'vue-i18n'

import ToneMark from './ToneMark.vue'
import { toneLabelKey, type ReviewTone } from '../lib/reviewTone'

/**
 * A review status as a small pill: its round mark and its word, tinted by the tone. Under a document's name and in a
 * source card's head (eHerkenning), saying where that one thing stands. The word is the tone's own unless a label is
 * given.
 */
const props = defineProps<{ tone: ReviewTone; label?: string }>()

const { t } = useI18n()

const FILL: Partial<Record<ReviewTone, string>> = {
  good: 'bg-status-approved-soft text-status-approved',
  rejected: 'bg-status-rejected-soft text-status-rejected',
  toReview: 'bg-status-review-soft text-status-review',
  waiting: 'bg-status-review-soft text-status-review',
}
</script>

<template>
  <span
    class="inline-flex items-center gap-1 rounded-pill py-0.5 pr-2.5 pl-1 text-hint font-semibold"
    :class="FILL[props.tone] ?? 'bg-canvas text-ink-secondary'"
  >
    <ToneMark :tone="props.tone" size="sm" />
    {{ props.label ?? t(toneLabelKey(props.tone)) }}
  </span>
</template>
