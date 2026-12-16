<script setup lang="ts">
import LucideIcon, { type LucideIconName } from '@/components/icons/LucideIcon.vue'
import type { SystemKpi } from '@/lib/systemFilters'

/**
 * A kind of system's mark: its icon, then the slot's words.
 *
 * @apiNote The systems list's quick-filter card, the Type cell and the association tag wear the same mark, so a card
 * shows what its rows look like.
 */
const props = defineProps<{
  mark: SystemKpi
  /**
   * Narrow, only the icon shows and screen readers still read the words; the caller adds the hover tip.
   *
   * @implNote Narrow means the systems list's `@container/list` is below `--container-system-list`.
   */
  collapsible?: boolean
}>()

/** Lucide icons: log in (acts for one participant), a grid (general), a house (the association). */
const ICON: Record<SystemKpi, LucideIconName> = {
  client: 'log-in',
  general: 'layout-grid',
  association: 'house',
}
</script>

<template>
  <span class="inline-flex min-w-0 items-baseline gap-1.5">
    <LucideIcon :name="ICON[props.mark]" class="translate-y-0.5" />
    <span class="truncate" :class="props.collapsible ? '@max-system-list/list:sr-only' : ''"><slot /></span>
  </span>
</template>
