import { afterEach, describe, expect, it } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'

import ImportProgressPill from '@/components/ImportProgressPill.vue'
import { i18n } from '@/i18n'

import { mockOnboardingDataSource } from '@/data/mock'
import { reviewProgress } from '@/lib/reviewSteps'
import { adminScenarios } from '@/mockScenarios'
import { routes } from '@/router'
import { deriveSelection, pathOf, scenarioForPage, seedScenario, type Scenario } from '@/mockToolbar/scenario'
import { duplicateScreenNames, screensMissingFromToolbar } from '@/mockToolbar/screens'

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

  it('keeps the toolbar country aligned with every request opened from the queue', async () => {
    adminScenarios.reset()
    const requests = await mockOnboardingDataSource.listOnboardingRequests()
    for (const request of requests) {
      const country = request.intakeCountry ?? request.countryCode ?? 'NL'
      const route = router.resolve(`/admin/requests/${request.id}`)
      const snapshot = await adminScenarios.snapshot(route)
      const selection = deriveSelection(adminScenarios, String(route.name), snapshot)
      const page = { NL: 'nl', DE: 'de', BE: 'be' }[country]
      if (page) expect(selection.page, `${request.legalName} (${country})`).toBe(`request-details-${page}`)
    }
  })

  it.each([
    ['de', 'review-no-auto-check', 'valid-registered-company'],
  ])('requires separate manual signatory identity before approving %s', async (country, state, companyDecision) => {
    const scenario = { phase: 'administrator', page: `request-details-${country}`, state }
    await seedScenario(adminScenarios, scenario)
    const id = String(routeOf(scenario).params.requestId)
    const request = await mockOnboardingDataSource.getOnboardingRequest(id)
    expect(request?.evidenceDetails?.type).not.toBe('EHerkenning')
    const identityDocument = request?.identifiers?.flatMap((identifier) => identifier.evidences ?? [])
      .find((evidence) => evidence.details?.fileName === 'identity-verification-record.pdf')
    expect(identityDocument).toBeDefined()
    const progress = reviewProgress(await mockOnboardingDataSource.getEvaluation(id))
    expect(progress.steps.map((step) => [step.position, step.number, step.tone])).toEqual([
      [1, 1, 'toReview'], [2, 2, 'locked'], [3, 3, 'locked'],
    ])
    expect(progress.steps[1]!.checks.map((check) => check.checkId)).toContain('identity.signatory-verified')
    await mockOnboardingDataSource.verifyDecision(id, companyDecision, 'Company checked')
    await mockOnboardingDataSource.recordJudgement(id, 'terms.signatory-authorized', 'Approved', 'Representation checked')
    await mockOnboardingDataSource.verifyDecision(id, 'terms-and-conditions-accepted', 'Authority accepted')
    expect(reviewProgress(await mockOnboardingDataSource.getEvaluation(id)).complete).toBe(false)
    await mockOnboardingDataSource.recordJudgement(id, 'identity.signatory-verified', 'Approved', 'Identity checked manually', identityDocument?.id)
    await mockOnboardingDataSource.verifyDecision(id, 'contact-person-identity', 'Identity accepted')
    expect(reviewProgress(await mockOnboardingDataSource.getEvaluation(id)).complete).toBe(true)
    await mockOnboardingDataSource.rejectDecision(id, 'contact-person-identity', 'Identity could not be established')
    expect(reviewProgress(await mockOnboardingDataSource.getEvaluation(id)).complete).toBe(false)
  })

  it.each([['de', 'review-german-ready']])(
    'offers a %s ready-to-approve state with all three parts accepted', async (country, state) => {
      const scenario = { phase: 'administrator', page: `request-details-${country}`, state }
      await seedScenario(adminScenarios, scenario)
      const route = routeOf(scenario)
      const progress = reviewProgress(await mockOnboardingDataSource.getEvaluation(String(route.params.requestId)))
      expect(progress.steps.map((step) => step.tone)).toEqual(['good', 'good', 'good'])
      expect(progress.complete).toBe(true)
      expect(deriveSelection(adminScenarios, String(route.name), await adminScenarios.snapshot(route))).toEqual(scenario)
    },
  )

  // The toolbar is where designer and developers look up a screen's name, so it must offer every screen.
  it('offers every screen of the route table in the toolbar', () => {
    expect(screensMissingFromToolbar(routes, adminScenarios)).toEqual([])
  })

  it('gives no two screens the same name', () => {
    expect(duplicateScreenNames(routes)).toEqual([])
  })

  it('labels each page with the screen name its route carries', () => {
    const requests = adminScenarios.phases[0]!.pages.find((page) => page.id === 'requests')

    expect(requests?.label).toBe(routes.find((route) => route.name === 'admin-requests')?.meta?.screenName)
  })

  it('offers one phase, so the toolbar draws no phase toggle', () => {
    expect(adminScenarios.phases).toHaveLength(1)
  })

  it('opens Request details on the request whose status the state names', () => {
    const sentBack = { phase: 'administrator', page: 'request-details-nl', state: 'review-extract-expired-SentBack' }

    expect(routeOf(sentBack).params).toEqual({ requestId: '11111111-1111-1111-1111-111111111111' })
  })

  // The first state is the request the applicant sent from the wizard: the one the participant portal shows too.
  it('opens Request details on its first state when the page is picked', () => {
    const scenario = scenarioForPage(adminScenarios, 'administrator', 'request-details-nl')

    expect(pathOf(adminScenarios, scenario)).toBe('/admin/requests/a1a1a1a1-0000-4000-8000-000000000001')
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
