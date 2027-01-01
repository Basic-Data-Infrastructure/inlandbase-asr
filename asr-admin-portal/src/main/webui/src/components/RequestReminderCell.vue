<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { AdminOnboardingRequest } from '@/data'
import { formatDateTime } from '@/lib/format'
import { canGetReminder } from '@/lib/requestFilters'

defineProps<{ request: AdminOnboardingRequest; reminderDays: number | null }>()
defineEmits<{ remind: [] }>()

const { t, locale } = useI18n()

function daysShort(days: number): string {
  if (days <= 0) return daysAgo(days)
  return new Intl.NumberFormat(locale.value, { style: 'unit', unit: 'day', unitDisplay: 'narrow' }).format(days)
}

function daysAgo(days: number): string {
  return new Intl.RelativeTimeFormat(locale.value, { numeric: 'auto' }).format(-Math.max(0, days), 'day')
}
</script>

<template>
  <span role="cell" data-testid="request-reminder" class="flex items-center gap-2">
    <button
      v-if="canGetReminder(request)"
      type="button"
      data-testid="row-remind"
      class="relative z-10 grid size-7 shrink-0 cursor-pointer place-items-center rounded-icon border border-line-strong bg-white text-ink-secondary hover:border-ink-faint hover:bg-canvas hover:text-ink"
      :title="t('requests.rowMenu.remind')"
      :aria-label="t('requests.reminder.sendTo', { name: request.legalName })"
      @click.stop="$emit('remind')"
    >
      <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M12 3a6 6 0 0 0-6 6v4l-2 3h16l-2-3V9a6 6 0 0 0-6-6z" />
        <path d="M10 19a2 2 0 0 0 4 0z" />
      </svg>
    </button>
    <span v-else class="w-7 shrink-0" aria-hidden="true"></span>
    <span
      v-if="request.lastReminderAt && reminderDays !== null"
      class="truncate whitespace-nowrap text-meta text-ink"
      :title="formatDateTime(request.lastReminderAt, locale)"
    ><span aria-hidden="true">{{ daysShort(reminderDays) }}</span><span class="sr-only">{{ daysAgo(reminderDays) }}</span></span>
  </span>
</template>
