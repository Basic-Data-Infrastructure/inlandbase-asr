<script setup lang="ts">
import { useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'

import NavEntryIcon from '@/components/NavEntryIcon.vue'
import type { SidebarEntry } from '@/composables/useNavEntries'

/**
 * The participant sidebar: Overview, Organisation, Systems and Users.
 *
 * It lists the `entries` it is handed and decides nothing. The shell renders it
 * only for a caller who holds an accepted organisation, so an organisation-scoped
 * entry never appears for anyone else.
 *
 * An entry reads as current on the route names it declares. "Systems" stays
 * current on System detail as well as on the list, because a participant
 * reading one system is still inside the systems section.
 */
defineProps<{ entries: readonly SidebarEntry[] }>()

const { t } = useI18n()
const route = useRoute()

const rowBase =
  'mb-[3px] flex items-center gap-[11px] rounded-control px-[12px] py-[10px] text-[13.5px] no-underline'

const rowClass = (active: boolean) =>
  [
    rowBase,
    active ? 'bg-accent-soft font-medium text-accent' : 'font-medium text-ink-secondary',
  ].join(' ')

const isActive = (entry: SidebarEntry) => entry.activeRouteNames.includes(String(route.name))
</script>

<template>
  <nav
    data-testid="participant-sidebar"
    class="hidden h-full w-[216px] shrink-0 flex-col wide:flex overflow-y-auto border-r border-line bg-white px-[12px] py-[18px]"
  >
    <RouterLink
      v-for="entry in entries"
      :key="entry.key"
      :to="entry.to"
      :data-testid="entry.testId"
      :aria-current="isActive(entry) ? 'page' : undefined"
      :class="rowClass(isActive(entry))"
    >
      <NavEntryIcon :icon="entry.icon" />
      {{ t(entry.labelKey) }}
    </RouterLink>
  </nav>
</template>
