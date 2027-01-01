<script lang="ts">
/** What the card's mark shows: a tick, a warning or a cross; still empty while something runs, with the spinner at the right, halfway down the card. */
export type ReviewNoticeTone = 'good' | 'toReview' | 'rejected' | 'busy'
</script>

<script setup lang="ts">
import BusySpinner from '@/components/BusySpinner.vue'
import ControlIcon from '@/components/ControlIcon.vue'

/**
 * A card above the review's steps that tells the administrator something and asks nothing: the participant check of a
 * request, and where a reassessment stands. Marked with a sign rather than a number, so the steps keep theirs.
 */
defineProps<{
  tone: ReviewNoticeTone
  title: string
  /** The status label at the end of the head, when the title does not say the status itself. */
  pill?: string
  pillTestid?: string
}>()

const MARK: Record<Exclude<ReviewNoticeTone, 'toReview'>, string> = {
  good: 'border-status-approved bg-status-approved text-white',
  rejected: 'border-status-rejected bg-status-rejected text-white',
  busy: 'border-line-strong',
}
/** The whole card takes the colour, with the portals' callout border, when the admin has something to look at. */
const CARD: Record<ReviewNoticeTone, string> = {
  good: 'border-transparent bg-canvas',
  toReview: 'border-status-review/40 bg-status-review-soft',
  rejected: 'border-status-rejected/30 bg-status-rejected-soft',
  busy: 'border-transparent bg-canvas',
}
const PILL: Record<ReviewNoticeTone, string> = {
  good: 'text-status-approved',
  toReview: 'text-status-review',
  rejected: 'text-status-rejected',
  busy: 'text-accent',
}
const SIGN: Record<Exclude<ReviewNoticeTone, 'toReview'>, string> = { good: '✓', rejected: '✕', busy: '' }
/** The title takes the card's colour, so a coloured card reads as one message. */
const TITLE: Record<ReviewNoticeTone, string> = {
  good: 'text-ink',
  toReview: 'text-status-review',
  rejected: 'text-status-rejected',
  busy: 'text-ink',
}
</script>

<template>
  <article :data-tone="tone" class="flex items-center gap-5 overflow-hidden rounded-card border p-5" :class="CARD[tone]">
    <div class="min-w-0 flex-1">
      <header class="flex items-center gap-3" :class="{ 'pb-1': $slots.default }">
        <ControlIcon v-if="tone === 'toReview'" name="alert" size="lg" class="text-status-review" />
        <span
          v-else
          class="mt-px flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 text-note font-bold"
          :class="MARK[tone]"
          aria-hidden="true"
          >{{ SIGN[tone] }}</span
        >
        <h3 class="min-w-0 flex-1 text-body-lg font-bold" :class="TITLE[tone]">{{ title }}</h3>
        <span
          v-if="pill"
          :data-testid="pillTestid"
          class="shrink-0 rounded-pill border border-current px-2.5 py-0.5 text-hint font-semibold whitespace-nowrap"
          :class="PILL[tone]"
          >{{ pill }}</span
        >
      </header>
      <div v-if="$slots.default" class="flex flex-col gap-1 pl-10 text-label" :class="tone === 'toReview' || tone === 'rejected' ? 'text-ink-secondary' : 'text-ink-muted'"><slot /></div>
    </div>
    <!-- At the right, in the middle of the card's height, not of its title. -->
    <div v-if="tone === 'busy' || $slots.action" class="flex shrink-0 items-center">
      <BusySpinner v-if="tone === 'busy'" class="size-6 text-accent" />
      <slot name="action" />
    </div>
  </article>
</template>
