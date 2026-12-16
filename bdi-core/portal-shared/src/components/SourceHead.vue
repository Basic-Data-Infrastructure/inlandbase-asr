<script setup lang="ts">
import TonePill from './TonePill.vue'
import type { ReviewTone } from '../lib/reviewTone'

/**
 * Where a card's data came from, as its head: the source's logo, its name, when, and its outcome as a pill. Built like
 * a document's head in the Documents column, so a source reads the same wherever it shows (eHerkenning heads the
 * contact person's card). Without a logo it is a plain card head: title, the line under it, and actions on the right
 * (Fetch again), so cards side by side line up title with title.
 */
defineProps<{
  logo?: string
  title: string
  meta?: string
  tone?: ReviewTone
  /** The outcome's own word, instead of the tone's. */
  toneLabel?: string
}>()
</script>

<template>
  <div class="flex gap-3" :class="logo ? 'items-center' : 'items-start'">
    <span v-if="logo" class="flex h-12 w-10 shrink-0 items-center justify-center rounded-mark bg-white shadow-sm" aria-hidden="true">
      <img :src="logo" alt="" class="h-auto w-8 object-contain" />
    </span>
    <div class="flex min-w-0 flex-1 flex-col">
      <h3 class="text-body font-semibold text-ink">{{ title }}</h3>
      <p v-if="meta" class="text-meta text-ink-muted">{{ meta }}</p>
      <p v-if="tone" class="mt-1 flex">
        <TonePill :tone="tone" :label="toneLabel" />
      </p>
    </div>
    <div v-if="$slots.actions" class="flex shrink-0 items-center gap-2">
      <slot name="actions" />
    </div>
  </div>
</template>
