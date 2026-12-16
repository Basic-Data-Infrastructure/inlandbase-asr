<script setup lang="ts">
/**
 * A document's small tile at the start of its row: a drawing of what it is, not a render of the file, so the kind
 * reads at a glance. A source's own logo (the KvK's) when there is one; else a page with a signature for a stored
 * file, or a seal for electronic evidence. The admin's Documents column and the participant's upload list use the
 * same tile, so a document looks the same in both portals.
 */
defineProps<{
  /** The source's logo, shown instead of the drawing. */
  logo?: string
  /** A stored file (a page) or electronic evidence (a seal). */
  kind?: 'file' | 'electronic'
  testid?: string
}>()
</script>

<template>
  <span
    :data-testid="testid"
    class="flex h-12 w-10 shrink-0 items-center justify-center rounded-mark bg-white shadow-sm"
    aria-hidden="true"
  >
    <img v-if="logo" :src="logo" alt="" class="h-auto w-8 object-contain" />
    <span v-else-if="kind !== 'electronic'" class="flex h-full w-full flex-col gap-1 px-1.5 pt-2">
      <span class="h-0.5 w-3/5 rounded-full bg-ink-muted"></span>
      <span class="h-0.5 w-full rounded-full bg-line"></span>
      <span class="h-0.5 w-4/5 rounded-full bg-line"></span>
      <span class="h-0.5 w-full rounded-full bg-line"></span>
      <svg class="mt-auto mb-1.5 h-2 w-5 text-ink-secondary" viewBox="0 0 32 12" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M1 9c3-6 5-6 5-1s3 1 5-2 4-2 5 1 3 2 6-1 5-1 9 0" stroke-linecap="round" />
      </svg>
    </span>
    <svg
      v-else
      class="h-5 w-5 text-ink-secondary"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.75"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <path d="M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6z" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  </span>
</template>
