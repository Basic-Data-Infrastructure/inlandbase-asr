<script setup lang="ts">
/**
 * What a {@link DataTable} shows instead of rows: `loading` while the rows load, `empty` when none are left (often
 * with a button that clears the filters). A list with nothing in it at all shows an `EmptyStateCard` instead of the
 * table.
 */
defineProps<{ kind: 'loading' | 'empty' }>()
</script>

<template>
  <p v-if="kind === 'loading'" role="presentation" class="px-5 py-6 text-center text-body-sm text-ink-muted">
    <slot />
  </p>
  <div v-else role="presentation" class="flex items-center justify-center gap-3 px-5 py-10 text-body-sm text-ink-muted">
    <slot />
  </div>
</template>
