<script setup lang="ts" generic="T extends string">
import { useId } from 'vue'
import Checkbox from './Checkbox.vue'

/** One choice: its value, its name, and one line on what it means. */
export interface RadioCardOption<V extends string = string> {
  value: V
  label: string
  hint?: string
  /** A visible reason why this choice is locked. */
  disabledReason?: string
}

/**
 * A choice of a few options (about three) as radio cards: each card shows the option's name and one line on what it
 * means, so every option is visible without opening anything. A long list stays a dropdown.
 *
 * The cards are grouped under `legend`. In multiple mode, checkboxes edit an array of selected values.
 * `error` marks every card and shows the text under the group; the
 * group is then described by it, so a screen reader hears why.
 */
const props = withDefaults(
  defineProps<{
    legend: string
    options: readonly RadioCardOption<T>[]
    multiple?: boolean
    /** The inputs' shared `name`; a caller can use it to move focus into the group. */
    name?: string
    error?: string | null
    /** Keep the legend for screen readers only, when a visible heading right above already asks the question. */
    hideLegend?: boolean
  }>(),
  { name: undefined, error: null, hideLegend: false },
)
const model = defineModel<T | T[] | null>({ default: null })

const fallbackName = useId()
const errorId = useId()
const reasonId = (value: T) => `${fallbackName}-${value}-reason`

function isSelected(value: T) {
  return props.multiple ? Array.isArray(model.value) && model.value.includes(value) : model.value === value
}

function updateCheckbox(value: T, checked: boolean) {
  const selected = Array.isArray(model.value) ? model.value : []
  model.value = checked ? [...selected, value] : selected.filter((option) => option !== value)
}
</script>

<template>
  <fieldset class="flex flex-col gap-1.5" :aria-invalid="props.error ? true : undefined" :aria-describedby="props.error ? errorId : undefined">
    <legend :class="props.hideLegend ? 'sr-only' : 'mb-1.5 text-label font-medium text-ink'">{{ props.legend }}</legend>
    <label
      v-for="option in props.options"
      :key="option.value"
      :data-testid="`radio-card-${option.value}`"
      class="flex items-start gap-3 rounded-control border px-3 py-2.5"
      :class="[
        option.disabledReason ? 'cursor-not-allowed' : 'cursor-pointer',
        isSelected(option.value) ? 'border-accent bg-accent-soft' : props.error ? 'border-status-rejected' : 'border-line-strong',
        !option.disabledReason && !isSelected(option.value) && !props.error ? 'hover:bg-canvas' : '',
      ]"
    >
      <Checkbox
        v-if="props.multiple"
        :model-value="isSelected(option.value)"
        :name="props.name ?? fallbackName"
        :value="option.value"
        :disabled="!!option.disabledReason"
        :aria-describedby="option.disabledReason ? reasonId(option.value) : undefined"
        class="mt-0.5"
        @update:model-value="updateCheckbox(option.value, $event)"
      />
      <input
        v-else
        v-model="model"
        type="radio"
        :name="props.name ?? fallbackName"
        :value="option.value"
        :disabled="!!option.disabledReason"
        :aria-describedby="option.disabledReason ? reasonId(option.value) : undefined"
        class="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-accent disabled:cursor-not-allowed"
      />
      <span class="flex flex-col">
        <span class="text-body font-medium text-ink">{{ option.label }}</span>
        <span v-if="option.hint" class="text-meta text-ink-secondary">{{ option.hint }}</span>
        <span v-if="option.disabledReason" :id="reasonId(option.value)" class="text-meta text-ink-muted">{{ option.disabledReason }}</span>
      </span>
    </label>
    <p v-if="props.error" :id="errorId" class="text-meta text-status-rejected">{{ props.error }}</p>
  </fieldset>
</template>
