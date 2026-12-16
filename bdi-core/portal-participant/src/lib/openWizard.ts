import type { Router } from 'vue-router'

import { onboardingDataSource, type IntakeCountry, type OnboardingRequest } from '@/data'

/**
 * Opens the application wizard for a request: the wizard route is the intake
 * descriptor's edit URL for the request's own country, carrying the request id
 * as `?requestId=`. Shared by every screen that leads into the wizard so they
 * cannot disagree about where it lives.
 */
export async function openWizard(
  router: Router,
  request: OnboardingRequest,
  extraQuery: Record<string, string> = {},
): Promise<void> {
  if (!request.id) return
  const country = (request.intakeCountry as IntakeCountry | undefined) ?? 'NL'
  const editUrl = await onboardingDataSource.lookupEditRoute(country)
  await router.push({ path: editUrl, query: { requestId: request.id, ...extraQuery } })
}
