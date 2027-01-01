<script setup lang="ts">
import { computed, inject } from 'vue'

import { DATA_TABLE, STACK } from './dataTable'

/** The name on the first line of a row, joined by its status and markers when the table stacks. */
const table = inject(DATA_TABLE)
const stack = computed(() => table?.stack ? STACK[table.stack] : undefined)
</script>

<template>
  <span class="flex min-w-0 items-center gap-x-2 gap-y-1" :class="stack?.heading">
    <slot />
    <span v-if="stack && $slots.stacked" class="inline-flex min-w-0 items-center gap-2" :class="stack.headingAside">
      <slot name="stacked" />
    </span>
  </span>
</template>
