<script setup lang="ts">
import Checkbox from '../Checkbox.vue'

/**
 * One option in a filter menu: a checkbox, or a radio when the filter takes one choice, with how many rows it would
 * show. The count already takes every other active filter into account, so a zero means "nothing left here".
 */
const props = withDefaults(
  defineProps<{ checked: boolean; count?: number | null; type?: 'checkbox' | 'radio'; name?: string }>(),
  { count: null, type: 'checkbox', name: undefined },
)
const emit = defineEmits<{ change: [checked: boolean] }>()
</script>

<template>
  <label
    data-testid="filter-option"
    class="flex cursor-pointer items-center gap-2.5 rounded-icon px-2 py-1.5 text-body-sm hover:bg-canvas"
    :class="props.count === 0 && !props.checked ? 'text-ink-muted' : 'text-ink'"
  >
    <Checkbox v-if="props.type === 'checkbox'" :model-value="props.checked" @update:model-value="emit('change', $event)" />
    <input
      v-else
      type="radio"
      :name="props.name"
      :checked="props.checked"
      class="h-4 w-4 cursor-pointer accent-accent"
      @change="emit('change', true)"
    />
    <span class="flex min-w-0 items-center gap-1.5"><slot /></span>
    <span v-if="props.count !== null" class="ml-auto pl-4 text-meta tabular-nums text-ink-muted">{{ props.count }}</span>
  </label>
</template>
