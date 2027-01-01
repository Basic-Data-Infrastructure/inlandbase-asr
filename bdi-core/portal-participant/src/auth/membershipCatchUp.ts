import { readonly, ref } from 'vue'
import type { RouteRecordName } from 'vue-router'

import { refreshSession } from '@/auth'
import { useMyRequestsStore } from '@/stores/myRequests'
import { useParticipantsStore } from '@/stores/participants'

/**
 * Bringing an organisation granted after login into the session.
 *
 * @apiNote Approval makes the applicant a member of the new organisation in
 * Keycloak, but the session's token was issued before that and names no
 * organisation, so the participant list reads empty. The BFF's refresh re-issues
 * the token, and Keycloak names the new organisation in it.
 *
 * Each approved request is tried once per tab: a refresh that still names no
 * organisation (a caller in several, who must pick one at login) would only fail
 * the same way on every later page load. The record lives in session storage
 * because a page load is exactly when this runs again.
 */

/** The approved request ids this tab has already refreshed the session for. */
const ATTEMPTED_KEY = 'asr.membershipCatchUp.attempted'

/** The catch-up in progress, so the landing and the shell share one refresh. */
let inFlight: Promise<boolean> | undefined

function readAttempted(): string[] {
  try {
    return JSON.parse(window.sessionStorage.getItem(ATTEMPTED_KEY) ?? '[]') as string[]
  } catch {
    return []
  }
}

function writeAttempted(ids: string[]): void {
  try {
    window.sessionStorage.setItem(ATTEMPTED_KEY, JSON.stringify(ids))
  } catch {
    // Storage denied: the next page load refreshes once more, which is harmless.
  }
}

const missing = ref(false)

/**
 * True when one of the caller's requests is approved but the session names no
 * participant even after a refresh: only a new login can bring it in.
 */
export const approvalMissingFromSession = readonly(missing)

async function catchUp(): Promise<boolean> {
  const participants = useParticipantsStore()
  const requests = useMyRequestsStore()
  await Promise.all([participants.ensureLoaded(), requests.load()])
  const approved = requests.requests
    .filter((request) => request.status === 'Approved')
    .map((request) => request.id)
    .filter((id): id is string => id !== undefined)
  if (approved.length === 0 || participants.summaries.length > 0) {
    missing.value = false
    return false
  }

  const attempted = readAttempted()
  const pending = approved.filter((id) => !attempted.includes(id))
  if (pending.length === 0) {
    missing.value = true
    return false
  }

  writeAttempted([...attempted, ...pending])
  if ((await refreshSession()) !== 'refreshed') {
    // Nothing was tried, so the next page load tries again. A gone session is
    // the data layer's to recover, and an unreachable BFF is no reason to ask
    // for a new login.
    writeAttempted(attempted)
    missing.value = false
    return false
  }
  await participants.reload()
  missing.value = participants.summaries.length === 0
  return !missing.value
}

/** The request screens a caught-up caller is moved off; the wizard keeps them, so no application in progress is lost. */
const LEFT_FOR_PARTICIPANT: ReadonlySet<RouteRecordName> = new Set(['my-requests', 'my-request-details'])

/** Whether a caller on `routeName` is moved to the participant landing once caught up. */
export function leavesForParticipant(routeName: RouteRecordName | null | undefined): boolean {
  return routeName != null && LEFT_FOR_PARTICIPANT.has(routeName)
}

/**
 * Refreshes the session when the caller holds no participant but one of their
 * requests was approved, and reloads the participant list.
 *
 * @returns whether the caller holds a participant now and did not before.
 */
export function catchUpApprovedMembership(): Promise<boolean> {
  inFlight ??= catchUp().finally(() => {
    inFlight = undefined
  })
  return inFlight
}
