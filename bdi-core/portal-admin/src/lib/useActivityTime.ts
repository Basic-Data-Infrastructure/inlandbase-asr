import { useI18n } from 'vue-i18n'

import { activityBucket, formatDate } from '@/lib/format'

/**
 * Translates an instant with the design's timestamp rule — relative while
 * recent, absolute date once older — in the active locale. Shared by the
 * dashboard activity feed and the requests table.
 */
export function useActivityTime() {
  const { t, locale } = useI18n()

  return (iso: string | null | undefined): string => {
    if (!iso) return ''
    const bucket = activityBucket(iso, new Date())
    switch (bucket.kind) {
      case 'today':
        return t('time.today')
      case 'yesterday':
        return t('time.yesterday')
      case 'daysAgo':
        return t('time.daysAgo', { days: bucket.days })
      case 'date':
        return formatDate(bucket.iso, locale.value)
    }
  }
}
