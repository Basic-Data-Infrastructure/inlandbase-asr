<script setup lang="ts">
import { computed } from 'vue'
import { I18nT, useI18n } from 'vue-i18n'

import type { EarlierTermination } from '@/data'
import { formatDate } from '@/lib/format'

/**
 * The card above the review's steps: is the applicant already a participant? The register answers it; the card never
 * blocks. A taken number only warns, in orange, because a request may still go ahead, say when the old registration is
 * wrong. A number an admin-terminated participant held before warns the same way, and names and links that
 * participant. The administrator answers nothing here. Marked with a sign rather than a number, so the steps keep theirs.
 */
const props = defineProps<{
  /** The number already belongs to an active participant. */
  taken: boolean
  /** An earlier participant with this number that an admin terminated. */
  earlierTermination?: EarlierTermination | null
}>()

const { t, locale } = useI18n()

const earlier = computed(() => (props.taken ? null : (props.earlierTermination ?? null)))
const warns = computed(() => props.taken || !!earlier.value)
const pill = computed(() =>
  t(
    props.taken
      ? 'details.review.participantStep.taken'
      : earlier.value
        ? 'details.review.participantStep.terminatedBefore'
        : 'details.review.participantStep.free',
  ),
)
</script>

<template>
  <article
    data-testid="review-participant-check"
    :data-tone="warns ? 'toReview' : 'good'"
    class="overflow-hidden rounded-card bg-canvas pb-5"
  >
    <header class="flex items-center gap-3 px-5 pt-5 pb-1">
      <span
        class="mt-px flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 text-note font-bold"
        :class="warns ? 'border-status-review text-status-review' : 'border-status-approved bg-status-approved text-white'"
        aria-hidden="true"
        >{{ warns ? '!' : '✓' }}</span
      >
      <h3 class="min-w-0 flex-1 text-body-lg font-bold text-ink">{{ t('details.review.participantStep.title') }}</h3>
      <span
        data-testid="review-participant-check-status"
        class="shrink-0 rounded-pill border border-current px-2.5 py-0.5 text-hint font-semibold whitespace-nowrap"
        :class="warns ? 'text-status-review' : 'text-status-approved'"
        >{{ pill }}</span
      >
    </header>
    <p v-if="earlier" data-testid="review-participant-check-earlier" class="pr-5 pl-15 text-label text-ink-muted">
      <I18nT keypath="details.review.participantStep.terminatedBeforeDesc" scope="global">
        <template #name>
          <RouterLink
            :to="{ name: 'admin-participant-detail', params: { participantId: earlier.participantId } }"
            data-testid="review-participant-check-earlier-link"
            class="font-medium text-accent hover:underline"
            >{{ earlier.legalName }}</RouterLink
          >
        </template>
        <template #date>{{ formatDate(earlier.terminatedAt, locale) }}</template>
      </I18nT>
    </p>
    <p v-else class="pr-5 pl-15 text-label text-ink-muted">
      {{ t(taken ? 'details.review.check.notYetParticipant.failedDesc' : 'details.review.check.notYetParticipant.desc') }}
    </p>
  </article>
</template>
