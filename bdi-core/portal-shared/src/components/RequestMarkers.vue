<script setup lang="ts">
import { computed, useId } from 'vue'
import { useI18n } from 'vue-i18n'

import HoverTip from './HoverTip.vue'
import LucideIcon from './icons/LucideIcon.vue'
import ToneMark from './ToneMark.vue'
import type { ReviewTone } from '../lib/reviewTone'
import { DEFAULT_OVERDUE_THRESHOLD_DAYS } from '../lib/overdueThreshold'

/**
 * Zero-or-more small tinted marker icons that accompany the status pill
 * without replacing it: after the organisation name in the admin queue,
 * and beside the chip in the request detail header. It is the one component
 * every marker lands in, so a new marker (Flagged reason, Newly added)
 * coexists with Overdue by construction rather than by each caller wiring
 * its own icon.
 */
const props = defineProps<{
  /** DELTA-2026086 §3: GUI-computed, live-request-only, clears on next activity. */
  overdue: boolean
  /**
   * The backend-owned Overdue threshold in days (COMP-580), for the tooltip
   * text only — the marker's own eligibility is already decided by `overdue`.
   * Defaults to the backend's own default so a caller mid-fetch still renders
   * a sane tooltip rather than "over undefined days".
   */
  overdueThresholdDays?: number
  /** DELTA-2026086 §3: persisted by an admin (COMP-413); undefined/blank renders nothing. */
  flaggedReason?: string | null
  /** COMP-526: GUI-computed, `isNew` from requestMarkers.ts; nothing persisted, clears on any activity. */
  isNew?: boolean
  /** The New marker's tooltip where "new" means something else than on a request, e.g. a newly admitted participant. */
  newTooltip?: string
  /** A participant with no connected system yet: a grey mark with the nav's Systems icon. */
  noSystem?: boolean
  /** A user's open password reset: an amber mark with Lucide's key. */
  resetPending?: boolean
  /**
   * A deactivated user: a grey mark with Lucide's user-x, and this text (when and why) as its tooltip and its name to a
   * screen reader. Blank renders nothing.
   */
  deactivated?: string | null
  /** An expired invitation's date, as tooltip text and accessible name. */
  expiredInvitation?: string | null
  /** How many more participants a user belongs to: a grey mark with the number, "+1". 0 or less shows nothing. */
  moreParticipants?: number
  /** Who the others are, with their roles: the more-participants mark's tooltip and its name to a screen reader. */
  moreParticipantsLabel?: string
  /** Only the pictures, for where the marker's name is written next to it: no focus, no tooltip. */
  decorative?: boolean
  /**
   * What the review itself flagged on this request (an entered address that differs from the register's), each as
   * the sentence its row shows on hover. One marker for all of them, apart from an administrator's own flag.
   */
  systemFlags?: readonly string[]
  /**
   * A review status as a mark only (the status pill's round mark, without its word): the word is its tooltip and its
   * name to a screen reader. For a document's status at the end of its row.
   */
  tone?: { tone: ReviewTone; label: string } | null
  /** An expired document: a white mark with Lucide's calendar-x, and this text as its tooltip and accessible name. */
  expired?: string | null
  /** A participant's planned termination: an amber mark with Lucide's calendar-x, and this text as its tooltip and accessible name. */
  terminationPlanned?: string | null
  /** A participant's final termination: a grey mark with Lucide's calendar-x, and this text (its date) as its tooltip and accessible name. */
  terminatedOn?: string | null
  /** The height of a tag or status chip, for marks that sit in a row of chips (a document's kind tag). */
  chip?: boolean
}>()

const { t } = useI18n()

/** Every marker's tooltip: above its marker and opening to the right, shown on hover and on keyboard focus. */
const TOOLTIP_CLASS =
  'pointer-events-none absolute bottom-full left-0 mb-1.5 hidden whitespace-nowrap rounded-icon bg-ink px-2 py-1 text-hint font-medium text-white group-hover/marker:block group-focus-visible/marker:block'

const overdueDays = computed(() => props.overdueThresholdDays ?? DEFAULT_OVERDUE_THRESHOLD_DAYS)

/**
 * Each marker is named by its aria-label and described by its rendered tooltip. There is no `title` as well: that would
 * show a second, native tooltip on hover and have the text announced twice.
 */
