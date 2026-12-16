<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'

/**
 * The bar between two columns that the administrator drags to give one of them more room. `modelValue` is the left
 * column's share of the width, in percent, held between `min` and `max` so neither column can be squeezed unreadable.
 * Keyboard: the arrow keys move it in steps, Home and End go to the limits; a double click puts it back at `initial`.
 * The pointer is captured while dragging, so a document's PDF frame under it cannot swallow the drag.
 *
 * The caller sets how it displays (`flex`, or `hidden` where the columns stack), as a bar has no use between stacked
 * columns.
 */
const props = defineProps<{
  modelValue: number
  min: number
  max: number
  initial: number
  /** The id of the column the bar resizes, for screen readers. */
  controls: string
  label: string
}>()

const emit = defineEmits<{ 'update:modelValue': [value: number] }>()

const { t } = useI18n()

const STEP = 2
const dragging = ref(false)

const clamp = (value: number) => Math.min(props.max, Math.max(props.min, Math.round(value * 10) / 10))

function set(value: number) {
  emit('update:modelValue', clamp(value))
}

/** The share at the pointer, measured on the grid the bar sits in. */
function shareAt(event: PointerEvent): number | undefined {
  const grid = (event.currentTarget as HTMLElement).parentElement
  if (!grid) return undefined
  const box = grid.getBoundingClientRect()
  return box.width > 0 ? ((event.clientX - box.left) / box.width) * 100 : undefined
}

function start(event: PointerEvent) {
  if (event.button !== 0) return
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  dragging.value = true
}

function move(event: PointerEvent) {
  if (!dragging.value) return
  const share = shareAt(event)
  if (share !== undefined) set(share)
}

function stop(event: PointerEvent) {
  if (!dragging.value) return
  dragging.value = false
  ;(event.currentTarget as HTMLElement).releasePointerCapture(event.pointerId)
}

function key(event: KeyboardEvent) {
  const next: Record<string, number> = {
    ArrowLeft: props.modelValue - STEP,
    ArrowRight: props.modelValue + STEP,
    Home: props.min,
    End: props.max,
  }
  if (!(event.key in next)) return
  event.preventDefault()
  set(next[event.key]!)
}
</script>

<template>
  <div
    data-testid="column-splitter"
    role="separator"
    tabindex="0"
    aria-orientation="vertical"
    :aria-label="label"
    :aria-controls="controls"
    :aria-valuenow="modelValue"
    :aria-valuemin="min"
    :aria-valuemax="max"
    :title="t('details.review.splitter.hint')"
    :data-dragging="dragging"
    class="group relative cursor-col-resize touch-none justify-center self-stretch select-none focus-visible:outline-none"
    @pointerdown="start"
    @pointermove="move"
    @pointerup="stop"
    @pointercancel="stop"
    @keydown="key"
    @dblclick="set(initial)"
  >
    <!-- The line shows on hover, on keyboard focus and while dragging; the grip stays in view as the page scrolls. -->
    <span
      class="absolute inset-y-0 w-0.5 rounded-full bg-transparent group-hover:bg-accent group-focus-visible:bg-accent group-data-[dragging=true]:bg-accent"
      aria-hidden="true"
    ></span>
    <span
      class="sticky top-1/2 mt-24 h-8 w-1 rounded-full bg-line-strong group-hover:bg-accent group-focus-visible:bg-accent group-data-[dragging=true]:bg-accent"
      aria-hidden="true"
    ></span>
  </div>
</template>
