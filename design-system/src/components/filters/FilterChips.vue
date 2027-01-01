<script setup lang="ts">
import { useI18n } from 'vue-i18n'

import FilterChip from './FilterChip.vue'
import type { FilterChip as FilterChipData } from './filterChip'

/**
 * The line under a list's filter bar: how many rows show, one removable chip per active filter, and Clear all. A chip
 * names the first value and counts the rest ("Status: Created +5"); hovering or focusing it lists every value. The
 * chips keep the filter bar one line however much is on. Each chip is a {@link FilterChip}.
 */
const props = defineProps<{
  /** "14 requests", already counted and worded by the list. */
  resultText: string
  chips: readonly FilterChipData[]
  /** Whether Clear all shows: a chip is on, or the search holds text. */
  clearable: boolean
}>()
const emit = defineEmits<{ clearAll: [] }>()

const { t } = useI18n()
</script>

<template>
  <div class="mb-3 mt-3 flex min-h-8 flex-wrap items-center gap-2" data-testid="active-filters">
    <span class="mr-1 shrink-0 whitespace-nowrap text-meta text-ink-secondary" role="status" data-testid="result-count">{{
      props.resultText
    }}</span>
    <FilterChip
      v-for="chip in props.chips"
      :key="chip.key"
      :data-filter-key="chip.key"
      :name="chip.name"
      :values="chip.values"
      @remove="chip.remove()"
    />
    <button
      v-if="props.clearable"
      type="button"
      data-testid="clear-all-filters"
      class="shrink-0 cursor-pointer whitespace-nowrap px-1 text-label font-semibold text-accent hover:underline"
      @click="emit('clearAll')"
    >
      {{ t('filters.clearAll') }}
    </button>
  </div>
</template>
