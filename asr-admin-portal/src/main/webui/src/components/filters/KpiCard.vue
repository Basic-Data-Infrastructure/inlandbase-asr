<script setup lang="ts">
import { useI18n } from 'vue-i18n'
/**
 * A KPI card above a list's filter bar that is also a quick filter: a label, a count, and pressed while its filter is
 * on.
 * One card is on at a time; the list decides what switching one on puts aside.
 *
 * @apiNote Every admin list with KPI cards uses it, so they look and press the same.
 */
const props = defineProps<{
  pressed?: boolean
  display?: boolean
  loading?: boolean
  /** The count, or null while the list is not read yet: the card shows a dash. */
  value: number | null
  disabled?: boolean
}>()
const { n } = useI18n()
const emit = defineEmits<{ toggle: [] }>()
</script>

<template>
  <component
    :is="props.display ? 'div' : 'button'"
    :type="props.display ? undefined : 'button'"
    :aria-pressed="props.display ? undefined : !!props.pressed"
    :disabled="props.disabled"
    class="flex flex-col gap-1.5 rounded-card border px-5 py-4 text-left"
    :class="
      props.display
        ? 'border-line bg-white'
        : props.pressed
        ? 'cursor-pointer border-accent bg-accent-soft ring-1 ring-inset ring-accent disabled:cursor-default'
        : 'cursor-pointer border-line bg-white enabled:hover:border-line-strong disabled:cursor-default'
    "
    @click="emit('toggle')"
  >
    <slot name="label" />
    <span v-if="props.loading" class="my-1 h-7 w-20 rounded-control bg-line-soft motion-safe:animate-pulse" aria-hidden="true" />
    <span
      v-else
      data-testid="kpi-value"
      class="font-bold tracking-title tabular-nums"
      :class="props.display ? 'text-confirm-title' : 'text-detail-title'"
    >{{ props.value === null ? '–' : props.display ? n(props.value) : props.value }}</span>
    <slot />
  </component>
</template>
