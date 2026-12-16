<script setup lang="ts">
/** Decorative action icons, shared by the control buttons and the Storybook catalogue. */
export type ControlIconName = 'check' | 'cross' | 'enlarge' | 'upload' | 'download' | 'undo' | 'plus'
withDefaults(defineProps<{ name: ControlIconName; size?: 'sm' | 'md' }>(), { size: 'sm' })
const paths: Record<ControlIconName, string> = {
  check: 'M20 6 9 17l-5-5',
  cross: 'M18 6 6 18M6 6l12 12',
  enlarge: 'M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7',
  upload: 'M12 13v8M4 14.9A7 7 0 1 1 15.7 8h1.8a4.5 4.5 0 0 1 2.5 8.2M8 17l4-4 4 4',
  download: 'M12 3v12m0 0-4-4m4 4 4-4M4 21h16',
  undo: 'M3 12a9 9 0 1 0 3-6.7M3 4v5h5',
  plus: 'M12 5v14M5 12h14',
}
</script>

<template>
  <svg :class="size === 'sm' ? 'size-3.5' : 'size-5'" class="shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" :stroke-width="name === 'check' || name === 'cross' ? 3 : 2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path :d="paths[name]" />
  </svg>
</template>
