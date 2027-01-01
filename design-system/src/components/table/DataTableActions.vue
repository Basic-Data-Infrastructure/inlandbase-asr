<script setup lang="ts">
import { computed, inject } from 'vue'

import { DATA_TABLE, STACK } from './dataTable'

/** The ⋮ menu's cell at the end of a {@link DataTableRow}, centred on the right above the row's hit area. */
const table = inject(DATA_TABLE)!
const place = computed(() => (table.stack ? STACK[table.stack].actions : 'relative'))
</script>

<template>
  <span role="cell" data-table-actions class="z-10 flex justify-end has-aria-expanded:z-20" :class="place">
    <slot />
  </span>
</template>
