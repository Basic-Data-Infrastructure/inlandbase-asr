import { fetchCurrentUser, type AuthState } from '../auth'
import { reauthenticateOnce } from '../auth/sessionRecovery'

/**
 * The subset of EventTarget the keep-alive needs to detect activity.
 * Injectable so a test can drive it without a real DOM.
 */
export interface InteractionSource {
  addEventListener(type: string, listener: () => void): void
  removeEventListener(type: string, listener: () => void): void
}

/** Events that count as "the user is here" — deliberately not `mousemove`, which fires on an idle tab too easily via OS-level jitter. */
const DEFAULT_INTERACTION_EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart']

/** Default cadence: frequent enough to keep a token from expiring between pings, cheap enough to not matter when it fires. */
const DEFAULT_INTERVAL_MS = 60_000

export interface SessionKeepAliveDeps {
  /** How often the tick runs. */
  intervalMs?: number
  /** The BFF identity call each tick makes when gated open. Defaults to the real `/api/me` seam. */
  ping?: () => Promise<AuthState>
  /** Injectable timer, so a test can drive ticks without real time passing. */
  setIntervalFn?: (handler: () => void, timeoutMs: number) => number
  clearIntervalFn?: (handle: number) => void
  /** Injectable interaction source, so a test can simulate activity without a real DOM. */
  interactionSource?: InteractionSource
  interactionEvents?: string[]
  /** Where a lost session re-enters the code flow. Defaults to the loop-guarded recovery seam. */
  recover?: (path: string) => void
  /** The path a recovery redirect should return to. */
  currentPath?: () => string
}

export interface SessionKeepAlive {
  start(): void
  stop(): void
}

/**
 * Keeps the Keycloak SSO session sliding for an ACTIVE user by pinging
 * `/api/me` on a timer — but only when the timer catches real interaction
 * since the previous tick. Skipping the ping on an idle tick is the whole
 * point: `/api/me` runs the BFF's OIDC mechanism, so an unconditional ping
 * would refresh the token — and therefore extend Keycloak's session — for a
 * tab nobody is using.
 *
 * Ownership is split deliberately narrow: this composable only decides WHEN to
 * ping and routes a lost session through the existing loop-guarded recovery
 * seam. It never reads or writes the auth store — a transient ping failure
 * (network blip, a 401 that the guard swallows into a redirect) must not flip
 * a live session to unauthenticated, and a successful ping is not an identity
 * reload.
 */
export function useSessionKeepAlive(deps: SessionKeepAliveDeps = {}): SessionKeepAlive {
  const {
    intervalMs = DEFAULT_INTERVAL_MS,
    ping = fetchCurrentUser,
    setIntervalFn = (handler, timeoutMs) => window.setInterval(handler, timeoutMs),
    clearIntervalFn = (handle) => window.clearInterval(handle),
    interactionSource = window,
    interactionEvents = DEFAULT_INTERACTION_EVENTS,
    recover = reauthenticateOnce,
    currentPath = () => window.location.pathname,
  } = deps

  let interacted = false
  let timerHandle: number | null = null

  function markInteracted(): void {
    interacted = true
  }

  async function tick(): Promise<void> {
    // Reset before the await: interaction happening WHILE this tick's ping is
    // in flight belongs to the NEXT tick, not this one, but there must be no
    // window in which interaction is missed because it hasn't been cleared yet.
    if (!interacted) return
    interacted = false

    try {
      const state = await ping()
      if (state === 'unauthenticated') {
        recover(currentPath())
      }
    } catch {
      // A transient failure (offline, a flaky proxy, a 5xx) says nothing about
      // the session itself, so it is left for the next tick, or for the next
      // real request the user makes, to resolve — this catch never touches
      // the auth store or the recovery seam.
      //
      // ping() reports 'unauthenticated' for 204, 401 and 499 alike (see
      // fetchCurrentUser), so a dead session — including the 499 this BFF
      // returns to a marked fetch whose session is gone and unrefreshable —
      // reaches the recovery seam above via the `if` branch, not this catch.
    }
  }

  function start(): void {
    if (timerHandle !== null) return
    for (const type of interactionEvents) {
      interactionSource.addEventListener(type, markInteracted)
    }
    timerHandle = setIntervalFn(() => {
      void tick()
    }, intervalMs)
  }

  function stop(): void {
    for (const type of interactionEvents) {
      interactionSource.removeEventListener(type, markInteracted)
    }
    if (timerHandle !== null) {
      clearIntervalFn(timerHandle)
      timerHandle = null
    }
  }

  return { start, stop }
}
