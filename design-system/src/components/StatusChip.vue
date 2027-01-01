<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import type { OnboardingStatus } from '../data'
import { toneFor, type StatusTone } from '../lib/requestQueue'

type ChipStatus = OnboardingStatus | 'Active' | 'Archived' | 'Suspended' | 'Terminated' | 'Invited' | 'Expired' | 'Revoked' | 'Inactive' | 'NoAccess'

/**
 * The one status chip for the canonical statuses (DESIGN-FEEDBACK #2).
 * Metrics match the design's request-row chips exactly — mono 10px, 3px/9px
 * padding, pill radius, no added letter-spacing (the COMP-234 probe's 0.12em
 * tracked wider than the design).
 */
/**
 * `size` (2026-08-31 admin-portal drop): the Request-details header needs a
 * visually heavier chip (34px height, 11px, 0.06em tracking, 20px radius)
 * than the list-row chip this component started as. Defaults to the
 * original list-sized rendering, so every existing call site — including
 * every row in RequestsListView — is unchanged.
 */
const props = withDefaults(
  defineProps<{ status?: ChipStatus; tone?: StatusTone; label?: string; size?: 'default' | 'large' }>(),
  { size: 'default' },
)

const { t } = useI18n()

/** This chip's own tone-to-class map — requestQueue.ts owns the tone, not the class. */
const TONE_CLASSES: Record<StatusTone, string> = {
  neutral: 'bg-surface-muted text-ink-secondary',
  active: 'bg-accent-soft text-accent',
  warning: 'bg-status-review-soft text-status-review',
  info: 'bg-status-sentback-soft text-status-sentback',
  positive: 'bg-status-approved-soft text-status-approved',
  danger: 'bg-status-rejected-soft text-status-rejected',
}

/**
 * Terminated is a closed record, grey like the other closed statuses.
 * Active/Archived/Suspended are presentation-only (the System has archived / suspended flags, no state), so they aren't
 * in STATUS_META. Invited/Inactive are a user account's states: invited waits on the user, inactive cannot sign in.
 * Expired/Revoked are an invitation's, in the tones the request page gives them. NoAccess is a person on a
 * terminated participant: its own accounts are deleted, a shared account only loses this participant.
 */
const toneOf = (status: ChipStatus): StatusTone => {
  if (status === 'Active') return 'positive'
  if (status === 'Archived' || status === 'Inactive' || status === 'Revoked' || status === 'Terminated' || status === 'NoAccess') return 'neutral'
  if (status === 'Suspended' || status === 'Expired') return 'warning'
  if (status === 'Invited') return 'info'
  return toneFor(status)
}

/**
 * Cancelled and Archived share the neutral tone everywhere else, but the chip gives each its own grey (Statuses & Tabs
 * proposal), so the two closed statuses tell apart in a list.
 */
const STATUS_CLASSES: Partial<Record<ChipStatus, string>> = {
  Cancelled: 'bg-status-cancelled-soft text-status-cancelled',
  Archived: 'bg-status-archived-soft text-status-archived',
}

const colorClasses = computed(() =>
  props.status
    ? STATUS_CLASSES[props.status] ?? TONE_CLASSES[toneOf(props.status)]
    : TONE_CLASSES[props.tone ?? 'neutral'],
)
</script>

<template>
  <span
    class="inline-flex items-center rounded-pill font-mono font-medium uppercase"
    :class="[
      colorClasses,
      size === 'large' ? 'h-[34px] px-[14px] text-[11px] tracking-[0.06em]' : 'px-2.25 py-0.75 text-mono-chip',
    ]"
    >{{ label ?? (status ? t(`status.${status}`) : '') }}</span
  >
</template>
