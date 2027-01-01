import { reauthenticate } from './index'
import { APP_ERROR_PATH } from '../router/paths'

/**
 * Recovering a lost session without looping.
 *
 * @apiNote Re-authenticating is a full page load, so a plain in-memory flag
 * cannot see the loop: every turn of it is a fresh JS context. The record of an
 * attempt therefore lives in session storage, which survives the navigation and
 * dies with the tab. A second lost session inside {@link LOOP_WINDOW_MS} of the
 * first means the round trip did not take, and the caller gets the error screen
 * rather than another identical redirect. A successful identity load does not
 * end the window: the BFF can still serve /api/me while every API call is
 * refused, and that case must not loop either.
 */

/** Where the last attempt's timestamp is kept. Session-scoped, so a new tab starts clean. */
const ATTEMPT_KEY = 'asr.sessionRecovery.attemptedAt'

/** Two losses closer together than this are one loop, not two unrelated expiries. */
const LOOP_WINDOW_MS = 30_000

/** A navigation is already leaving this page; further reports have nothing to add. */
let leaving = false

function readAttempt(): number | null {
  try {
    const raw = window.sessionStorage.getItem(ATTEMPT_KEY)
    return raw === null ? null : Number(raw)
  } catch {
    // Storage denied (private mode, blocked cookies). Treat as no attempt: one
    // redirect too many beats refusing to log anybody in.
    return null
  }
}

function writeAttempt(at: number): void {
  try {
    window.sessionStorage.setItem(ATTEMPT_KEY, String(at))
  } catch {
    /* see readAttempt */
  }
}

/** Forget the attempt, so the next loss gets a full one. */
export function sessionRecovered(): void {
  try {
    window.sessionStorage.removeItem(ATTEMPT_KEY)
  } catch {
    /* see readAttempt */
  }
}

/**
 * Re-enter the code flow for a session the BFF reports gone, once per round trip.
 *
 * @apiNote Answering every report unconditionally loops: the re-login navigates
 * to the page the caller is already on, so a session that cannot be restored
 * produces the same 401 and the same navigation without end.
 */
export function reauthenticateOnce(path: string): void {
  if (leaving) return

  const previous = readAttempt()
  const looping = previous !== null && Date.now() - previous < LOOP_WINDOW_MS
  leaving = true

  if (looping) {
    sessionRecovered()
    reauthenticate(APP_ERROR_PATH)
    return
  }
  writeAttempt(Date.now())
  reauthenticate(path)
}

/** Test seam: the state a freshly opened tab would start from. */
export function resetSessionRecovery(): void {
  leaving = false
  sessionRecovered()
}
