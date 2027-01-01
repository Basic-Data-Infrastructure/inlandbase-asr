<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import HoverTip from './HoverTip.vue'
import { regionName } from '../lib/format'

/**
 * A country as its flag: quicker to scan down a list than a name. The name is a tooltip on hover and focus, and what
 * a screen reader reads. A country without a drawn flag shows its two-letter code instead.
 */
const props = defineProps<{
  code: string | null | undefined
  /** Only the picture, for where the name is written next to it: no focus, no tooltip. */
  decorative?: boolean
}>()
const { locale } = useI18n()

/** Three stripes each, top to bottom or left to right. */
const FLAGS: Record<string, { direction: 'rows' | 'columns'; stripes: [string, string, string] }> = {
  NL: { direction: 'rows', stripes: ['bg-flag-nl-red', 'bg-white', 'bg-flag-nl-blue'] },
  BE: { direction: 'columns', stripes: ['bg-flag-black', 'bg-flag-be-yellow', 'bg-flag-be-red'] },
  DE: { direction: 'rows', stripes: ['bg-flag-black', 'bg-flag-de-red', 'bg-flag-de-gold'] },
}

const flag = computed(() => (props.code ? FLAGS[props.code.toUpperCase()] : undefined))
const name = computed(() => (props.code ? regionName(props.code, locale.value) : ''))
</script>

<template>
  <span
    v-if="props.code"
    data-testid="country-flag"
    :data-country="props.code"
    :tabindex="props.decorative ? undefined : 0"
    :aria-hidden="props.decorative || undefined"
    class="group/tip relative inline-flex rounded-mark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
  >
    <span
      v-if="flag"
      aria-hidden="true"
      class="flex h-3.5 w-5 overflow-hidden rounded-mark ring-1 ring-black/10 ring-inset"
      :class="flag.direction === 'rows' ? 'flex-col' : 'flex-row'"
    >
      <span v-for="stripe in flag.stripes" :key="stripe" class="flex-1" :class="stripe" />
    </span>
    <span v-else aria-hidden="true" class="rounded-mark border border-line-strong px-1 text-hint font-semibold text-ink-secondary">{{
      props.code.toUpperCase()
    }}</span>
    <span v-if="!props.decorative" class="sr-only">{{ name }}</span>
    <HoverTip v-if="!props.decorative" aria-hidden="true">{{ name }}</HoverTip>
  </span>
</template>
