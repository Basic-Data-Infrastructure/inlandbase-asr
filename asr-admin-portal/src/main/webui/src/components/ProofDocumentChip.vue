<script setup lang="ts">
import { TAG_HOVER_CLASS, TAG_TONE_CLASS, type DocumentTypeTag } from '@/components/DocumentTypeTags.vue'
import LucideIcon from '@/components/icons/LucideIcon.vue'

/**
 * One document as proof for a review step: its kind's tag (colour and icon) with its full file name, and a tick box on
 * the tag's left. The box ticks the document; the name opens it, so checking a document never changes the proof.
 * Unticked, the tag turns grey with a dashed edge. The proof row and its "+ Document" menu show the same chip.
 */
const props = defineProps<{
  /** The document's tag: its id, its file name as the label, its kind's tone and icon. */
  tag: DocumentTypeTag
  ticked: boolean
  disabled?: boolean
  testid: string
}>()

const emit = defineEmits<{ tick: [on: boolean]; open: [] }>()
</script>

<template>
  <div
    class="inline-flex h-7 items-stretch overflow-hidden rounded-pill border text-label font-medium transition-colors"
    :class="props.ticked ? TAG_TONE_CLASS[props.tag.tone] : 'border-dashed border-line-strong bg-white text-ink-muted'"
  >
    <label
      class="flex shrink-0 items-center border-r border-current/30 pr-1.5 pl-2"
      :class="props.disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:bg-white/50'"
    >
      <input
        type="checkbox"
        class="peer sr-only"
        :checked="props.ticked"
        :disabled="props.disabled"
        :aria-label="props.tag.label"
        :data-testid="`${props.testid}-tick`"
        @change="emit('tick', ($event.target as HTMLInputElement).checked)"
      />
      <span
        aria-hidden="true"
        class="grid size-3.5 place-items-center rounded-mark border-2 border-current peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent"
        :class="props.ticked ? 'bg-current' : ''"
      >
        <svg
          v-if="props.ticked"
          class="size-2.5 text-white"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="3.5"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
      </span>
    </label>
    <button
      type="button"
      :data-testid="`${props.testid}-open`"
      class="flex cursor-pointer items-center gap-1.5 whitespace-nowrap pr-2.5 pl-2 hover:underline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
      :class="props.ticked ? TAG_HOVER_CLASS[props.tag.tone] : 'hover:text-ink'"
      @click="emit('open')"
    >
      <LucideIcon :name="props.tag.icon ?? 'file'" />
      <span>{{ props.tag.label }}</span>
    </button>
  </div>
</template>