/** A mark's circle: list size, or a chip's height where it sits next to tags. */
const dot = computed(() => (props.chip ? 'h-7 w-7' : 'h-5.25 w-5.25'))

const tipId = { overdue: useId(), new: useId(), flagged: useId(), noSystem: useId(), resetPending: useId() }
</script>

<template>
  <span class="inline-flex items-center gap-1">
    <span
      v-if="overdue"
      data-testid="marker-overdue"
      :tabindex="decorative ? undefined : 0"
      :aria-hidden="decorative || undefined"
      :aria-describedby="decorative ? undefined : tipId.overdue"
      class="group/tip relative inline-flex h-5.25 w-5.25 items-center justify-center rounded-full bg-marker-overdue-soft text-marker-overdue focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      :aria-label="t('markers.overdue')"
    >
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v6" stroke-linecap="round" />
        <circle cx="12" cy="16.5" r="1.5" fill="currentColor" stroke="none" />
      </svg>
      <!-- Rendered, not a native title: it also shows on keyboard focus. -->
      <HoverTip
        data-testid="marker-overdue-tooltip"
        :id="tipId.overdue"
        v-if="!decorative"
        role="tooltip"
      >{{ t('markers.overdueTooltip', { days: overdueDays }, overdueDays) }}</HoverTip
      >
    </span>
    <span
      v-if="isNew"
      data-testid="marker-new"
      :tabindex="decorative ? undefined : 0"
      :aria-hidden="decorative || undefined"
      :aria-describedby="decorative ? undefined : tipId.new"
      class="group/tip relative inline-flex h-5.25 w-5.25 items-center justify-center rounded-full bg-marker-new-soft text-marker-new focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      :aria-label="t('markers.new')"
    >
      <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true">
        <path d="M12 2l2.6 6.9L22 11l-7.4 2.1L12 20l-2.6-6.9L2 11l7.4-2.1z" />
      </svg>
      <HoverTip
        v-if="!decorative"
        data-testid="marker-new-tooltip"
        :id="tipId.new"
        role="tooltip"
      >{{ newTooltip ?? t('markers.newTooltip') }}</HoverTip
      >
    </span>
    <span
      v-if="flaggedReason"
      data-testid="marker-flagged"
      :tabindex="decorative ? undefined : 0"
      :aria-hidden="decorative || undefined"
      :aria-describedby="decorative ? undefined : tipId.flagged"
      class="group/tip relative inline-flex h-5.25 w-5.25 items-center justify-center rounded-full bg-marker-flagged-soft text-marker-flagged focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      :aria-label="t('markers.flagged')"
    >
      <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true">
        <path d="M5 3v18h2v-7h11l-3-4 3-4H7V3H5z" />
      </svg>
      <HoverTip
        data-testid="marker-flagged-tooltip"
        :id="tipId.flagged"
        v-if="!decorative"
        role="tooltip"
      >{{ t('markers.flaggedTooltip', { reason: flaggedReason }) }}</HoverTip
      >
    </span>
    <span
      v-if="noSystem"
      data-testid="marker-no-system"
      :tabindex="decorative ? undefined : 0"
      :aria-hidden="decorative || undefined"
      :aria-describedby="decorative ? undefined : tipId.noSystem"
      class="group/tip relative inline-flex h-5.25 w-5.25 items-center justify-center rounded-full bg-surface-muted text-ink-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      :aria-label="t('markers.noSystem')"
    >
      <LucideIcon name="monitor" :size="10" />
      <HoverTip
        v-if="!decorative"
        data-testid="marker-no-system-tooltip"
        :id="tipId.noSystem"
        role="tooltip"
      >{{ t('markers.noSystemTooltip') }}</HoverTip
      >
    </span>
    <span
      v-if="resetPending"
      data-testid="marker-reset-pending"
      :tabindex="decorative ? undefined : 0"
      :aria-hidden="decorative || undefined"
      :aria-describedby="decorative ? undefined : tipId.resetPending"
      class="group/tip relative inline-flex h-5.25 w-5.25 items-center justify-center rounded-full bg-status-review-soft text-status-review focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      :aria-label="t('markers.resetPending')"
    >
      <LucideIcon name="key" :size="10" />
      <HoverTip
        v-if="!decorative"
        data-testid="marker-reset-pending-tooltip"
        :id="tipId.resetPending"
        role="tooltip"
      >{{ t('markers.resetPendingTooltip') }}</HoverTip
      >
    </span>
    <span
      v-if="deactivated || expiredInvitation"
      :data-testid="deactivated ? 'marker-deactivated' : 'marker-expired-invitation'"
      :tabindex="decorative ? undefined : 0"
      :aria-hidden="decorative || undefined"
      :aria-label="decorative ? undefined : (deactivated || expiredInvitation || undefined)"
      :class="deactivated ? 'bg-surface-muted text-ink-secondary' : 'bg-marker-overdue-soft text-marker-overdue'"
      class="group/tip relative inline-flex h-5.25 w-5.25 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
    >
      <LucideIcon :name="deactivated ? 'user-x' : 'clock'" :size="10" />
      <!-- The label already says it to a screen reader; the tooltip is for the eye. -->
      <HoverTip
        v-if="!decorative"
        :data-testid="deactivated ? 'marker-deactivated-tooltip' : 'marker-expired-invitation-tooltip'"
        aria-hidden="true"
      >{{ deactivated || expiredInvitation }}</HoverTip>
    </span>
    <span
      v-if="(moreParticipants ?? 0) > 0"
      data-testid="marker-more-participants"
      :tabindex="decorative ? undefined : 0"
      :aria-hidden="decorative || undefined"
      :aria-label="decorative ? undefined : moreParticipantsLabel"
      class="group/tip relative inline-flex h-5.25 min-w-5.25 items-center justify-center rounded-full bg-surface-muted px-1.75 text-ink-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
    >
      <span class="font-mono text-mono-chip font-medium">+{{ moreParticipants }}</span>
      <!-- The label already says it to a screen reader; the tooltip is for the eye. -->
      <HoverTip v-if="!decorative && moreParticipantsLabel" data-testid="marker-more-participants-tooltip" aria-hidden="true">{{
        moreParticipantsLabel
      }}</HoverTip>
    </span>
    <span
      v-if="tone"
      data-testid="marker-tone"
      :data-tone="tone.tone"
      :tabindex="decorative ? undefined : 0"
      :aria-hidden="decorative || undefined"
      :aria-label="decorative ? undefined : tone.label"
      class="group/tip relative inline-flex shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
    >
      <ToneMark :tone="tone.tone" :size="chip ? 'chip' : 'sm'" />
      <!-- The label already says it to a screen reader; the tooltip is for the eye. -->
      <HoverTip v-if="!decorative" data-testid="marker-tone-tooltip" aria-hidden="true">{{ tone.label }}</HoverTip>
    </span>
    <span
      v-for="mark in [
        { key: 'document-expired', text: expired, icon: 'calendar-x' as const, tint: 'border border-line bg-white text-ink-secondary' },
        { key: 'termination-planned', text: terminationPlanned, icon: 'calendar-x' as const, tint: 'bg-status-review-soft text-status-review' },
        { key: 'terminated-on', text: terminatedOn, icon: 'calendar-x' as const, tint: 'bg-surface-muted text-ink-secondary' },
      ].filter((candidate) => candidate.text)"
      :key="mark.key"
      :data-testid="`marker-${mark.key}`"
      :tabindex="decorative ? undefined : 0"
      :aria-hidden="decorative || undefined"
      :aria-label="decorative ? undefined : (mark.text ?? undefined)"
      :class="[dot, mark.tint]"
      class="group/tip relative inline-flex shrink-0 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
    >
      <LucideIcon :name="mark.icon" :size="chip ? 14 : 10" />
      <!-- The label already says it to a screen reader; the tooltip is for the eye. -->
      <HoverTip
        v-if="!decorative"
        :data-testid="`marker-${mark.key}-tooltip`"
       
        aria-hidden="true"
      >{{ mark.text }}</HoverTip>
    </span>
    <span
      v-if="systemFlags?.length"
      data-testid="marker-system-flag"
      tabindex="0"
      class="group/marker relative inline-flex h-5.25 w-5.25 items-center justify-center rounded-full bg-status-review-soft text-status-review focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      :aria-label="systemFlags.join(' ')"
    >
      <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true">
        <path d="M5 21V4h9l.4 2H20v10h-7l-.4-2H7v7z" />
      </svg>
      <span data-testid="marker-system-flag-tooltip" role="tooltip" :class="TOOLTIP_CLASS">{{
        systemFlags.join(' ')
      }}</span>
    </span>
  </span>
</template>
