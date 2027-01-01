<script setup lang="ts">
/**
 * A titled group of options inside a filter menu, with an optional one-click action on its right, e.g. "Only these".
 */
const props = withDefaults(defineProps<{ title: string; action?: string }>(), { action: undefined })
const emit = defineEmits<{ action: [] }>()
</script>

<template>
  <div class="flex flex-col pt-1 not-first:mt-1 not-first:border-t not-first:border-line-soft not-first:pt-2">
    <div class="flex items-center justify-between px-2 pb-1 pt-0.5">
      <span class="font-mono text-mono-eyebrow font-medium uppercase tracking-mono-sm text-ink-muted">{{ props.title }}</span>
      <button
        v-if="props.action"
        type="button"
        class="cursor-pointer text-note font-medium text-accent hover:underline"
        @click="emit('action')"
      >
        {{ props.action }}
      </button>
    </div>
    <slot />
  </div>
</template>
