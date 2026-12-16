<script setup lang="ts">
import { useI18n } from 'vue-i18n'

/**
 * Opens the rest of a short list in place: "Alles tonen (n)" under the rows a card shows first, "Minder tonen" once
 * open. The caret says the list opens here, not on another page. The card decides how many rows show first.
 */
defineProps<{
  /** How many rows the whole list has. */
  count: number
}>()

const expanded = defineModel<boolean>('expanded', { default: false })
const { t } = useI18n()
</script>

<template>
  <button
    type="button"
    class="inline-flex cursor-pointer items-center gap-1 text-meta font-semibold text-accent hover:underline"
    :aria-expanded="expanded"
    @click="expanded = !expanded"
  >
    {{ expanded ? t('common.showLess') : t('common.showAll', { count }) }}
    <svg
      class="size-4 shrink-0 transition-transform"
      :class="expanded ? 'rotate-180' : ''"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    ><path d="m6 9 6 6 6-6" /></svg>
  </button>
</template>
