<script setup lang="ts" generic="T extends string">
/**
 * The one dropdown for a form field, in both portals: a PrimeVue `Select` that looks like the inputs beside it, with
 * the same chevron everywhere. A search box shows only on a long list; a handful of options needs none.
 *
 * The test id and the aria wiring go on the inner combobox (`pt.label`), the element that takes focus: on the root
 * `div` a screen reader never announces them.
 */
import { computed } from 'vue'
import Select from 'primevue/select'
import { FIELD_SELECT_FILTER_FROM, FIELD_SELECT_PT, type FieldSelectOption } from '../lib/fieldSelect'
import { FIELD_CONTROL } from '../lib/formField'

const props = withDefaults(
  defineProps<{
    options: readonly (T | FieldSelectOption<T>)[]
    /** The field's name for a screen reader: the visible label does not name a combobox, so it is passed here too. */
    label?: string
    placeholder?: string
    /** Overrides the search box; by default it shows from {@link FIELD_SELECT_FILTER_FROM} options on. */
    filter?: boolean
    testid?: string
    required?: boolean
    invalid?: boolean
    describedby?: string
    /** The field look on the root; a form with its own input class passes it so the dropdown matches. */
    controlClass?: string
    disabled?: boolean
  }>(),
  { filter: undefined, controlClass: FIELD_CONTROL },
)

const model = defineModel<T | undefined>()
const emit = defineEmits<{ change: [value: T | undefined] }>()

const items = computed<FieldSelectOption<T>[]>(() =>
  props.options.map((option) => (typeof option === 'string' ? { value: option, label: option } : option)),
)
/** A disabled dropdown looks like a read-only input: grey, quieter text, no pointer. */
const DISABLED_LOOK = '[&.p-disabled]:cursor-not-allowed [&.p-disabled]:border-line [&.p-disabled]:bg-canvas'
/** Keyboard focus shows as the inputs' focus border, with a ring: the combobox inside takes focus, not the root. */
const FOCUS_LOOK = 'has-focus-visible:border-accent has-focus-visible:ring-2 has-focus-visible:ring-accent/25'

/**
 * The field look without its read-only tint: a browser counts the dropdown's root `div` as read-only, so the tint
 * would grey out every dropdown next to the white inputs.
 */
const rootClass = computed(() =>
  props.controlClass
    .split(/\s+/)
    .filter((name) => !name.startsWith('read-only:'))
    .concat(DISABLED_LOOK, FOCUS_LOOK)
    .join(' '),
)
const filtered = computed(() => props.filter ?? items.value.length >= FIELD_SELECT_FILTER_FROM)
</script>

<template>
  <Select
    v-model="model"
    :options="items"
    option-label="label"
    option-value="value"
    :filter="filtered"
    scroll-height="20rem"
    :placeholder="placeholder"
    :disabled="disabled"
    :pt="{
      root: { class: rootClass },
      label: {
        class: FIELD_SELECT_PT.label,
        'data-testid': testid,
        'aria-label': label,
        'aria-required': required ? 'true' : undefined,
        'aria-invalid': invalid ? 'true' : undefined,
        'aria-describedby': describedby,
      },
      dropdown: { class: FIELD_SELECT_PT.dropdown },
      header: { class: FIELD_SELECT_PT.header },
      pcFilter: { root: { class: FIELD_SELECT_PT.filter } },
      list: { class: FIELD_SELECT_PT.list },
      option: { class: FIELD_SELECT_PT.option },
    }"
    @change="emit('change', model)"
  />
</template>
