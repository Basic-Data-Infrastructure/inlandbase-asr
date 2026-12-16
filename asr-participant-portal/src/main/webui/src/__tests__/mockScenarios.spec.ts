import { afterEach, describe, expect, it } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'

import { IN_PROGRESS_REQUEST_ID, mockOnboardingDataSource, resetMockOnboardingData } from '@/data/mock'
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
import { duplicateScreenNames, screensMissingFromToolbar } from '@/mockToolbar/screens'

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

  it('fails the submit in the "Error [submit failed]" wizard state, and only there', async () => {
    const wizard = { phase: 'applicant', page: 'application-wizard-nl' }
    await seedScenario(participantScenarios, { ...wizard, state: 'step-3-submit-failed' })
    await expect(mockOnboardingDataSource.submitMyOnboardingRequest(IN_PROGRESS_REQUEST_ID)).rejects.toThrow()

    await seedScenario(participantScenarios, { ...wizard, state: 'step-3' })
    await expect(mockOnboardingDataSource.submitMyOnboardingRequest(IN_PROGRESS_REQUEST_ID)).resolves.toBeUndefined()
  })

  it('opens a phase on its first page, in that page first state', () => {
    expect(scenarioForPhase(participantScenarios, 'participant')).toEqual({
      phase: 'participant',
      page: 'landing',
      state: 'default',
    })
  })

  it('restores a saved suspended-participant overview using its original page id', async () => {
    const saved = { phase: 'participant-suspended', page: 'landing', state: 'default' }

    await seedScenario(participantScenarios, saved)
    const route = routeOf(saved)
    const snapshot = await participantScenarios.snapshot(route)

    expect(snapshot.participantStatus).toBe('Suspended')
    expect(route.meta.screenName).toBe('Overview')
    expect(deriveSelection(participantScenarios, String(route.name), snapshot)).toEqual(saved)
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

  // The toolbar is where designer and developers look up a screen's name, so it must offer every screen.
  it('offers every screen of the route table in the toolbar', () => {
    expect(screensMissingFromToolbar(routes, participantScenarios)).toEqual([])
  })

  it('gives no two screens the same name', () => {
    expect(duplicateScreenNames(routes)).toEqual([])
  })

  it('leaves the post-login hop out, since it paints no screen of its own', () => {
    const listed = participantScenarios.phases.flatMap((phase) => phase.pages.flatMap((page) => page.routeNames))

    expect(listed).not.toContain('home')
  })

  it('reports a route that no page lists as missing', () => {
    const unlisted = [...routes, { path: '/new-screen', name: 'new-screen', component: {}, meta: { screenName: 'New' } }]

    expect(screensMissingFromToolbar(unlisted, participantScenarios)).toEqual(['new-screen'])
  })

  it('reports two routes with the same screen name', () => {
    const doubled = [...routes, { path: '/other', name: 'other', component: {}, meta: { screenName: 'Overview' } }]

    expect(duplicateScreenNames(doubled)).toEqual(['Overview'])
  })

  it('shows the public register under the public phase, whoever the mock data says is signed in', async () => {
    await seedScenario(participantScenarios, scenarioForPhase(participantScenarios, 'applicant'))

    const snapshot = await participantScenarios.snapshot({ params: { country: 'be' } })

    expect(deriveSelection(participantScenarios, 'register', snapshot)).toEqual({
      phase: 'public',
      page: 'public-register',
      state: 'be',
    })
  })

  it('names no page for a screen the toolbar does not list', async () => {
    await seedScenario(participantScenarios, scenarioForPhase(participantScenarios, 'applicant'))

    const snapshot = await participantScenarios.snapshot({ params: {} })

    expect(deriveSelection(participantScenarios, 'home', snapshot)).toEqual({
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
