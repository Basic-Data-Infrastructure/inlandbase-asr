<script setup lang="ts">
import { useI18n } from 'vue-i18n'

import type { ParticipantStatus } from '../data'
import { PARTICIPANT_STATUS_TONE } from '../lib/participantStatusTone'

/**
 * The `Participant.Status` chip (Active/Suspended) — the profile's summary
 * strip and the selector's rows both need it, and the participant space's
 * palette is an invented placeholder that COMP-128 (Shanell, UX) will repaint.
 * One component means that repaint is one file, which is exactly the
 * "cheap to restyle, not a rebuild" the ticket asks the visual layer to stay.
 *
 * Deliberately NOT StatusChip: that component is typed to `OnboardingStatus`,
 * the onboarding-REQUEST lifecycle (Draft/Submitted/UnderReview/…), which
 * would be a lie about an already-admitted participant. Colour agreement with
 * it comes from the shared status-* theme tokens instead.
 */
/**
 * `testId` is per call site, not baked in: the selector renders one chip PER
 * ROW, so a shared test id would resolve to many elements and turn any
 * `innerText()` in the Playwright e2e into a strict-mode violation.
 *
 * `size` (2026-08-31 admin-portal drop): the participant-detail header needs
 * a visually heavier chip (34px/11px/0 14px padding) than the list row's
 * compact one. Defaults to the original list-sized rendering, so every
 * existing call site is unchanged.
 */
const props = withDefaults(defineProps<{ status: ParticipantStatus; testId?: string; size?: 'default' | 'large' }>(), {
  size: 'default',
})

const { t } = useI18n()
</script>

<template>
  <span
    :data-testid="props.testId"
    class="inline-flex items-center rounded-pill font-mono font-medium uppercase"
    :class="[
      PARTICIPANT_STATUS_TONE[props.status].chip,
      props.size === 'large' ? 'h-[34px] px-[14px] text-[11px]' : 'px-[9px] py-[3px] text-[10px]',
    ]"
    >{{ t(`participant.profile.status.${props.status}.label`) }}</span
  >
</template>
