<script setup lang="ts">
export interface DetailsCardRow {
  label: string
  value: string
  testId?: string
  breakAll?: boolean
  note?: string
  /** Use when the same information is already shown elsewhere on mobile. */
  desktopOnly?: boolean
}

defineProps<{
  title: string
  rows: readonly DetailsCardRow[]
  headingTestId?: string
  /** Matches the heading and label column of a compact DataCard. */
  compact?: boolean
}>()
</script>

<template>
  <section class="rounded-card border border-line bg-white">
    <div v-if="compact" class="border-b border-line-soft px-5 py-3">
      <h3 :data-testid="headingTestId" class="text-body font-semibold text-ink">{{ title }}</h3>
    </div>
    <h3 v-else :data-testid="headingTestId" class="flex items-baseline gap-2 px-4 pt-5 text-panel-title font-bold text-ink desktop:px-5">
      {{ title }}
    </h3>
    <dl class="flex flex-col gap-1.5 py-4 text-meta" :class="compact ? 'px-5' : 'px-4 desktop:px-5'">
      <div
        v-for="row in rows"
        :key="row.testId ?? row.label"
        :data-testid="row.testId"
        class="grid-cols-(--field-grid-compact)"
        :class="[
          row.desktopOnly ? 'hidden desktop:grid' : 'grid',
          compact ? 'gap-x-3.5' : 'gap-x-2 desktop:grid-cols-(--field-grid-review) desktop:gap-x-3.5',
        ]"
      >
        <dt class="text-ink-muted">{{ row.label }}</dt>
        <dd class="text-ink" :class="{ 'wrap-anywhere desktop:break-all': row.breakAll }">
          {{ row.value }}
          <span v-if="row.note" class="block text-note text-ink-muted">{{ row.note }}</span>
        </dd>
      </div>
    </dl>
  </section>
</template>
