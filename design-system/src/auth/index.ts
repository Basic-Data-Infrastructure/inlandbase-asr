/**
 * BFF identity seam (ADR-00027): the SPA never sees a token — it learns who is
 * logged in from GET /api/me and triggers login/logout via full-page
 * navigations that the BFF answers with the OIDC redirects.
 *
 * The X-Requested-With marker matters: the BFF is configured with
 * java-script-auto-redirect=false, so a marked fetch that lost its session
 * gets a plain 401/499 instead of a 302 to Keycloak (which a fetch could not
 * follow cross-origin). It is also what admits every state-changing call:
 * the BFF's CrossSiteRequestFilter refuses a POST/PUT/PATCH/DELETE that has
 * neither the marker nor a configured portal origin, so dropping it breaks
 * every write, not just the session-gone answer.
 */

import { IdentityUnreachableError } from './identityUnreachable'

export { IdentityUnreachableError }

export interface CurrentUser {
  name: string
  email?: string | null
  locale?: string | null
  roles?: string[]
  /** The realm's token endpoint, absent when the BFF has no realm configured. */
  tokenEndpoint?: string | null
}

/**
 * HTTP statuses that mean "this BFF session is gone" for every caller of this
 * seam — the keep-alive heartbeat, fetchCurrentUser's probe, and the
 * data/api transport adapter alike. 401 is the plain rejection; 499 is this
 * BFF's status for a dead, unrefreshable session on a marked fetch (see the
 * module comment above). Single source of truth so the two call sites cannot
 * drift apart — see `auth/__tests__/sessionGoneStatuses.spec.ts` for the
 * membership test that fails if this set shrinks.
 */
export const SESSION_GONE_STATUSES: ReadonlySet<number> = new Set([401, 499])

/** Whether an HTTP status means the BFF session is gone (see SESSION_GONE_STATUSES). */
export function isSessionGone(status: number): boolean {
  return SESSION_GONE_STATUSES.has(status)
}

/**
 * Unauthenticated session marker (204 No Content from /api/me probe — a
 * probe result, not an error status, so it stays its own arm rather than
 * joining SESSION_GONE_STATUSES — plus every status that set means "session
 * gone").
 */
export type AuthState = CurrentUser | 'unauthenticated'

/**
 * Stand-ins for the preview test accounts, so a dev server with no BFF behind it
 * (`VITE_DATA_SOURCE=mock VITE_MOCK_USER=arda npm run dev`) gets past /api/me. Opt-in by name
 * rather than implied by VITE_DATA_SOURCE: `VITE_DATA_SOURCE=mock ./mvnw quarkus:dev` keeps its
 * real login. Only the dev server and the hosted mock build (`vite build --mode mock`, tools/design-preview)
 * honour it; a product build drops it as dead code.
 */
const MOCK_USERS: Record<string, CurrentUser> = {
  anneke: {
    name: 'Anneke Boekeloo-van der Smit',
    email: 'anneke@example.org',
    locale: 'nl',
    roles: ['association-admin'],
  },
  arda: {
    name: 'Arda Yilmaz',
    email: 'arda@example.org',
    locale: 'nl',
    roles: ['default-roles-bdi', 'requestor'],
  },
}

/** The {@link MOCK_USERS} name this build answers as, undefined when a real BFF is behind it. */
function mockUserName(): string | undefined {
  return import.meta.env.DEV || import.meta.env.MODE === 'mock' ? import.meta.env.VITE_MOCK_USER : undefined
}

export async function fetchCurrentUser(): Promise<AuthState> {
  const mockUser = mockUserName()
  if (mockUser) {
    const user = MOCK_USERS[mockUser]
    if (!user) {
      throw new Error(`VITE_MOCK_USER=${mockUser} is not one of: ${Object.keys(MOCK_USERS).join(', ')}`)
    }
    // A copy: the auth store writes the resolved locale onto what it is given.
    return { ...user, roles: [...(user.roles ?? [])] }
  }
  let response: Response
  try {
    response = await fetch('/api/me', {
      credentials: 'same-origin',
      headers: { 'X-Requested-With': 'JavaScript' },
    })
  } catch (error) {
    throw new IdentityUnreachableError(error)
  }
  if (response.status === 204 || isSessionGone(response.status)) return 'unauthenticated'
  if (!response.ok) throw new Error(`GET /api/me failed with ${response.status}`)
  return (await response.json()) as CurrentUser
}

/** Update the user's locale in Keycloak via the asr-service (relayed by BFF). */
export async function updateLocale(locale: string): Promise<void> {
  const response = await fetch('/api/v1/me/locale', {
    method: 'PUT',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'text/plain',
      'X-Requested-With': 'JavaScript',
    },
    body: locale,
  })
  if (!response.ok) throw new Error(`PUT /api/v1/me/locale failed with ${response.status}`)
}

/** How a session refresh ended, as {@link refreshSession} reports it. */
export type SessionRefreshOutcome = 'refreshed' | 'session-gone' | 'failed'

/**
 * Ask the BFF to re-issue the session's tokens, so a fact Keycloak learned
 * after login (an organisation granted since) reaches them without a new login.
 *
 * @apiNote 'refreshed' says only that the session is still alive: the BFF keeps
 * the old tokens when Keycloak refuses the refresh, so the caller judges the
 * outcome by what it reads next. 'session-gone' is a status
 * {@link SESSION_GONE_STATUSES} names; 'failed' is any other answer or none.
 */
export async function refreshSession(): Promise<SessionRefreshOutcome> {
  if (mockUserName()) return 'refreshed'
  try {
    const response = await fetch('/api/session/refresh', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'X-Requested-With': 'JavaScript' },
    })
    if (isSessionGone(response.status)) return 'session-gone'
    return response.ok ? 'refreshed' : 'failed'
  } catch {
    return 'failed'
  }
}

/**
 * Re-enter the code flow with a FULL page load: the BFF redirects that GET to
 * Keycloak and lands back on the requested route. Seam so tests can observe
 * the navigation (jsdom cannot).
 */
export function reauthenticate(path: string): void {
  window.location.assign(path)
}
