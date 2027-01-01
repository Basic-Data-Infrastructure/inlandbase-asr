<script setup lang="ts">
import { RouterLink, type RouteLocationRaw } from 'vue-router'

/**
 * The name that opens an {@link DataTableRow} marked `openable`. Its hit area covers the whole row, so a click
 * anywhere on the row opens it, while the keyboard and a screen reader meet one link or button: the name.
 *
 * With `to` it is a link (a page); without, a button that emits `open` (a modal).
 */
const props = defineProps<{
  to?: RouteLocationRaw
  /** What a screen reader hears, when the name alone does not say what opens. */
  label?: string
  /** Faded, for an archived or inactive row. */
  muted?: boolean
  /** Wraps a long name instead of cutting it off. */
  wrap?: boolean
  /** The smaller text of a list that shows two lines per row in little room (the dashboard's activity). */
  small?: boolean
  title?: string
}>()
const emit = defineEmits<{ open: [] }>()

const look =
  "min-w-0 cursor-pointer text-left font-semibold after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-accent"

function open(event: MouseEvent) {
  // Safari does not focus a clicked button; focus it, so a modal it opens hands focus back to it.
  if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus({ preventScroll: true })
  emit('open')
}
</script>

<template>
  <RouterLink
    v-if="props.to"
    :to="props.to"
    :class="[look, props.small ? 'text-body-sm' : 'text-body', props.muted ? 'text-ink-secondary' : 'text-ink', props.wrap ? 'wrap-anywhere' : 'truncate']"
    :aria-label="props.label"
    :title="props.title"
  >
    <slot />
  </RouterLink>
  <button
    v-else
    type="button"
    :class="[look, props.small ? 'text-body-sm' : 'text-body', props.muted ? 'text-ink-secondary' : 'text-ink', props.wrap ? 'wrap-anywhere' : 'truncate']"
    :aria-label="props.label"
    :title="props.title"
    @click="open"
  >
    <slot />
  </button>
</template>
