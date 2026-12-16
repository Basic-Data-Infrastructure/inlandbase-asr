/**
 * The period a list's Date filter narrows to, shared by every admin list with a filter bar.
 * It is any time, the last 7 or 30 days, one day, or a period of the admin's own.
 * Days are local calendar days as `yyyy-mm-dd`.
 */

/** `day` is one date, `custom` a period; both keep their dates in `from` and `to`. */
export const DATE_PRESETS = ['all', 'last7', 'last30', 'day', 'custom'] as const
/** A preset the Date filter offers. */
export type DatePreset = (typeof DATE_PRESETS)[number]

/** The presets that keep their own dates in `from` and `to`. */
export const isDateRangePreset = (preset: DatePreset): preset is 'day' | 'custom' => preset === 'day' || preset === 'custom'

/** A Date filter's setting: a preset, plus its own dates when the preset is a day or a custom period. */
export interface DatePeriod {
  preset: DatePreset
  /** `yyyy-mm-dd`, inclusive; empty when open-ended. */
  from: string
  to: string
}

/** No period: every date passes. Copy it before changing it. */
export const ANY_TIME: Readonly<DatePeriod> = { preset: 'all', from: '', to: '' }

/** How many days back each rolling preset reaches. */
const ROLLING_DAYS = { last7: 7, last30: 30 } as const

/** Returns the local calendar day of an ISO instant, as `yyyy-mm-dd`. */
export function localDay(iso: string): string {
  const d = new Date(iso)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Returns a date as `yyyy-mm-dd`, the date inputs' value. */
export function isoDay(date: Date): string {
  return localDay(date.toISOString())
}

/** Returns whether a period narrows anything; a range with neither end set does not. */
export function periodOn(period: DatePeriod): boolean {
  if (isDateRangePreset(period.preset)) return period.from !== '' || period.to !== ''
  return period.preset !== 'all'
}

/**
 * Returns whether an instant falls in the period.
 *
 * @implNote It counts whole calendar days, like the range presets: "last 7 days" runs from the start of the day 7 days
 * ago.
 */
export function inPeriod(iso: string, period: DatePeriod, now: Date): boolean {
  const day = localDay(iso)
  if (period.preset === 'all') return true
  if (isDateRangePreset(period.preset)) return (!period.from || day >= period.from) && (!period.to || day <= period.to)
  const first = new Date(now)
  first.setDate(first.getDate() - ROLLING_DAYS[period.preset])
  return day >= isoDay(first)
}

/**
 * Returns the period after the admin picks a preset.
 *
 * @implNote One day starts on today, or the day already chosen. A custom period starts on the last week, so the
 * calendar opens on something.
 */
export function withPreset(period: DatePeriod, preset: DatePreset, today: Date): DatePeriod {
  if (preset === 'day') {
    const day = period.from || isoDay(today)
    return { preset, from: day, to: day }
  }
  if (preset === 'custom' && !period.from && !period.to) {
    const weekAgo = new Date(today)
    weekAgo.setDate(weekAgo.getDate() - 7)
    return { preset, from: isoDay(weekAgo), to: isoDay(today) }
  }
  return { ...period, preset }
}
