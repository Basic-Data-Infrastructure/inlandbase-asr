import { afterEach, describe, expect, it } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'

import { resetMockOnboardingData } from '@/data/mock'
import { participantScenarios } from '@/mockScenarios'
import { routes } from '@/router'
import {
  deriveSelection,
  pathOf,
  scenarioForPage,
  scenarioForPhase,
  seedScenario,
  type Scenario,
} from '@/mockToolbar/scenario'

/** Every phase, page and state the toolbar offers, as the scenario that picks it. */
const everyScenario: Scenario[] = participantScenarios.phases.flatMap((phase) =>
  phase.pages.flatMap((page) => page.states.map((state) => ({ phase: phase.id, page: page.id, state: state.id }))),
)

const router = createRouter({ history: createMemoryHistory(), routes })

/** The route a scenario's path resolves to in the real route table. */
function routeOf(scenario: Scenario) {
  return router.resolve(pathOf(participantScenarios, scenario))
}

afterEach(() => resetMockOnboardingData())

describe('participant mock scenarios', () => {
  // The state names are join keys: a state that seeds data its own predicate does not recognise
  // would show the designer a different name than the one they picked.
  it.each(everyScenario.map((scenario) => [`${scenario.phase} / ${scenario.page} / ${scenario.state}`, scenario]))(
    'reads %s back as the scenario that seeded it',
    async (_name, scenario) => {
      await seedScenario(participantScenarios, scenario)
      const route = routeOf(scenario)

      const snapshot = await participantScenarios.snapshot(route)

      expect(deriveSelection(participantScenarios, String(route.name), snapshot)).toEqual(scenario)
    },
  )

  it('opens a phase on its first page, in that page first state', () => {
    expect(scenarioForPhase(participantScenarios, 'participant')).toEqual({
      phase: 'participant',
      page: 'landing',
      state: 'default',
    })
  })

  it('resets the state when the page changes', () => {
    expect(scenarioForPage(participantScenarios, 'participant', 'my-systems')).toEqual({
      phase: 'participant',
      page: 'my-systems',
      state: 'has-systems',
    })
  })

  it('opens each page on its own path', () => {
    expect(pathOf(participantScenarios, { phase: 'applicant', page: 'requests', state: 'empty' })).toBe('/my-requests')
  })

  it('names no page for a screen the toolbar does not list', async () => {
    await seedScenario(participantScenarios, scenarioForPhase(participantScenarios, 'applicant'))

    const snapshot = await participantScenarios.snapshot({ params: {} })

    expect(deriveSelection(participantScenarios, 'my-request-apply', snapshot)).toEqual({
      phase: 'applicant',
      page: undefined,
      state: undefined,
    })
  })

  it('undoes a suspension on reset, so the next scenario starts from an active participant', async () => {
    await seedScenario(participantScenarios, scenarioForPhase(participantScenarios, 'participant-suspended'))

    await seedScenario(participantScenarios, scenarioForPhase(participantScenarios, 'participant'))

    expect((await participantScenarios.snapshot({ params: {} })).participantStatus).toBe('Active')
  })

  it('rejects a stored scenario that names a state the page no longer has', async () => {
    await expect(
      seedScenario(participantScenarios, { phase: 'applicant', page: 'requests', state: 'renamed' }),
    ).rejects.toThrow('page requests has no state renamed')
  })
})
