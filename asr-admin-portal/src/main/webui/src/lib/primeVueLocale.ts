import { watch, type App } from 'vue'

import { i18n } from '@/i18n'

const CALENDAR_LABELS = ['chooseDate', 'chooseMonth', 'chooseYear', 'prevMonth', 'nextMonth', 'prevYear', 'nextYear', 'prevDecade', 'nextDecade'] as const

/**
 * PrimeVue's calendar names its months and days, and labels its buttons, in the portal's language. Its locale is one
 * app-wide setting, so the app sets it once here, not each screen that shows a calendar.
 */
export function followLocaleInPrimeVue(app: App): () => void {
  const apply = (code: string) => {
    const names = (length: 'long' | 'short' | 'narrow', count: number, make: (i: number) => Date, part: 'month' | 'weekday') =>
      Array.from({ length: count }, (_, i) => make(i).toLocaleDateString(code, { [part]: length }))
    const month = (i: number) => new Date(2026, i, 1)
    const weekday = (i: number) => new Date(2026, 1, 1 + i) // 1 Feb 2026 is a Sunday
    Object.assign(app.config.globalProperties.$primevue.config.locale ?? {}, {
      firstDayOfWeek: 1,
      monthNames: names('long', 12, month, 'month'),
      monthNamesShort: names('short', 12, month, 'month'),
      dayNames: names('long', 7, weekday, 'weekday'),
      dayNamesShort: names('short', 7, weekday, 'weekday'),
      dayNamesMin: names('narrow', 7, weekday, 'weekday'),
      ...Object.fromEntries(CALENDAR_LABELS.map((key) => [key, i18n.global.t(`calendar.${key}`)])),
    })
  }
  return watch(() => i18n.global.locale.value, apply, { immediate: true })
}
