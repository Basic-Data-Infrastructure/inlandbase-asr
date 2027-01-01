<script setup lang="ts">
/** Decorative action icons, shared by the control buttons and the Storybook catalogue. */
export type ControlIconName = 'check' | 'cross' | 'enlarge' | 'upload' | 'download' | 'undo' | 'plus' | 'info' | 'alert'
withDefaults(defineProps<{ name: ControlIconName; size?: 'sm' | 'md' | 'lg' }>(), { size: 'sm' })
const paths: Record<ControlIconName, string> = {
  check: 'M20 6 9 17l-5-5',
  cross: 'M18 6 6 18M6 6l12 12',
  enlarge: 'M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7',
  upload: 'M12 13v8M4 14.9A7 7 0 1 1 15.7 8h1.8a4.5 4.5 0 0 1 2.5 8.2M8 17l4-4 4 4',
  download: 'M12 3v12m0 0-4-4m4 4 4-4M4 21h16',
  undo: 'M3 12a9 9 0 1 0 3-6.7M3 4v5h5',
  plus: 'M12 5v14M5 12h14',
  info: 'M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20M12 16.5v-5',
  alert: 'M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20M12 7v5.5',
}
/** The dot of an "i" or a "!": a filled circle, since a zero-length stroke renders unevenly. */
const DOT_Y: Partial<Record<ControlIconName, number>> = { info: 7.75, alert: 16.25 }
</script>

<template>
  <svg :class="size === 'sm' ? 'size-3.5' : size === 'md' ? 'size-5' : 'size-7'" class="shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" :stroke-width="name === 'check' || name === 'cross' ? 3 : 2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path :d="paths[name]" />
    <circle v-if="DOT_Y[name]" cx="12" :cy="DOT_Y[name]" r="1.25" fill="currentColor" stroke="none" />
  </svg>
</template>
