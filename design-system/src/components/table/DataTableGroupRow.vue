<script setup lang="ts">
/** A label row between two groups of a {@link DataTable}'s rows, such as the inactive ones under the active ones. */
</script>

<template>
  <div
    role="row"
    class="border-b border-line-soft px-5 pt-3 pb-1.5 font-mono text-mono-table-header font-medium uppercase tracking-mono-sm text-ink-muted"
  >
    <span role="cell"><slot /></span>
  </div>
</template>
