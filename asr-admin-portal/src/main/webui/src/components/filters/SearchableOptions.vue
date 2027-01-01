<script setup lang="ts" generic="T">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import SearchField from '@/components/filters/SearchField.vue'
import { foldText } from '@/lib/searchText'

/**
 * A filter menu's option list that scrolls inside the menu. From {@link SEARCH_FROM} options on, a search field above
 * it narrows the options by name.
 *
 * @implNote the menu keeps one width while the search narrows the options, so it does not jump as the admin types.
 * Once the options scroll, a line under the search and a short fade at the list's top edge let them slide under it.
 * @apiNote The search starts empty each time the menu opens, since the menu is rendered only while open. A ticked
 * option the search hides stays ticked; its chip still shows it.
 */
const props = defineProps<{
  items: readonly T[]
  /** The name the search looks in. */
  nameOf: (item: T) => string
  /** A key that stays the same while the search narrows the list. */
  keyOf: (item: T) => string
  placeholder: string
  label: string
}>()
defineSlots<{ default(props: { item: T }): unknown }>()

/** Fewer options than this fit the menu at a glance; a search field would only be in the way. */
const SEARCH_FROM = 8

const { t } = useI18n()
const query = ref('')
/** Whether the options have scrolled away from the top: the edge under the search then shows. */
const scrolled = ref(false)

const shown = computed(() => {
  const needle = foldText(query.value.trim())
  if (!needle) return props.items
  return props.items.filter((item) => foldText(props.nameOf(item)).includes(needle))
})
</script>

<template>
  <div class="flex w-74 flex-col">
    <div
      v-if="props.items.length >= SEARCH_FROM"
      class="border-b pb-1.5 transition-colors"
      :class="scrolled ? 'border-line' : 'border-transparent'"
    >
      <SearchField
        v-model="query"
        input-testid="filter-menu-search"
        :placeholder="props.placeholder"
        :label="props.label"
      />
    </div>
    <!-- A register holds many participants: the menu scrolls, the page does not. -->
    <div
      class="flex max-h-80 flex-col overflow-y-auto pt-1"
      :class="scrolled ? 'mask-t-from-95%' : ''"
      @scroll="scrolled = ($event.target as HTMLElement).scrollTop > 0"
    >
      <template v-for="item in shown" :key="props.keyOf(item)">
        <slot :item="item" />
      </template>
      <p v-if="shown.length === 0" data-testid="filter-menu-no-match" class="px-2 py-1.5 text-body-sm text-ink-muted">
        {{ t('filters.optionSearch.noMatch') }}
      </p>
    </div>
  </div>
</template>
