import { useI18n } from 'vue-i18n'
import type { AdminOnboardingRequest } from '@/data'
import { isMarkerAlreadyApplied, markerErrorMessage } from '@/lib/markerErrors'
import { isRemindable } from '@/lib/requestFilters'
import { useOnboardingRequestsStore } from '@/stores/onboardingRequests'

/** The single-request reminder action used by the queue and dashboard. Each surface presents its own feedback. */
export function useRequestReminder() {
  const { t, te } = useI18n()
  const requests = useOnboardingRequestsStore()

  function open(
    request: AdminOnboardingRequest,
    confirm: (request: AdminOnboardingRequest) => void,
    missingEmail: (message: string) => void,
  ) {
    if (isRemindable(request)) confirm(request)
    else missingEmail(t('requests.notice.noEmail', { name: request.legalName ?? '' }))
  }

  async function send(
    request: AdminOnboardingRequest,
    success: (message: string) => void,
    failure: (message: string) => void,
  ) {
    if (!request.id) return
    try {
      await requests.sendReminder(request.id)
      success(t('requests.notice.reminderSentTo', { email: request.applicantEmail }))
    } catch (error) {
      failure(markerErrorMessage(t, te, error, 'remind'))
      if (isMarkerAlreadyApplied(error)) await requests.load({ force: true })
    }
  }

  return { open, send }
}
