<script setup lang="ts">
/**
 * A history as a timeline, newest first: a dot per event joined by a line, what happened, the reason under it, then
 * the date and who did it. Request details and participant details show their activity with it.
 */
export interface TimelineEvent {
  readonly key: string
  readonly label: string
  readonly reason?: string
  /** The date, already formatted. */
  readonly date: string
  readonly actor?: string
  /** The dot's colour class; a grey dot when absent. */
  readonly dot?: string
}

defineProps<{ events: readonly TimelineEvent[] }>()
</script>

<template>
  <div class="flex flex-col gap-3">
    <div v-for="(event, index) in events" :key="event.key" data-testid="activity-event" class="flex items-stretch gap-2.5">
      <span class="flex shrink-0 flex-col items-center">
        <span
          data-testid="activity-event-dot"
          class="mt-1.25 h-1.75 w-1.75 shrink-0 rounded-full ring-3 ring-white"
          :class="event.dot ?? 'bg-line-strong'"
        ></span>
        <span
          v-if="index < events.length - 1"
          data-testid="activity-event-connector"
          class="mt-0.5 w-(--activity-line-w) flex-1 bg-line-strong"
          aria-hidden="true"
        ></span>
      </span>
      <div>
        <div class="text-meta">{{ event.label }}</div>
        <div v-if="event.reason" data-testid="activity-event-reason" class="text-label text-ink-secondary">{{ event.reason }}</div>
        <div class="font-mono text-hint text-ink-muted">
          {{ event.date }}
          <span v-if="event.actor" data-testid="activity-event-actor"> · {{ event.actor }}</span>
        </div>
      </div>
    </div>
  </div>
</template>
