import { createApp, type App } from 'vue'

import { installPortalBridge, readScenario, type PortalRouter } from './bridge'
import MockToolbar from './MockToolbar.vue'
import { seedScenario, type MockScenarios, type Scenario } from './scenario'
import { currentView } from './views'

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
 * At a device width, mounts the toolbar in the top window, which loads the portal into its frame. On desktop, docks
 * the toolbar above the portal in the same window, with no frame. Wherever the portal runs, seeds the picked scenario
 * before the portal mounts, so no screen reads the mock's defaults first.
 */
export async function startMockToolbar<S>(options: MockToolbarOptions<S>): Promise<void> {
  const inFrame = window.parent !== window
  const framed = !inFrame && currentView() !== 'desktop'
  const toolbarProps = {
    scenarios: options.scenarios,
    portal: options.portal,
    otherPortalUrl: options.otherPortalUrl,
    framed,
  }
  if (framed) {
    createApp(MockToolbar, toolbarProps).mount('#app')
    return
  }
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
  if (!inFrame) {
    const host = document.createElement('div')
    document.body.prepend(host)
    createApp(MockToolbar, toolbarProps).mount(host)
  }
  installPortalBridge(options.router, options.scenarios)
  options.app.mount('#app')
}
