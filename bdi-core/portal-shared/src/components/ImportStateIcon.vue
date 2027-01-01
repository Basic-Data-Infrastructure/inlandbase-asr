<script setup lang="ts">
import { computed } from 'vue'

import type { ImportTaskState } from '../lib/importTaskState'

/**
 * An import's state as one glyph, the same in the pill, its log's steps and the upload panel's banner: a spinner
 * while it runs, then a ring with a tick, a cross, or an exclamation mark for an unknown outcome. `PENDING` is the
 * bare ring of a log step not reached yet. Size and stroke colour come from the caller. The round caps are what draw
 * the exclamation mark's dot: a butt-capped stroke that short paints nothing.
 */
const props = defineProps<{ state: ImportTaskState | 'PENDING' }>()

/**
 * Tailwind's spin turns once a second from the moment its element mounts, so the pill's spinner and its log's
 * would turn out of step. Starting each one back by the page clock's place in the second, read when it starts to
 * spin, puts them all in phase.
 */
const spinPhase = computed(() =>
  props.state === 'RUNNING' ? { animationDelay: `-${Math.round(performance.now() % 1000)}ms` } : undefined,
)
</script>

<template>
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke-width="2.4"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    :data-state="state"
    :class="{ 'animate-spin': state === 'RUNNING' }"
    :style="spinPhase"
  >
    <template v-if="state === 'RUNNING'">
      <circle cx="12" cy="12" r="9" class="opacity-25" />
      <path d="M21 12a9 9 0 0 0-9-9" />
    </template>
    <template v-else>
      <circle cx="12" cy="12" r="10" />
      <path v-if="state === 'SUCCEEDED'" d="m8 12 3 3 5-6" />
      <path v-else-if="state === 'FAILED_UNKNOWN'" d="M12 8v4M12 16h.01" />
      <path v-else-if="state === 'FAILED'" d="m15 9-6 6M9 9l6 6" />
    </template>
  </svg>
</template>
