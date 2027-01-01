<script setup lang="ts">
import { computed, inject } from 'vue'

import { DATA_TABLE, DENSITY, STACK } from './dataTable'

/**
 * One row of a {@link DataTable}. Put its cells in it, each with `role="cell"`.
 *
 * `openable`: the row opens something. It tints on hover when laid out in columns, and its name ({@link DataTableRowLink}) stretches a hit
 * area over the whole row. A cell with its own control (a link, a checkbox, a copy button) then needs
 * `relative z-10` to stay clickable; {@link DataTableActions} already has it.
 * `selected`: the row is picked for a bulk action.
 */
const props = defineProps<{ openable?: boolean; selected?: boolean }>()
const table = inject(DATA_TABLE)!

const look = computed(() => [
  table.grid,
  DENSITY[table.density].row,
  table.stack ? STACK[table.stack].row : `grid items-center ${DENSITY[table.density].gap}`,
  props.selected ? 'bg-accent-soft' : props.openable && (table.stack ? STACK[table.stack].hover : 'hover:bg-canvas'),
])
</script>

<template>
  <div
    role="row"
    class="group/row relative border-b border-line-soft last:rounded-b-card last:border-b-0 [[role=row].sr-only+&]:rounded-t-card"
    :class="look"
  >
    <slot />
  </div>
</template>
