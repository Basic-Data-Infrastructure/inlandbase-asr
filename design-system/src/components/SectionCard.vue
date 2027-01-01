<script setup lang="ts">
/**
 * One block of a detail page: a white card with its title, an optional count beside it and its own actions on the
 * right. Request details and participant details build their pages from these, so the blocks read alike.
 */
const props = defineProps<{
  title: string
  /** A short count or summary beside the title ("3 active · 1 suspended"). */
  count?: string
  /** The heading level; a block under the page's h1 is an h2. */
  level?: 'h2' | 'h3'
  /** No padding around the body, for content that brings its own (a data card, a table). */
  flush?: boolean
}>()
</script>

<template>
  <section class="rounded-card border border-line bg-white">
    <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-5 pt-5">
      <component :is="props.level ?? 'h2'" class="flex items-baseline gap-2 text-panel-title font-bold text-ink">
        {{ props.title }}
        <span v-if="props.count" data-testid="section-card-count" class="text-meta font-normal text-ink-muted">{{ props.count }}</span>
      </component>
      <div v-if="$slots.actions" class="flex items-center gap-2">
        <slot name="actions" />
      </div>
    </div>
    <div :class="props.flush ? 'pb-2 pt-0.5' : 'p-5 pt-3'">
      <slot />
    </div>
  </section>
</template>
