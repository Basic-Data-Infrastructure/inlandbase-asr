<script setup lang="ts">
import { computed } from 'vue'

/**
 * A card above the review's steps that counts something down before the steps can be read in full: step 0's documents
 * without a kind. Its mark, its title, the count as a pill and a progress bar;
 * once everything is done the mark turns green and the bar goes. Below the bar, what the card offers to get on (a
 * button or a link) goes in the default slot.
 */
const props = defineProps<{
  title: string
  /** How many are done, and of how many. */
  done: number
  total: number
  /** The count as the pill says it ("3 of 5"). */
  count: string
  /** The mark before the title while not done: the step's number, or a sign. */
  mark: string
  /** One line under the title while not done. */
  lead?: string
  /** Test ids: the card, and `${testid}-status` its pill. */
  testid: string
}>()

const complete = computed(() => props.done >= props.total)
const share = computed(() => (props.total === 0 ? 100 : Math.round((props.done / props.total) * 100)))
</script>

<template>
  <article
    :data-testid="testid"
    :data-tone="complete ? 'good' : 'toReview'"
    class="overflow-hidden rounded-card border bg-canvas"
    :class="complete ? 'border-transparent pb-2' : 'border-accent pb-5'"
  >
    <header class="flex items-center gap-3 px-5 pt-5 pb-3">
      <span
        class="mt-px flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 text-note font-bold"
        :class="complete ? 'border-status-approved bg-status-approved text-white' : 'border-accent text-accent'"
        aria-hidden="true"
        >{{ complete ? '✓' : mark }}</span
      >
      <h3 class="min-w-0 flex-1 text-body-lg font-bold text-ink">{{ title }}</h3>
      <span
        :data-testid="`${testid}-status`"
        class="shrink-0 rounded-pill border border-current px-2.5 py-0.5 text-hint font-semibold whitespace-nowrap"
        :class="complete ? 'text-status-approved' : 'text-status-review'"
        >{{ count }}</span
      >
    </header>

    <div v-if="!complete" class="flex flex-col gap-3 px-5 pl-15">
      <p v-if="lead" class="text-label text-ink-secondary">{{ lead }}</p>
      <div
        class="h-1.5 overflow-hidden rounded-pill bg-line-soft"
        role="progressbar"
        :aria-valuenow="done"
        aria-valuemin="0"
        :aria-valuemax="total"
        :aria-label="count"
      >
        <div class="h-full rounded-pill bg-status-approved transition-[width]" :style="{ width: `${share}%` }" />
      </div>
      <div v-if="$slots.default" class="flex flex-wrap items-center gap-3">
        <slot />
      </div>
    </div>
  </article>
</template>
