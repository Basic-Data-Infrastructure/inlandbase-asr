import type { RouteLocationNormalizedLoaded, RouteLocationRaw } from 'vue-router'

/** The participant screens that also accept no id, and are then filled in with the caller's one participant (D3). */
const BYPASS_ROUTES = ['participant-profile', 'participant-systems'] as const

/** True for a bare participant profile or systems route that is still waiting for its id. */
export function awaitsSoleParticipant(route: Pick<RouteLocationNormalizedLoaded, 'name' | 'params'>): boolean {
  return BYPASS_ROUTES.some((name) => name === route.name) && !route.params.participantId
}

/** Fill a bare participant route with the caller's one participant, when known. */
export function soleParticipantRoute(
  route: Pick<RouteLocationNormalizedLoaded, 'name' | 'params'>,
  soleParticipantId: string | undefined,
): RouteLocationRaw | undefined {
  if (!awaitsSoleParticipant(route) || !soleParticipantId) return undefined
  return { name: route.name as string, params: { participantId: soleParticipantId } }
}