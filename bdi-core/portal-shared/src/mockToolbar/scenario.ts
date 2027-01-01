/**
 * The mock toolbar's model: which phases, pages and states a portal offers, and how a selection is derived back
 * from what the portal is showing. Page and state names are the join keys between design and code. A page's label is
 * its screen name, read from the route table (`screens.ts`, `portal-shared/design/DESIGN.md` § Names).
 */

/** One named state of a page: how to set it up, and how to recognise it. */
export interface MockState<S> {
  readonly id: string
  readonly label: string
  /** Opens the page on this path rather than the page's own, e.g. the details of one particular request. */
  readonly path?: string
  readonly seed?: () => Promise<void> | void
  readonly holds: (snapshot: S) => boolean
}

/** One screen the toolbar can open, with the route names that count as being on it. */
export interface MockPage<S> {
  readonly id: string
  readonly label: string
  readonly path: string
  readonly routeNames: readonly string[]
  /** Distinguishes pages sharing a route, independently of their currently named states. */
  readonly holds?: (snapshot: S) => boolean
  readonly states: readonly MockState<S>[]
}

/** Where the signed-in user is in their life with the register, e.g. applicant or suspended participant. */
export interface MockPhase<S> {
  readonly id: string
  readonly label: string
  /** A PrimeIcons class, e.g. `pi-building`. */
  readonly icon: string
  readonly seed: () => Promise<void> | void
  readonly holds: (snapshot: S) => boolean
  readonly pages: readonly MockPage<S>[]
}

/** Everything a portal hands the toolbar. */
export interface MockScenarios<S> {
  readonly phases: readonly MockPhase<S>[]
  /** Resets the mock data, before any phase or state seeds it. */
  readonly reset: () => void
  /** The facts the phase and state predicates read, from the portal's live mock data and the route on screen. */
  readonly snapshot: (route: PortalRoute) => Promise<S>
}

/** The part of the route on screen a snapshot may read, e.g. which request a details page shows. */
export interface PortalRoute {
  readonly params: Readonly<Record<string, string | readonly string[]>>
  /** E.g. which tab a screen shows, where the tab lives in the query rather than the path. */
  readonly query?: Readonly<Record<string, string | null | readonly (string | null)[]>>
}

/** A phase, page and state picked in the toolbar: what gets seeded. */
export interface Scenario {
  readonly phase: string
  readonly page: string
  readonly state: string
}

/** What the toolbar shows as selected; a part is absent when nothing matches it. */
export interface Selection {
  readonly phase?: string
  readonly page?: string
  readonly state?: string
}

/** The scenario a phase opens on: its first page in that page's first state. */
export function scenarioForPhase<S>(scenarios: MockScenarios<S>, phaseId: string): Scenario {
  const phase = findPhase(scenarios, phaseId)
  return scenarioForPage(scenarios, phase.id, phase.pages[0]!.id)
}

/** The scenario a page opens on: its first state, so nothing of the previous page carries over. */
export function scenarioForPage<S>(scenarios: MockScenarios<S>, phaseId: string, pageId: string): Scenario {
  const page = findPage(findPhase(scenarios, phaseId), pageId)
  return { phase: phaseId, page: page.id, state: page.states[0]!.id }
}

/** The path a scenario opens the portal on. */
export function pathOf<S>(scenarios: MockScenarios<S>, scenario: Scenario): string {
  const page = findPage(findPhase(scenarios, scenario.phase), scenario.page)
  return page.states.find((state) => state.id === scenario.state)?.path ?? page.path
}

/** The first scenario that opens on this path, its query parameters in any order. */
export function scenarioAt<S>(scenarios: MockScenarios<S>, path: string): Scenario | undefined {
  const wanted = normalised(path)
  for (const phase of scenarios.phases) {
    for (const page of phase.pages) {
      const state = page.states.find((candidate) => normalised(candidate.path ?? page.path) === wanted)
      if (state) return { phase: phase.id, page: page.id, state: state.id }
    }
  }
  return undefined
}

function normalised(path: string): string {
  const url = new URL(path, 'http://mock')
  url.searchParams.sort()
  return url.pathname + url.search
}

/** Resets the mock data, then seeds the scenario's phase and then its state. */
export async function seedScenario<S>(scenarios: MockScenarios<S>, scenario: Scenario): Promise<void> {
  const phase = findPhase(scenarios, scenario.phase)
  const page = findPage(phase, scenario.page)
  const state = page.states.find((candidate) => candidate.id === scenario.state)
  if (!state) throw new Error(`Mock toolbar: page ${page.id} has no state ${scenario.state}`)
  scenarios.reset()
  await phase.seed()
  await state.seed?.()
}

/**
 * The selection the portal is showing, read from its route and its live data rather than from what was last
 * picked. This keeps the toolbar truthful after the designer clicks around.
 */
export function deriveSelection<S>(scenarios: MockScenarios<S>, routeName: string, snapshot: S): Selection {
  const matchesRoute = (page: MockPage<S>) =>
    page.routeNames.includes(routeName) && (page.holds?.(snapshot) ?? true)
  // Public pages and a signed-in phase can both hold. Prefer the phase containing the current page.
  const holding = scenarios.phases.filter((candidate) => candidate.holds(snapshot))
  const phase = holding.find((candidate) => candidate.pages.some(matchesRoute)) ?? holding[0]
  // Country variants can share a route. Prefer the matching page with a state that holds.
  const onRoute = phase?.pages.filter(matchesRoute) ?? []
  const page = onRoute.find((candidate) => candidate.states.some((state) => state.holds(snapshot))) ?? onRoute[0]
  const state = page?.states.find((candidate) => candidate.holds(snapshot))
  return { phase: phase?.id, page: page?.id, state: state?.id }
}

function findPhase<S>(scenarios: MockScenarios<S>, phaseId: string): MockPhase<S> {
  const phase = scenarios.phases.find((candidate) => candidate.id === phaseId)
  if (!phase) throw new Error(`Mock toolbar: no phase ${phaseId}`)
  return phase
}

function findPage<S>(phase: MockPhase<S>, pageId: string): MockPage<S> {
  const page = phase.pages.find((candidate) => candidate.id === pageId)
  if (!page) throw new Error(`Mock toolbar: phase ${phase.id} has no page ${pageId}`)
  return page
}
