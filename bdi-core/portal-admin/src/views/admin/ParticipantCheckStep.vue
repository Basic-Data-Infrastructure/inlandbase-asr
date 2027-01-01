<script setup lang="ts">
import { computed } from 'vue'
import { I18nT, useI18n } from 'vue-i18n'

import type { EarlierTermination } from '@/data'
import { formatDate } from '@/lib/format'
import ReviewNoticeCard from './ReviewNoticeCard.vue'

/**
 * The card above the review's steps: is the applicant already a participant? The register answers it; the card never
 * blocks. A taken number only warns, in orange, because a request may still go ahead, say when the old registration is
 * wrong. A number an admin-terminated participant held before warns the same way, and names and links that
 * participant. The administrator answers nothing here.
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
  <ReviewNoticeCard
    data-testid="review-participant-check"
    :tone="warns ? 'toReview' : 'good'"
    :title="t('details.review.participantStep.title')"
    :pill="pill"
    pill-testid="review-participant-check-status"
  >
    <p v-if="earlier" data-testid="review-participant-check-earlier">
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
    <p v-else>
      {{ t(taken ? 'details.review.check.notYetParticipant.failedDesc' : 'details.review.check.notYetParticipant.desc') }}
    </p>
  </ReviewNoticeCard>
</template>
