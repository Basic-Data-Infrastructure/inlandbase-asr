<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import DateField from '@/components/DateField.vue'
import FilterGroup from '@/components/filters/FilterGroup.vue'
import FilterOption from '@/components/filters/FilterOption.vue'
import { DATE_PRESETS, isDateRangePreset, isoDay, withPreset, type DatePeriod } from '@/lib/datePeriod'

/**
 * The Period group of a list's Date filter menu: the presets as radios and, for one day or a custom period, a
 * calendar. Every admin list with a Date filter shows this group, so periods are picked the same way everywhere.
 */
const props = defineProps<{
  /** Groups the radios; unique per menu on the page. */
  name: string
}>()
const period = defineModel<DatePeriod>({ required: true })

const { t } = useI18n()

/** The one day, as its calendar holds it: picking a date sets both ends of the period to it. */
const day = computed<Date | null>({
  get: () => (period.value.from ? new Date(`${period.value.from}T00:00`) : null),
  set: (value) => {
    const iso = value ? isoDay(value) : ''
    period.value = { ...period.value, from: iso, to: iso }
  },
})

/** The custom period as the calendar holds it: a start, then an end once a second day is picked. */
const range = computed<(Date | null)[] | null>({
  get: () => {
    const { from, to } = period.value
    if (!from) return null
    return [new Date(`${from}T00:00`), to ? new Date(`${to}T00:00`) : null]
  },
  set: (value) => {
    const [from, to] = value ?? []
    period.value = { ...period.value, from: from ? isoDay(from) : '', to: to ? isoDay(to) : '' }
  },
})

</script>

<template>
  <FilterGroup :title="t('filters.date.periodTitle')">
    <FilterOption
      v-for="preset in DATE_PRESETS"
      :key="preset"
      type="radio"
      :name="props.name"
      :checked="period.preset === preset"
      @change="period = withPreset(period, preset, new Date())"
    >
      {{ t(`filters.date.preset.${preset}`) }}
    </FilterOption>
    <!-- A date field that opens the calendar; it opens inside the menu, so a click in it keeps the menu open.
         One day takes one click; a period takes two. -->
    <div v-if="isDateRangePreset(period.preset)" class="px-2 pb-1 pt-1" data-testid="filter-date-range">
      <DateField
        v-if="period.preset === 'day'"
        v-model="day"
        :max-date="new Date()"
        :aria-label="t('filters.date.preset.day')"
        data-testid="filter-date-day"
      />
      <DateField
        v-else
        v-model="range"
        selection-mode="range"
        :max-date="new Date()"
        :aria-label="t('filters.date.preset.custom')"
        data-testid="filter-date-calendar"
      />
    </div>
  </FilterGroup>
</template>
