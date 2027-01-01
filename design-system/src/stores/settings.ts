import { ref } from 'vue'
import { defineStore } from 'pinia'

import { SessionExpiredError, onboardingDataSource } from '@/data'

import { DEFAULT_OVERDUE_THRESHOLD_DAYS } from '@/lib/overdueThreshold'

export { DEFAULT_OVERDUE_THRESHOLD_DAYS }

/**
 * The onboarding lifecycle's backend-owned global settings (COMP-580),
 * fetched once through the seam and cached — the frontend counterpart of
 * `OnboardingLifecycleConfig` on asr-service. Every screen that needs the
 * Overdue threshold reads it from here instead of a frontend constant, so it
 * always agrees with the backend (and, once COMP-415 lands, with the
 * reminder-mail trigger reading the same config).
 *
 * COMP-527: each live status ages against its own threshold rather than one
 * shared constant. `overdueThresholdDays` stays as the scalar fallback (also
 * what a status with no entry in `overdueThresholdDaysByStatus` falls back
 * to); `overdueThresholdDaysFor(status)` is what call sites should read.
 */
export const useSettingsStore = defineStore('settings', () => {
  const overdueThresholdDays = ref(DEFAULT_OVERDUE_THRESHOLD_DAYS)
  const overdueThresholdDaysByStatus = ref<Record<string, number>>({})
  const loaded = ref(false)
  /** Why the last fetch failed, as the caught error itself; a view translates it through `errorMessage`. */
  const loadError = ref<unknown>(null)
  // COMP-580: `load()` is now called both by call sites that need the
  // settings directly (RequestsListView, RequestDetailsView) and, via
  // `onboardingRequests.load()`, by every screen that only needs the queue
  // counts. Two such calls racing before either awaits would each pass the
  // `loaded.value` guard and both hit the seam — this in-flight promise
  // makes concurrent callers share the one fetch instead.
  let inFlight: Promise<void> | null = null

  /** The Overdue threshold `status` should age against — its own entry, or the scalar fallback if it has none. */
  function overdueThresholdDaysFor(status: string | undefined): number {
    if (status === undefined) return overdueThresholdDays.value
    return overdueThresholdDaysByStatus.value[status] ?? overdueThresholdDays.value
  }

  async function load(options?: { force?: boolean }) {
    if (loaded.value && !options?.force) return
    if (inFlight) return inFlight
    inFlight = (async () => {
      loadError.value = null
      try {
        const settings = await onboardingDataSource.getOnboardingSettings()
        overdueThresholdDays.value = settings.overdueThresholdDays ?? DEFAULT_OVERDUE_THRESHOLD_DAYS
        overdueThresholdDaysByStatus.value = settings.overdueThresholdDaysByStatus ?? {}
        loaded.value = true
      } catch (error) {
        // A lost session already triggered the full-page re-login; anything
        // else falls back to the default above so the queue still renders.
        if (error instanceof SessionExpiredError) return
        loadError.value = error
        overdueThresholdDays.value = DEFAULT_OVERDUE_THRESHOLD_DAYS
        overdueThresholdDaysByStatus.value = {}
      } finally {
        inFlight = null
      }
    })()
    return inFlight
  }

  return {
    overdueThresholdDays,
    overdueThresholdDaysByStatus,
    overdueThresholdDaysFor,
    loaded,
    loadError,
    load,
  }
})
