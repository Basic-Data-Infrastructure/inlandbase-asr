import { afterEach, describe, expect, it } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'

import ImportProgressPill from '@/components/ImportProgressPill.vue'
import { i18n } from '@/i18n'

import { adminScenarios } from '@/mockScenarios'
import { routes } from '@/router'
import { deriveSelection, pathOf, scenarioForPage, seedScenario, type Scenario } from '@/mockToolbar/scenario'

/** Every page and state the toolbar offers, as the scenario that picks it. */
const everyScenario: Scenario[] = adminScenarios.phases.flatMap((phase) =>
  phase.pages.flatMap((page) => page.states.map((state) => ({ phase: phase.id, page: page.id, state: state.id }))),
)

const router = createRouter({ history: createMemoryHistory(), routes })

/** The route a scenario's path resolves to in the real route table. */
function routeOf(scenario: Scenario) {
  return router.resolve(pathOf(adminScenarios, scenario))
}

afterEach(() => adminScenarios.reset())

describe('admin mock scenarios', () => {
  // The state names are join keys: a state that seeds data its own predicate does not recognise
  // would show the designer a different name than the one they picked.
  it.each(everyScenario.map((scenario) => [`${scenario.page} / ${scenario.state}`, scenario]))(
    'reads %s back as the scenario that seeded it',
    async (_name, scenario) => {
      await seedScenario(adminScenarios, scenario)
      const route = routeOf(scenario)

      const snapshot = await adminScenarios.snapshot(route)

      expect(deriveSelection(adminScenarios, String(route.name), snapshot)).toEqual(scenario)
    },
  )

  it('offers one phase, so the toolbar draws no phase toggle', () => {
    expect(adminScenarios.phases).toHaveLength(1)
  })

  it('opens Request details on the request whose status the state names', () => {
    const sentBack = { phase: 'administrator', page: 'request-details', state: 'SentBack' }

    expect(routeOf(sentBack).params).toEqual({ requestId: '33333333-3333-3333-3333-333333333333' })
  })

  it('opens Request details on its first state when the page is picked', () => {
    const scenario = scenarioForPage(adminScenarios, 'administrator', 'request-details')

    expect(pathOf(adminScenarios, scenario)).toBe('/admin/requests/11111111-1111-1111-1111-111111111111')
  })

  // The held import states are how design looks at the pill: each must render the strings the ticket fixes.
  it.each([
    ['bulk-upload-importing', 'RUNNING', 'Importing 500 requests…', null],
    ['bulk-upload-imported', 'SUCCEEDED', '500 requests imported', null],
    [
      'bulk-upload-import-failed',
      'FAILED',
      'Import failed — nothing was imported.',
      'The account service did not respond; upload the file again later.',
    ],
    [
      'bulk-upload-outcome-unknown',
      'FAILED_UNKNOWN',
      'The outcome of this import is unknown.',
      'Check the request list before uploading again.',
    ],
  ] as const)('holds the pill still in %s', async (state, taskState, headline, detail) => {
    const scenario = { phase: 'administrator', page: 'new-request', state }
    await seedScenario(adminScenarios, scenario)
    await router.push(pathOf(adminScenarios, scenario))
    i18n.global.locale.value = 'en-GB'

    const pill = mount(ImportProgressPill, { global: { plugins: [router, i18n] } })
    await flushPromises()

    expect(pill.get('[data-testid="import-pill"]').attributes('data-status')).toBe(taskState)
    expect(pill.get('[data-testid="import-pill-headline"]').text()).toBe(headline)
    expect(pill.find('[data-testid="import-pill-detail"]').exists()).toBe(false)
    await pill.get('[data-testid="import-pill-toggle"]').trigger('click')
    const shownDetail = pill.find('[data-testid="import-pill-detail"]')
    if (detail === null) expect(shownDetail.exists()).toBe(false)
    else expect(shownDetail.text()).toBe(detail)
    if (taskState === 'FAILED_UNKNOWN') expect(pill.get('[data-testid="import-pill-view"]').text()).toBe('View requests →')
    pill.unmount()
  })
})
