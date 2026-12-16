<script setup lang="ts">
import type { ReviewTone } from '../lib/reviewTone'

/**
 * The round status mark in front of a check or a document: drawn icons rather than text glyphs, so a waiting "…" or
 * a "?" sits in the middle of its circle like the tick and the cross do. Decorative: the status word is always
 * given next to it, visibly or for screen readers.
 */
/** `chip`: a tag's height, for a mark standing on its own at the end of a row of chips and buttons. */
withDefaults(defineProps<{ tone: ReviewTone; size?: 'sm' | 'md' | 'chip' }>(), { size: 'md' })

const FILL: Record<ReviewTone, string> = {
  good: 'bg-status-approved-soft text-status-approved',
  toReview: 'bg-status-review-soft text-status-review',
  waiting: 'bg-status-review-soft text-status-review',
  locked: 'bg-line-soft text-ink-muted',
  rejected: 'bg-status-rejected-soft text-status-rejected',
}

const PATH: Record<ReviewTone, string> = {
  good: 'M20 6 9 17l-5-5',
  rejected: 'M18 6 6 18M6 6l12 12',
  // Lucide's circle-help without its circle (the mark's own disc is the circle), its paths unchanged; the dot is drawn
  // as a filled circle below, since a zero-length stroke renders unevenly at this size.
  toReview: 'M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3',
  // A clock: its face and its hands, so it reads as waiting rather than as a stray tick.
  waiting: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 7.5V12l3 2',
  locked: 'M6 12h12',
}
</script>

<template>
  <span
    class="flex shrink-0 items-center justify-center rounded-full"
    :class="[FILL[tone], size === 'sm' ? 'h-4 w-4' : size === 'chip' ? 'h-7 w-7' : 'h-6 w-6']"
    aria-hidden="true"
  >
    <svg
      :class="size === 'sm' ? 'h-2.5 w-2.5' : size === 'chip' ? 'h-4 w-4' : 'h-3.5 w-3.5'"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="3"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <path :d="PATH[tone]" />
      <circle v-if="tone === 'toReview'" cx="12" cy="17.5" r="1.6" fill="currentColor" stroke="none" />
    </svg>
  </span>
</template>
