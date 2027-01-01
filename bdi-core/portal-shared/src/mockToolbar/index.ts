import { createApp, type App } from 'vue'

import { installPortalBridge, readScenario, writeScenario, type PortalRouter } from './bridge'
import MockToolbar from './MockToolbar.vue'
import { deriveSelection, scenarioAt, seedScenario, type MockScenarios, type Scenario } from './scenario'

export type { MockPage, MockPhase, MockScenarios, MockState, PortalRoute } from './scenario'

/** What a portal's `main.ts` hands over when it runs in mock mode on the dev server. */
export interface MockToolbarOptions<S> {
  readonly app: App
  readonly router: PortalRouter
  readonly scenarios: MockScenarios<S>
  readonly portal: 'admin' | 'participant'
  readonly otherPortalUrl: string
  readonly initialScenario?: Scenario
}

/**
 * Docks the toolbar above the portal in the same window and seeds the picked scenario before the portal mounts, so no
 * screen reads the mock's defaults first.
 */
export async function startMockToolbar<S>(options: MockToolbarOptions<S>): Promise<void> {
  const toolbarProps = { scenarios: options.scenarios, portal: options.portal, otherPortalUrl: options.otherPortalUrl }
  const scenario = readScenario() ?? options.initialScenario
  try {
    // No stored scenario still starts from the portal's reset, so the mock data is the same however it was opened.
    if (scenario) await seedScenario(options.scenarios, scenario)
    else options.scenarios.reset()
  } catch (error) {
    // A scenario stored before a rename names a state that is gone; the portal still opens, on the mock's defaults.
    console.warn('Mock toolbar: could not seed the stored scenario', scenario, error)
    options.scenarios.reset()
  }
  // The portal opens either way: without this it only shows what the last pick left.
  await seedForAddress(options).catch((error) => console.warn('Mock toolbar: could not seed this address', error))
  const host = document.createElement('div')
  host.setAttribute('data-mock-toolbar', '')
  document.body.prepend(host)
  createApp(MockToolbar, toolbarProps).mount(host)
  installPortalBridge(options.router, options.scenarios)
  options.app.mount('#app')
  void import('./feedback').then(({ startDesignFeedback }) => startDesignFeedback({ portal: options.portal, router: options.router }))
}

/**
 * Back, a bookmark or a copied link opens a page with the data of the last pick, or with none: a request's page then
 * finds no request. When the data on hand fits no state of the page, the state that belongs to the address is seeded.
 */
async function seedForAddress<S>({ router, scenarios }: MockToolbarOptions<S>): Promise<void> {
  const path = window.location.pathname.slice(import.meta.env.BASE_URL.length - 1) + window.location.search
  const route = router.resolve(path)
  const snapshot = await scenarios.snapshot({ params: route.params, query: route.query })
  if (deriveSelection(scenarios, String(route.name ?? ''), snapshot).state) return
  const scenario = scenarioAt(scenarios, path)
  if (!scenario) return
  await seedScenario(scenarios, scenario)
  writeScenario(scenario)
}
