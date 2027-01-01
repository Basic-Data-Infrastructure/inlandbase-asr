<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'

/**
 * The search field of a list's filter bar, before its filter buttons. Made to be reused by every admin list with a
 * filter bar, so they search the same way and look the same. The request list is the first to use it.
 *
 * Text in it shows a cross that empties it, for the mouse and the keyboard alike; Escape does the same.
 *
 * @implNote The browser's own cross is hidden: Tab skips it, and only some browsers clear on Escape. Escape on a filled
 * field stops here, so in a filter menu it empties the search first and the next Escape closes the menu.
 */
const props = withDefaults(
  defineProps<{
    placeholder: string
    label: string
    /** The input's test id: a filter menu's own search must not be taken for the list's. */
    inputTestid?: string
  }>(),
  { inputTestid: 'search-input' },
)
const query = defineModel<string>({ required: true })
const { t } = useI18n()
const inputRef = ref<HTMLInputElement | null>(null)

function focus() {
  inputRef.value?.focus()
}

function clear() {
  query.value = ''
  focus()
}

function onEscape(event: KeyboardEvent) {
  if (!query.value || event.isComposing) return
  event.preventDefault()
  event.stopPropagation()
  clear()
}

/** For a list's Clear all, whose button disappears once pressed: the keyboard goes on from the search. */
defineExpose({ focus })
</script>

<template>
  <div class="relative h-(--control-h)" @keydown.esc="onEscape">
    <svg
      class="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      aria-hidden="true"
    >
      <circle cx="7" cy="7" r="5" />
      <path d="M11 11l3.5 3.5" stroke-linecap="round" />
    </svg>
    <input
      ref="inputRef"
      v-model="query"
      type="search"
      :data-testid="props.inputTestid"
      :placeholder="props.placeholder"
      :aria-label="props.label"
      class="h-(--control-h) w-full rounded-control border border-line-strong bg-white pl-8.5 text-meta [&::-webkit-search-cancel-button]:hidden"
      :class="query ? 'pr-9' : 'pr-3'"
    />
    <button
      v-if="query"
      type="button"
      data-testid="search-clear"
      class="absolute right-2 top-1/2 grid h-6 w-6 -translate-y-1/2 cursor-pointer place-items-center rounded-pill text-accent-dark hover:bg-accent/10 focus-visible:outline-2 focus-visible:outline-accent"
      :aria-label="t('filters.clearSearch')"
      @click="clear"
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true">
        <path d="M18 6 6 18M6 6l12 12" />
      </svg>
    </button>
  </div>
</template>
