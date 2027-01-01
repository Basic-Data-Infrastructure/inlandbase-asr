import type { MockScenarios, PortalRoute, Scenario } from './scenario'

/**
 * The toolbar and the portal share one window, with no frame, so a browser's annotate mode (which cannot reach into an
 * iframe) can point at the portal. They talk through `postMessage` to that window and `sessionStorage`.
 */

const SOURCE = 'asr-mock-toolbar'
const SCENARIO_KEY = 'asr.mockToolbar.scenario'

/** How long after a click the portal is read again, so the write that click made has landed. */
const SETTLE_MS = 400

/** The part of the portal's router the bridge reads; portal-shared does not resolve `vue-router` itself. */
export interface PortalRouter {
  readonly currentRoute: {
    readonly value: PortalRoute & { readonly fullPath: string; readonly name?: string | symbol | null }
  }
  /** What a path opens, without going there. */
  resolve(to: string): PortalRoute & { readonly name?: string | symbol | null }
  afterEach(guard: () => void): unknown
  isReady(): Promise<unknown>
  /** Opens a pinned comment's page from the design feedback list. */
  push(to: string): Promise<unknown>
}

/** What the portal tells the toolbar. */
export type PortalMessage<S> =
  | { readonly source: typeof SOURCE; readonly type: 'location'; readonly path: string; readonly routeName: string; readonly snapshot: S }
  | { readonly source: typeof SOURCE; readonly type: 'toggle-toolbar' }

/** The scenario the next portal load seeds, or undefined to keep the mock's own defaults. */
export function readScenario(): Scenario | undefined {
  const stored = sessionStorage.getItem(SCENARIO_KEY)
  return stored ? (JSON.parse(stored) as Scenario) : undefined
}

export function writeScenario(scenario: Scenario): void {
  sessionStorage.setItem(SCENARIO_KEY, JSON.stringify(scenario))
}

/** Narrows a window message to one the portal sent the toolbar. */
export function isPortalMessage<S>(event: MessageEvent): event is MessageEvent<PortalMessage<S>> {
  return event.origin === window.location.origin && event.data?.source === SOURCE
}

/** The toolbar's show/hide shortcut, `ctrl + .` (or `cmd + .`). */
export function isToggleShortcut(event: KeyboardEvent): boolean {
  return (event.ctrlKey || event.metaKey) && event.key === '.'
}

/** A scenario or view the docked toolbar picks is a full page load. Kept on one object so a spec can watch it: jsdom cannot navigate. */
export const navigation = {
  assign(url: string): void {
    window.location.assign(url)
  },
}

/**
 * Reports the portal's route and live data to the toolbar after every navigation and every click. In a frame it
 * forwards the show/hide shortcut, because a key press inside the iframe never reaches the toolbar's window; docked,
 * the toolbar hears it itself.
 */
export function installPortalBridge<S>(router: PortalRouter, scenarios: MockScenarios<S>): void {
  const post = (message: PortalMessage<S>) => window.parent.postMessage(message, window.location.origin)
  const inFrame = window.parent !== window

  const report = async () => {
    const route = router.currentRoute.value
    const snapshot = await scenarios.snapshot({ params: route.params, query: route.query })
    post({ source: SOURCE, type: 'location', path: route.fullPath, routeName: String(route.name ?? ''), snapshot })
  }

  let settling: ReturnType<typeof setTimeout> | undefined
  const reportOnceSettled = () => {
    clearTimeout(settling)
    settling = setTimeout(() => void report(), SETTLE_MS)
  }

  // The first navigation may finish before this runs, so it is reported once the router is ready, not by afterEach.
  void router.isReady().then(report)
  router.afterEach(() => void report())
  document.addEventListener('pointerup', reportOnceSettled)
  document.addEventListener('keydown', (event) => {
    if (isToggleShortcut(event)) {
      if (inFrame) post({ source: SOURCE, type: 'toggle-toolbar' })
    }
    else if (event.key === 'Enter') reportOnceSettled()
  })
}
