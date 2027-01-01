<script setup lang="ts">
/**
 * Shared empty-state presentation (COMP-1022, 2026-09-08 design drop): an
 * icon well over a heading and a hint line. Used wherever a list/collection
 * view has nothing to show yet — today "My applications" and "My systems" —
 * so every empty state in the app reads as one design, not two ad-hoc
 * paragraphs that happened to converge. Presentational only: callers own
 * what "empty" means for their own data.
 */
defineProps<{
  /** Short empty-state title, e.g. "No applications yet". */
  heading: string
  /** One line of guidance on what to do next, or why the list is empty. */
  hint: string
}>()
</script>

<template>
  <div data-testid="empty-state" class="flex flex-col items-center gap-3 px-6 py-14 text-center">
    <div
      data-testid="empty-state-icon"
      class="flex h-14 w-14 items-center justify-center rounded-full bg-canvas text-ink-secondary"
    >
      <slot name="icon">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <path d="M3 7h18M3 7l2 12a2 2 0 0 0 2 1.8h10a2 2 0 0 0 2-1.8L21 7M3 7l2-3h14l2 3" />
        </svg>
      </slot>
    </div>
    <h2 class="text-panel-title font-semibold text-ink">{{ heading }}</h2>
    <p class="max-w-[42ch] text-[13px] text-ink-secondary">{{ hint }}</p>
  </div>
</template>
