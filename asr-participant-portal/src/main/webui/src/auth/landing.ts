import { reauthenticate } from '@/auth'
import { catchUpApprovedMembership } from '@basic-data-infrastructure/participant-portal/auth/membershipCatchUp.ts'
import { reauthenticateOnce } from '@/auth/sessionRecovery'
import { isTerminal } from '@/lib/requestQueue'
import { useAuthStore } from '@/stores/auth'
import { useMyRequestsStore } from '@/stores/myRequests'
import { useParticipantsStore } from '@/stores/participants'

/**
 * The route that resolves the landing after the IdP round-trip. The service
 * names the same route `OnboardingRoutes.POST_LOGIN_DISPATCH_PATH`, where the
 * approved mail links to it.
 */
export const POST_LOGIN_DISPATCH_PATH = '/home'

/** Everything the landing decision is made from — nothing else. */
export interface LandingInput {
  /** The ids of the caller's non-terminal onboarding requests, in list order. */
  openRequestIds: string[]
  participantCount: number
}

/** Where a participant holder lands, the landing the session catch-up also moves a caller to. */
export const PARTICIPANT_LANDING = '/participant'

/**
 * Where a signed-in caller belongs. No login entry point hardcodes a target:
 * which space a person belongs in is a property of what they hold, and only the
 * post-authentication identity knows that. Administrators are not routed here:
 * they sign in to the admin portal, against another realm (ADR-00033).
 *
 * Ordered most-specific first:
 *   - a participant holder lands on their participant (the guard fills in the
 *     sole id);
 *   - a caller with exactly one running request lands ON that request, so a
 *     one-row list never stands between them and the only thing in it;
 *   - everyone else lands on the request list, which also explains an empty one.
 */
export function resolveLandingPath({ openRequestIds, participantCount }: LandingInput): string {
  if (participantCount >= 1) return PARTICIPANT_LANDING
  if (openRequestIds.length === 1) return `/my-requests/${openRequestIds[0]}`
  return '/my-requests'
}

/**
 * The landing for the caller the stores currently describe. Loads what it needs
 * first: both stores are load-once, so a caller who already navigated pays
 * nothing. A caller approved since login has their session caught up first, so
 * they land on the participant the approval created.
 */
export async function resolveLandingForCurrentUser(): Promise<string> {
  const participants = useParticipantsStore()
  const requests = useMyRequestsStore()
  await Promise.all([participants.ensureLoaded(), requests.load()])
  await catchUpApprovedMembership()
  return resolveLandingPath({
    openRequestIds: requests.requests
      .filter((request) => !isTerminal(request))
      .map((request) => request.id)
      .filter((id): id is string => id !== undefined),
    participantCount: participants.summaries.length,
  })
}

/**
 * The post-login dispatch decision, for the dispatch route's COMPONENT to run.
 *
 * @apiNote This deliberately does not live in a router guard. `beforeEach` is
 * awaited before the navigation resolves, and on a first page load there is no
 * current route to keep on screen — so every millisecond a guard spends here is
 * a literally blank document, and a first page load is the only way
 * {@link POST_LOGIN_DISPATCH_PATH} is ever reached. Run from the mounted
 * component instead, the signing-in screen is already painted while these
 * round-trips are in flight.
 *
 * @returns where to send the caller, or `null` when there is no identity to
 * route on — a full-page re-login is already on its way, and the caller stays
 * on the signing-in screen until it lands.
 */
export async function resolvePostLoginDestination(): Promise<string | null> {
  const auth = useAuthStore()
  await auth.ensureLoaded()
  if (auth.status === 'unauthenticated') {
    reauthenticateOnce(POST_LOGIN_DISPATCH_PATH)
    return null
  }
  return await resolveLandingForCurrentUser()
}

/**
 * What every "log in" entry point does. An anonymous visitor cannot be routed
 * role-aware — nothing about them is known yet — so they are sent through the
 * dispatch route, which resolves the landing once the IdP has answered. A
 * caller who is already signed in skips that hop and goes straight there.
 */
export async function landAfterLogin(): Promise<void> {
  const auth = useAuthStore()
  await auth.ensureLoaded()
  if (auth.status !== 'authenticated') {
    reauthenticate(POST_LOGIN_DISPATCH_PATH)
    return
  }
  reauthenticate(await resolveLandingForCurrentUser())
}
