<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import { useDismissable } from '../../composables/useDismissable'

/**
 * One filter of a list's filter bar: a button that names the filter and counts its active options, and the menu it
 * opens. The menu's content is the caller's: checkboxes with counts, radios, a date range.
 *
 * Made to be reused by every admin list with a filter bar, so each list shows only its own filters but they look and
 * behave the same. The request list is the first to use it.
 */
const props = withDefaults(
  defineProps<{
    label: string
    count?: number
    align?: 'start' | 'end'
    /**
     * `add`: a small dashed pill with a plus, for a menu that adds to a row of tags (the review's proof per step). It
     * sits in the row, at the tags' height, and shows no count.
     */
    variant?: 'control' | 'add'
    disabled?: boolean
  }>(),
  { count: 0, align: 'start', variant: 'control', disabled: false },
)

const { t } = useI18n()
const open = defineModel<boolean>('open', { default: false })

const triggerRef = ref<HTMLElement | null>(null)
const panelRef = ref<HTMLElement | null>(null)
/** Closing from inside the menu (Escape) hands focus back to the button, so a keyboard user is not dropped on the page. */
function close() {
  const focusInside = panelRef.value?.contains(document.activeElement) ?? false
  open.value = false
  if (focusInside) triggerRef.value?.focus()
}
useDismissable(open, close, { triggerRef, panelRef })

const active = computed(() => props.count > 0)
</script>

<template>
  <span class="relative inline-flex">
    <button
      v-if="props.variant === 'add'"
      ref="triggerRef"
      type="button"
      data-testid="filter-button"
      :disabled="props.disabled"
      class="inline-flex h-7 cursor-pointer items-center gap-1 whitespace-nowrap rounded-pill border border-dashed border-line-strong bg-white px-2.5 text-label font-medium text-ink-secondary hover:border-ink-muted hover:bg-canvas hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50"
      :aria-expanded="open"
      aria-haspopup="dialog"
      @click="open = !open"
    >
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true">
        <path d="M12 5v14M5 12h14" />
      </svg>
      {{ props.label }}
    </button>
    <button
      v-else
      ref="triggerRef"
      type="button"
      data-testid="filter-button"
      class="inline-flex h-(--control-h) cursor-pointer items-center gap-2 whitespace-nowrap rounded-control border px-3 text-body-sm font-medium"
      :class="active ? 'border-accent bg-accent-soft text-accent-dark' : 'border-line-strong bg-white text-ink hover:border-ink-faint'"
      :aria-expanded="open"
      aria-haspopup="dialog"
      @click="open = !open"
    >
      {{ props.label }}
      <span
        v-if="active"
        class="inline-grid h-5 min-w-5 place-items-center rounded-pill bg-accent px-1.5 text-hint font-bold text-white"
        :aria-label="t('filters.activeCount', { count: props.count })"
        >{{ props.count }}</span
      >
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true">
        <path d="m6 9 6 6 6-6" />
      </svg>
    </button>
    <div
      v-if="open"
      ref="panelRef"
      role="dialog"
      :aria-label="props.label"
      data-testid="filter-menu"
      class="absolute top-full z-30 mt-1.5 flex min-w-72 flex-col rounded-card border border-line bg-white p-2 shadow-menu"
      :class="props.align === 'end' ? 'right-0' : 'left-0'"
    >
      <slot />
    </div>
  </span>
</template>
