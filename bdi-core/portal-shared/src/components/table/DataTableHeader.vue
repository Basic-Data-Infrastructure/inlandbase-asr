<script setup lang="ts">
import { computed, inject } from 'vue'

import { DATA_TABLE, DENSITY, STACK } from './dataTable'

/**
 * A {@link DataTable}'s column names. Put a `role="columnheader"` element (or a `SortHeader`) in it per column; the
 * ⋮ column gets one with `sr-only`. `hidden` keeps the names for a screen reader only, for a list that explains
 * itself (the dashboard's activity).
 */
const props = defineProps<{ hidden?: boolean }>()
const table = inject(DATA_TABLE)!

const look = computed(() => [
  table.grid,
  DENSITY[table.density].header,
  table.stack ? STACK[table.stack].header : `grid ${DENSITY[table.density].gap}`,
  props.hidden ? 'sr-only' : '',
])
</script>

<template>
  <div
    role="row"
    class="items-center rounded-t-card border-b border-line bg-canvas font-mono text-mono-table-header font-medium uppercase tracking-mono-sm text-ink-muted"
    :class="look"
  >
    <slot />
  </div>
</template>
