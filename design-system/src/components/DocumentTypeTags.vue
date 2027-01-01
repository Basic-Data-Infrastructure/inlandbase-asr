<script lang="ts">
import type { LucideIconName } from './icons/LucideIcon.vue'

/** A document type's colour. Its own set, apart from the status colours, so a type never reads as approved or rejected. */
export type DocumentTypeTone = 'sky' | 'teal' | 'plum' | 'slate' | 'indigo' | 'brown'

/** A document type's icon, from the shared Lucide set. */
export type DocumentTypeIcon = Extract<LucideIconName, 'building-2' | 'users' | 'book-open' | 'gavel' | 'id-card' | 'file'>

export interface DocumentTypeTag {
  readonly id: string
  readonly label: string
  readonly tone: DocumentTypeTone
  readonly icon?: DocumentTypeIcon
}

/** A tag in its type's colour. Full class strings, so Tailwind finds every one. */
export const TAG_TONE_CLASS: Record<DocumentTypeTone, string> = {
  sky: 'border-tag-sky/40 bg-tag-sky-soft text-tag-sky',
  teal: 'border-tag-teal/40 bg-tag-teal-soft text-tag-teal',
  plum: 'border-tag-plum/40 bg-tag-plum-soft text-tag-plum',
  slate: 'border-tag-slate/40 bg-tag-slate-soft text-tag-slate',
  indigo: 'border-tag-indigo/40 bg-tag-indigo-soft text-tag-indigo',
  brown: 'border-tag-brown/40 bg-tag-brown-soft text-tag-brown',
}

/** Hover on a clickable tag: its border in the full tone. */
export const TAG_HOVER_CLASS: Record<DocumentTypeTone, string> = {
  sky: 'hover:border-tag-sky',
  teal: 'hover:border-tag-teal',
  plum: 'hover:border-tag-plum',
  slate: 'hover:border-tag-slate',
  indigo: 'hover:border-tag-indigo',
  brown: 'hover:border-tag-brown',
}
</script>

<script setup lang="ts">
import HoverTip from './HoverTip.vue'
import LucideIcon from './icons/LucideIcon.vue'

/**
 * What a document is, as a row of tags: one per document type, each with its own icon and colour. Unpicked, a tag is a
 * plain grey outline; one click picks it (its colour fills in and a tick takes the icon's place, so only the picked one
 * reads as chosen), another click on it unpicks it. A document is exactly ONE type (the architect's one category per
 * document): a click on another tag moves the pick there, so changing it never takes two clicks. The participant tags
 * each upload this way; the administrator sees and changes the same tags.
 *
 * Read-only, only the picked tags show, as plain labels with their icon; with `openable`, each is a button that says
 * which tag was clicked (the review opens the document it belongs to). A label too long for its row ends in an ellipsis. A tag with a note (`notes`, by tag id) shows it
 * as a tooltip, on hover and on keyboard focus.
 */
const picked = defineModel<string[]>({ required: true })

const emit = defineEmits<{ open: [id: string] }>()

const props = defineProps<{
  options: readonly DocumentTypeTag[]
  /** Nothing picked when something had to be: the outlines turn red. */
  invalid?: boolean
  readonly?: boolean
  /** Read-only tags that can be clicked: each emits `open` with its id, and darkens its border on hover. */
  openable?: boolean
  /** A note per tag id, shown as the tag's tooltip (the administrator's note on "Other"). */
  notes?: Readonly<Record<string, string | undefined>>
  /** On a document card: in a narrow one a read-only tag is only its coloured icon, its name in the tooltip. */
  iconWhenNarrow?: boolean
  ariaLabel?: string
  testid?: string
}>()

function isPicked(id: string): boolean {
  return picked.value.includes(id)
}

/** A click on the picked tag unpicks it; on any other, the pick moves there. */
function toggle(id: string) {
  picked.value = isPicked(id) ? [] : [id]
}

const noteOf = (id: string) => props.notes?.[id]?.trim() || undefined

const shown = () => (props.readonly ? props.options.filter((option) => isPicked(option.id)) : props.options)
</script>

<template>
  <ul role="group" :aria-label="ariaLabel" :data-testid="testid" class="flex min-w-0 flex-wrap gap-1.5">
    <li v-for="option in shown()" :key="option.id" class="max-w-full min-w-0" :class="noteOf(option.id) || iconWhenNarrow ? 'group/tip relative' : ''">
      <button
        v-if="readonly && openable"
        type="button"
        :data-testid="testid ? `${testid}-tag` : undefined"
        class="inline-flex h-7 max-w-full cursor-pointer items-center gap-1.5 rounded-pill border px-2.5 text-label font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        :class="[TAG_TONE_CLASS[option.tone], TAG_HOVER_CLASS[option.tone]]"
        @click="emit('open', option.id)"
      >
        <LucideIcon v-if="option.icon" :name="option.icon" />
        <span class="min-w-0 truncate">{{ option.label }}</span><span v-if="noteOf(option.id)" class="sr-only">: {{ noteOf(option.id) }}</span>
      </button>
      <span
        v-else-if="readonly"
        :tabindex="noteOf(option.id) ? 0 : undefined"
        class="inline-flex h-7 max-w-full items-center gap-1.5 rounded-pill border px-2.5 text-label font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        :class="[TAG_TONE_CLASS[option.tone], iconWhenNarrow && option.icon ? '@max-[33rem]/doc:w-7 @max-[33rem]/doc:justify-center @max-[33rem]/doc:px-0' : '']"
      >
        <LucideIcon v-if="option.icon" :name="option.icon" />
        <span class="min-w-0 truncate" :class="iconWhenNarrow && option.icon ? '@max-[33rem]/doc:sr-only' : ''">{{ option.label }}</span><span v-if="noteOf(option.id)" class="sr-only">: {{ noteOf(option.id) }}</span>
      </span>
      <button
        v-else
        type="button"
        :aria-pressed="isPicked(option.id)"
        :data-testid="testid ? `${testid}-tag` : undefined"
        :data-picked="isPicked(option.id)"
        class="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-pill border px-2.5 text-label font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        :class="
          isPicked(option.id)
            ? TAG_TONE_CLASS[option.tone]
            : invalid
              ? 'border-status-rejected/50 bg-white text-ink-secondary hover:bg-status-rejected-soft'
              : 'border-line-strong bg-white text-ink-secondary hover:bg-canvas hover:text-ink'
        "
        @click="toggle(option.id)"
      >
        <svg
          v-if="isPicked(option.id)"
          class="h-3 w-3 shrink-0"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2.5"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
        <LucideIcon v-else-if="option.icon" :name="option.icon" />
        {{ option.label }}<span v-if="noteOf(option.id)" class="sr-only">: {{ noteOf(option.id) }}</span>
      </button>
      <HoverTip v-if="noteOf(option.id)" aria-hidden="true" wrap show="group-hover/tip:block group-has-focus-visible/tip:block"><span v-if="iconWhenNarrow" class="hidden @max-[33rem]/doc:inline">{{ option.label }}: </span>{{ noteOf(option.id) }}</HoverTip>
      <HoverTip v-else-if="iconWhenNarrow" aria-hidden="true" show="@max-[33rem]/doc:group-hover/tip:block">{{ option.label }}</HoverTip>
    </li>
  </ul>
</template>
