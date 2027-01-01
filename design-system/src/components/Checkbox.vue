<script setup lang="ts">
import { ref, watchEffect, type ComponentPublicInstance } from 'vue'

// `Checkbox` alone trips vue/multi-word-component-names; the file name is the
// one the drop's own file list names, so the component's registered name is
// disambiguated here instead of renaming the file.
defineOptions({ name: 'AppCheckbox' })

/**
 * The design-system checkbox (2026-08-31 admin-portal drop): 17x17, 5px radius,
 * line-strong border, accent fill when checked — replacing a native, unstyled
 * `<input type="checkbox">` at both the Requests-list select-all and per-row
 * call sites. Stays a REAL `<input type="checkbox">` under the hood rather
 * than a styled `<div>`: that is what gives it keyboard focus, Space-to-toggle
 * and an accessible checked/indeterminate state for free, with no ARIA
 * hand-rolling.
 *
 * `indeterminate` is a DOM property, not an HTML attribute — there is no
 * `indeterminate="true"` in markup a browser understands — so it is set
 * imperatively on the input element via a template ref rather than bound as
 * `:indeterminate`.
 */
const props = withDefaults(
  defineProps<{
    modelValue: boolean
    indeterminate?: boolean
    disabled?: boolean
  }>(),
  { indeterminate: false, disabled: false },
)

const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()

function onChange(event: Event) {
  emit('update:modelValue', (event.target as HTMLInputElement).checked)
}

const inputEl = ref<HTMLInputElement | null>(null)

/**
 * Applied synchronously as the element binds — not left to a `watchEffect`
 * alone, whose first run (queued at setup time, before the input exists)
 * would otherwise leave the very first render's indeterminate state
 * unapplied until a later reactive flush.
 */
function bindInput(el: Element | ComponentPublicInstance | null) {
  inputEl.value = el as HTMLInputElement | null
  if (inputEl.value) inputEl.value.indeterminate = props.indeterminate
}

// Re-applied whenever `indeterminate` changes after that, not only at bind time:
// checking the only remaining unselected row flips `indeterminate` back to
// false while `modelValue` itself may not change, so a bind-only assignment
// would leave the DOM property stale from then on.
watchEffect(() => {
  if (inputEl.value) inputEl.value.indeterminate = props.indeterminate
})
</script>

<template>
  <!-- COMP-1195: rounded-mark below replaces a hand-typed 5px radius literal.
       rounded-mark is 3px, so this is a 2px rendered-radius correction
       (wrong-role literal, not a mechanical swap) — see the corrections
       list in src/assets/main.css. -->
  <input
    :ref="bindInput"
    type="checkbox"
    :checked="modelValue"
    :disabled="disabled"
    class="h-[17px] w-[17px] shrink-0 cursor-pointer appearance-none rounded-mark border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50"
    :class="[
      modelValue || indeterminate ? 'border-accent bg-accent' : 'border-line-strong bg-white',
      modelValue && !indeterminate ? 'checkbox-checked' : '',
      indeterminate ? 'checkbox-indeterminate' : '',
    ]"
    @change="onChange"
  />
</template>

<style scoped>
/* Native checkboxes carry no built-in tick/dash once `appearance: none` opts
   out of the platform control — the design's checked/indeterminate marks are
   drawn as a background-image so no extra DOM element (and no extra a11y
   surface) is needed for what is purely decorative. */
.checkbox-checked {
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='white' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M3.5 8.5l3 3 6-7'/%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-position: center;
  background-size: 11px 11px;
}

.checkbox-indeterminate {
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Crect x='4' y='7' width='8' height='2' rx='1' fill='white'/%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-position: center;
  background-size: 11px 11px;
}
</style>
