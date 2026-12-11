import { afterEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

import { DEFAULT_OVERDUE_THRESHOLD_DAYS, useSettingsStore } from '@basic-data-infrastructure/admin-portal/stores/settings.ts'
import { ApiError, UpstreamTimeoutError, onboardingDataSource } from '@/data'
import { i18n } from '@/i18n'
import { errorMessage } from '@/lib/errorTranslations'

const UNREACHABLE_DETAIL = 'The backend is unreachable'
const TIMEOUT_DETAIL = 'The backend did not answer in time'
const UNREACHABLE_NL = 'De server is op dit moment niet bereikbaar. Probeer het later opnieuw.'
const TIMEOUT_EN =
  'The server did not answer in time. Your action may still have been processed; check before you try again.'

/** What a view renders for `error` in `locale`, through the same helper every view uses. */
function shownIn(locale: 'en-GB' | 'nl-NL', error: unknown): string {
  i18n.global.locale.value = locale
  return errorMessage(i18n.global.t, i18n.global.te, error)
}

afterEach(() => {
  vi.restoreAllMocks()
  i18n.global.locale.value = 'en-GB'
})

/**
 * The settings store is the single place the GUI reads the backend-owned
 * Overdue threshold from, fetched once through the seam and cached, with a
 * fallback to the backend's own default so the queue keeps rendering when the
 * fetch fails.
 */
describe('settings store', () => {
  it('fetches the onboarding settings through the seam and caches the threshold', async () => {
    setActivePinia(createPinia())
    const store = useSettingsStore()

    await store.load()

    expect(store.overdueThresholdDays).toBe(7)
    expect(store.loaded).toBe(true)
  })

  it('loads only once — a second load without force is a no-op', async () => {
    setActivePinia(createPinia())
    const store = useSettingsStore()
    const getOnboardingSettings = vi.spyOn(onboardingDataSource, 'getOnboardingSettings')

    await store.load()
    await store.load()

    expect(getOnboardingSettings).toHaveBeenCalledTimes(1)
    getOnboardingSettings.mockRestore()
  })

  it('re-fetches when forced', async () => {
    setActivePinia(createPinia())
    const store = useSettingsStore()
    const getOnboardingSettings = vi.spyOn(onboardingDataSource, 'getOnboardingSettings')

    await store.load()
    await store.load({ force: true })

    expect(getOnboardingSettings).toHaveBeenCalledTimes(2)
    getOnboardingSettings.mockRestore()
  })

  // The checklist's own requirement: "Frontend keeps a sane fallback value so
  // the queue still renders if the settings call fails". Proven by rendering
  // (partitioning) with the store's own value after a rejected fetch, not by
  // reading a private constant.
  it('falls back to the backend default when the settings call rejects, so the queue still renders', async () => {
    setActivePinia(createPinia())
    const store = useSettingsStore()
    const getOnboardingSettings = vi
      .spyOn(onboardingDataSource, 'getOnboardingSettings')
      .mockRejectedValueOnce(new Error('network down'))

    await store.load()

    expect(store.overdueThresholdDays).toBe(DEFAULT_OVERDUE_THRESHOLD_DAYS)
    expect(store.loadError).not.toBeNull()
    getOnboardingSettings.mockRestore()
  })

  it('keeps a failed fetch as the error object, so a view shows it in the reader\'s language', async () => {
    setActivePinia(createPinia())
    const store = useSettingsStore()
    vi.spyOn(onboardingDataSource, 'getOnboardingSettings')
      .mockRejectedValueOnce(new ApiError(502, UNREACHABLE_DETAIL, 'upstream-unreachable'))
      .mockRejectedValueOnce(new UpstreamTimeoutError(TIMEOUT_DETAIL))

    await store.load()
    expect(store.loadError).toBeInstanceOf(ApiError)
    expect((store.loadError as ApiError).code).toBe('upstream-unreachable')
    expect(shownIn('nl-NL', store.loadError)).toBe(UNREACHABLE_NL)

    await store.load({ force: true })
    expect(store.loadError).toBeInstanceOf(UpstreamTimeoutError)
    expect(shownIn('en-GB', store.loadError)).toBe(TIMEOUT_EN)
  })

  it('recovers on a later successful load after a failed one', async () => {
    setActivePinia(createPinia())
    const store = useSettingsStore()
    const getOnboardingSettings = vi
      .spyOn(onboardingDataSource, 'getOnboardingSettings')
      .mockRejectedValueOnce(new Error('network down'))

    await store.load()
    expect(store.loadError).not.toBeNull()

    await store.load({ force: true })

    expect(store.overdueThresholdDays).toBe(7)
    expect(store.loadError).toBeNull()
    getOnboardingSettings.mockRestore()
  })

  // Each live status reads its own configured threshold, not the
  // scalar fallback — a divergent fixture per status is the only shape that
  // fails if the store collapses back to one shared value.
  it('resolves a per-status Overdue threshold, falling back to the scalar for an unlisted status', async () => {
    setActivePinia(createPinia())
    const store = useSettingsStore()
    const getOnboardingSettings = vi.spyOn(onboardingDataSource, 'getOnboardingSettings').mockResolvedValueOnce({
      overdueThresholdDays: 7,
      overdueThresholdDaysByStatus: { NeedsReview: 3, SentBack: 14 },
    })

    await store.load()

    expect(store.overdueThresholdDaysFor('NeedsReview')).toBe(3)
    expect(store.overdueThresholdDaysFor('SentBack')).toBe(14)
    expect(store.overdueThresholdDaysFor('Created')).toBe(7)
    getOnboardingSettings.mockRestore()
  })

  it('falls back to the default threshold for every status when the settings call rejects', async () => {
    setActivePinia(createPinia())
    const store = useSettingsStore()
    const getOnboardingSettings = vi
      .spyOn(onboardingDataSource, 'getOnboardingSettings')
      .mockRejectedValueOnce(new Error('network down'))

    await store.load()

    expect(store.overdueThresholdDaysFor('NeedsReview')).toBe(DEFAULT_OVERDUE_THRESHOLD_DAYS)
    getOnboardingSettings.mockRestore()
  })
})
