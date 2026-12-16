<script setup lang="ts">
import LucideIcon, { type LucideIconName } from '@/components/icons/LucideIcon.vue'
import type { UserKpi } from '@/lib/userFilters'

/**
 * An access problem's mark: its icon and colour, then the slot's words.
 *
 * @apiNote The users page's quick-filter card and the rows it filters wear the same mark, as the request list's cards
 * and rows share WaitingOnLabel.
 */
const props = defineProps<{
  mark: UserKpi
  /** `label` in a KPI card, `note` in a row. */
  size?: 'label' | 'note'
}>()

/** Lucide icons: an envelope, a key, a crossed-out shield. */
const ICON: Record<UserKpi, LucideIconName> = {
  invited: 'mail',
  resetPending: 'key',
  noMfa: 'shield-off',
}

/** Only an unfinished password reset is amber, the review status's colour; invited takes the Invited chip's grey. */
const TONE: Record<UserKpi, string> = {
  invited: 'text-status-sentback',
  resetPending: 'text-status-review',
  noMfa: 'text-ink-secondary',
}
</script>

<template>
  <span
    class="inline-flex items-baseline"
    :class="[TONE[props.mark], props.size === 'note' ? 'gap-1 whitespace-nowrap text-note font-medium' : 'gap-1.5 text-label']"
  >
    <LucideIcon :name="ICON[props.mark]" class="translate-y-0.5" />
    <slot />
  </span>
</template>
