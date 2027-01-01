<script setup lang="ts">
import DatePicker from 'primevue/datepicker'

/**
 * The one date field: a field at control height that opens the calendar, picked by click only ("d M yy").
 * The lists' Date filter and the terminate modal use it, so a date is picked the same way everywhere.
 * Every other DatePicker prop (`v-model`, `selection-mode`, `min-date`, `max-date`, `aria-label`) passes through.
 */
defineOptions({ inheritAttrs: false })

withDefaults(
  defineProps<{
    /** Where the calendar opens: in place (a filter menu keeps it inside), or on `body` where a modal would cut it off. */
    appendTo?: 'self' | 'body'
  }>(),
  { appendTo: 'self' },
)

/** Small day cells, so the calendar fits in a filter menu and a modal. */
const CALENDAR_DT = {
  panel: { padding: '0.5rem' },
  header: { padding: '0 0 0.25rem 0' },
  weekDay: { padding: '0.125rem' },
  date: { width: '1.625rem', height: '1.625rem', padding: '0.125rem' },
  dayView: { margin: '0.25rem 0 0 0' },
}

/**
 * The date field at control height, the calendar exactly as wide as the field (PrimeVue sets the field's width as its
 * minimum, then pins an inline width from its own content; the important `w-min!` overrides that pin), and the day
 * numbers at the list's small text size.
 */
const CALENDAR_PT = {
  pcInputText: { root: { class: 'h-(--control-h) text-meta' } },
  panel: { class: 'w-min!' },
  day: { class: 'text-meta' },
  tableHeaderCell: { class: 'text-note' },
}
</script>

<template>
  <DatePicker
    v-bind="$attrs"
    :manual-input="false"
    date-format="d M yy"
    show-icon
    icon-display="input"
    :append-to="appendTo"
    fluid
    :dt="CALENDAR_DT"
    :pt="CALENDAR_PT"
  />
</template>
