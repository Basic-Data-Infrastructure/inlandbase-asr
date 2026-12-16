<script setup lang="ts">
export interface ActivityCardItem {
  label: string
  reason?: string
  date: string
  actor?: string | null
  dot: string
}

defineProps<{
  title: string
  items: readonly ActivityCardItem[]
  emptyLabel: string
}>()
</script>

<template>
  <section class="rounded-card border border-line bg-white">
    <h3 class="px-5 pt-5 text-panel-title font-bold text-ink">
      {{ title }}
    </h3>
    <div class="flex flex-col gap-3 p-5 pt-3">
      <div
        v-for="(event, index) in items"
        :key="`${event.label}-${event.date}-${index}`"
        data-testid="activity-event"
        class="flex items-stretch gap-2.5"
      >
        <span class="flex shrink-0 flex-col items-center">
          <span
            data-testid="activity-event-dot"
            class="mt-1.25 h-1.75 w-1.75 shrink-0 rounded-full ring-3 ring-white"
            :class="event.dot"
          ></span>
          <span
            v-if="index < items.length - 1"
            data-testid="activity-event-connector"
            class="mt-0.5 w-(--activity-line-w) flex-1 bg-line-strong"
            aria-hidden="true"
          ></span>
        </span>
        <div>
          <div class="text-meta">{{ event.label }}</div>
          <div
            v-if="event.reason"
            data-testid="activity-event-reason"
            class="text-label text-ink-secondary"
          >
            {{ event.reason }}
          </div>
          <div class="font-mono text-hint text-ink-muted">
            {{ event.date }}
            <span v-if="event.actor" data-testid="activity-event-actor" class="whitespace-nowrap">
              · {{ event.actor }}
            </span>
          </div>
        </div>
      </div>
      <p v-if="items.length === 0" data-testid="activity-empty" class="text-meta text-ink-secondary">
        {{ emptyLabel }}
      </p>
    </div>
  </section>
</template>
