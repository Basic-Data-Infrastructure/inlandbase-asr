import type { RouteLocationNormalized, Router } from 'vue-router'

import { soleParticipantRoute } from './participantBypass'

export interface ParticipantRouteContext {
  loaded: boolean
  soleParticipantId?: string
}

/** Install the participant route's synchronous single-participant bypass without loading identity in a guard. */
export function installParticipantPortalAuthGuard(
  router: Router,
  getParticipantContext: () => ParticipantRouteContext,
  errorPath: string,
): void {
  router.beforeEach((to) => {
    try {
      return resolveGuard(to, getParticipantContext)
    } catch (error) {
      console.error('Navigation guard failed', error)
      return to.name === 'app-error' ? true : { path: errorPath }
    }
  })

  router.onError((error) => {
    console.error('Navigation failed', error)
  })
}

function resolveGuard(to: RouteLocationNormalized, getParticipantContext: () => ParticipantRouteContext) {
  if (to.meta.layout !== 'participant') return true
  const participant = getParticipantContext()
  if (!participant.loaded) return true
  return soleParticipantRoute(to, participant.soleParticipantId) ?? true
}