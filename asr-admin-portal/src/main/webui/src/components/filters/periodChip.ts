import type { DatePeriod } from '@/lib/datePeriod'

type Translate = (key: string, values?: Record<string, unknown>) => string

/** Returns a day as a chip writes it: "5 Nov". */
function niceDay(day: string, locale: string): string {
  return new Date(`${day}T00:00`).toLocaleDateString(locale, { day: 'numeric', month: 'short' })
}

/** Returns a Date filter's period as its chip writes it: "last 7 days", "5 Nov", "5 Nov – now". */
export function periodChipText(period: DatePeriod, t: Translate, locale: string): string {
  const open = t('filters.chip.dateOpen')
  if (period.preset === 'day') return period.from ? niceDay(period.from, locale) : open
  if (period.preset === 'last7' || period.preset === 'last30') return t(`filters.chip.datePreset.${period.preset}`)
  if (period.from && period.from === period.to) return niceDay(period.from, locale)
  return t('filters.chip.dateRange', {
    from: period.from ? niceDay(period.from, locale) : open,
    to: period.to ? niceDay(period.to, locale) : t('filters.date.now'),
  })
}
