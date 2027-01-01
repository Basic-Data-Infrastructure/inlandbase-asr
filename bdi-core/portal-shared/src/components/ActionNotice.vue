<script setup lang="ts">
/**
 * What happened after an action, on the dark bottom bar: a green check or a red bell, and one line (more on mobile), e.g. "Acme
 * Logistics B.V. flagged". It is the content of the bar, not the bar itself: the caller places it, usually in the
 * same bar that held the selection, so the selection rolls over into the notice in place.
 *
 * An actionable result (some requests were skipped) carries one action and a dismiss; without `actionLabel` it is
 * just the line, and the caller hides it after a few seconds.
 */
const props = defineProps<{
  text: string
  ok: boolean
  /** A follow-up, e.g. "View requests". With it the notice also gets a dismiss. */
  actionLabel?: string
  dismissLabel?: string
}>()
const emit = defineEmits<{ action: []; dismiss: [] }>()
</script>

<template>
  <div
    data-testid="action-notice"
    role="status"
    class="flex min-h-13 items-center gap-2.5 px-5 py-2 desktop:whitespace-nowrap text-meta font-semibold text-sidebar-ink-active"
  >
    <span
      data-testid="action-notice-icon"
      class="grid h-6 w-6 shrink-0 place-items-center rounded-pill text-white"
      :class="props.ok ? 'bg-status-approved' : 'bg-status-rejected'"
      aria-hidden="true"
    >
      <svg v-if="props.ok" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
        <path d="M5 12.5l4.5 4.5L19 7.5" />
      </svg>
      <svg v-else width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
        <path d="M12 3a6 6 0 0 0-6 6v4l-2 3h16l-2-3V9a6 6 0 0 0-6-6z" />
        <path d="M10 19a2 2 0 0 0 4 0z" />
      </svg>
    </span>
    <span class="min-w-0 wrap-anywhere desktop:truncate" :title="props.text">{{ props.text }}</span>
    <template v-if="props.actionLabel">
      <button
        type="button"
        data-testid="view-skipped-reminders"
        class="ml-2 inline-flex h-9 shrink-0 cursor-pointer items-center rounded-icon px-3 text-meta font-semibold underline underline-offset-4 hover:bg-sidebar-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        @click="emit('action')"
      >{{ props.actionLabel }}</button>
      <button
        type="button"
        data-testid="dismiss-action-notice"
        :aria-label="props.dismissLabel"
        class="grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-icon hover:bg-sidebar-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        @click="emit('dismiss')"
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m18 6-12 12M6 6l12 12" /></svg>
      </button>
    </template>
  </div>
</template>
