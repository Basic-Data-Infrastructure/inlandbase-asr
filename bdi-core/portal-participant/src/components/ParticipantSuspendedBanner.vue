<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import { useParticipantsStore } from '@/stores/participants'

/**
 * The amber notice every participant screen carries while its participant is
 * suspended. The screen passes the participant it is about; the suspension rule
 * itself is the participants store's, so the banner and the screen's own
 * add/edit gates can never disagree.
 */
const props = defineProps<{ participantId?: string }>()

const { t } = useI18n()
const participants = useParticipantsStore()
const suspended = computed(() => participants.isSuspended(props.participantId))
</script>

<template>
  <div
    v-if="suspended"
    data-testid="participant-suspended-banner"
    role="status"
    class="mb-5 flex items-start gap-3.5 rounded-card border border-status-review/35 bg-status-review-soft px-[18px] py-4"
  >
    <span
      data-testid="participant-suspended-banner-icon"
      class="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-icon bg-status-review/15"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        width="16"
        height="16"
        fill="none"
        stroke="currentColor"
        stroke-width="2.2"
        stroke-linecap="round"
        class="text-status-review"
      >
        <path d="M12 9v5M12 17.5v.01" />
        <path d="M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
      </svg>
    </span>
    <div class="min-w-0">
      <p data-testid="participant-suspended-banner-title" class="text-[14px] font-semibold text-status-review">
        {{ t('participant.suspendedBanner.title') }}
      </p>
      <p
        data-testid="participant-suspended-banner-body"
        class="mt-1.5 max-w-[700px] text-[13px] leading-relaxed text-ink"
      >
        {{ t('participant.suspendedBanner.body') }}
      </p>
    </div>
  </div>
</template>
