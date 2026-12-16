<script setup lang="ts">
import { useI18n } from 'vue-i18n'

/**
 * One active filter under a list's filter bar: the filter's name and its first value, "+n" for the rest, and a cross
 * that switches the filter off. With more than one value, hover or focus lists them all.
 *
 * Made to be reused by every admin list with a filter bar, next to {@link FilterButton}.
 */
const props = defineProps<{ name: string; values: readonly string[] }>()
const emit = defineEmits<{ remove: [] }>()
const { t } = useI18n()
</script>

<template>
  <span
    data-testid="filter-chip"
    tabindex="0"
    class="group relative inline-flex shrink-0 items-center gap-1 rounded-pill border border-accent/40 bg-accent-soft py-0.5 pl-3 pr-1 text-label text-accent-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    :aria-label="`${props.name}: ${props.values.join(', ')}`"
  >
    <span class="whitespace-nowrap"
      >{{ props.name }}: {{ props.values[0]
      }}<span v-if="props.values.length > 1" class="font-semibold"> +{{ props.values.length - 1 }}</span></span
    >
    <button
      type="button"
      class="grid h-5 w-5 cursor-pointer place-items-center rounded-pill hover:bg-accent/10"
      :aria-label="t('filters.removeChip', { name: props.name })"
      @click="emit('remove')"
    >
      <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" aria-hidden="true">
        <path d="M18 6 6 18M6 6l12 12" />
      </svg>
    </button>
    <span
      v-if="props.values.length > 1"
      role="tooltip"
      class="pointer-events-none absolute left-0 top-full z-30 mt-1.5 hidden min-w-full flex-col gap-0.5 rounded-icon bg-sidebar px-3 py-2 text-note text-sidebar-ink-active shadow-menu group-hover:flex group-focus-visible:flex"
    >
      <span class="pb-0.5 font-semibold">{{ props.name }}</span>
      <span v-for="value in props.values" :key="value" class="whitespace-nowrap">{{ value }}</span>
    </span>
  </span>
</template>
