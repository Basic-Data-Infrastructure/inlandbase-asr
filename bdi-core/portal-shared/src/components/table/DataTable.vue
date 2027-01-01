<script setup lang="ts">
import { provide, reactive, toRefs } from 'vue'

import { DATA_TABLE, type DataTableDensity, type DataTableStack } from './dataTable'

/**
 * The portals' one table: a card holding a header row, the rows, and a loading or empty message. Every list builds
 * on it, so a change here changes every list.
 *
 * The columns come from `grid`, written in full by the list (Tailwind only builds classes it can read), e.g.
 * `grid-cols-(--user-list-cols) @max-user-list/list:grid-cols-(--user-list-cols-narrow) @max-user-list/list:gap-2`.
 * A stacking table (`stack`) prefixes its columns with the breakpoint: `@3xl/list:grid-cols-(--org-user-cols)`.
 *
 * Put a {@link DataTableHeader} first, then {@link DataTableRow}s, or a {@link DataTableMessage} instead of rows.
 */
const props = withDefaults(defineProps<{ grid: string; density?: DataTableDensity; stack?: DataTableStack }>(), {
  density: 'default',
  stack: undefined,
})

provide(DATA_TABLE, reactive({ ...toRefs(props) }))
</script>

<template>
  <div class="@container/list relative rounded-card border border-line bg-white" role="table">
    <slot />
  </div>
</template>
