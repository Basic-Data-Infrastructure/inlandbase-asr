import { useImportTask } from '@/composables/useImportTask'
import type { BackgroundTask, OnboardingStatus, ParticipantStatus } from '@/data'
import {
  addMockApplicantTaggedRequests,
  keepOnlyMockRequests,
  mockOnboardingDataSource as mock,
  mockReviewScenarioOf,
  resetMockOnboardingData,
  mockDashboardScenario,
  seedMockDashboard,
  type MockDashboardScenario,
  seedMockBusyQueue,
  BUSY_QUEUE_SIZE,
  BUSY_REGISTER_SIZE,
  BUSY_FLEET_SIZE,
  BUSY_USERS_SIZE,
  failMockUserActions,
  hideAllMockSystems,
  hideAllMockUsers,
  mockParticipantDetailScenario,
  mockUserActionsFail,
  seedMockParticipantDetail,
  type ParticipantDetailScenario,
  seedMockBusyRegister,
  seedMockBusySystems,
  seedMockCountryParticipant,
  seedMockReviewOutcomes,
  seedMockReviewScenario,
  setMockAllParticipantSummaries,
  setMockRequestWaiting,
  type ReviewScenario,
  ASSESSMENT_STORY,
  mockAssessmentScenario,
  seedMockAssessment,
  seedMockOpenReassessments,
  type AssessmentCountry,
  type AssessmentScenario,
} from '@/data/mock'
import { APPLICANT_TAGGED_REQUEST_BY_COUNTRY } from '@/data/mock/applicantTaggedRequests'
import { COUNTRY_PARTICIPANTS, countryParticipantSummary, type CountryParticipant } from '@/data/mock/countryParticipantFixtures'
import { PARTICIPANT_ID } from '@/data/mock/participantFixtures'
import { requestOwner } from '@/lib/requestFilters'
import { IMPORT_OUTCOME } from '@/lib/bulkImportOutcome'
import type { MockPage, MockScenarios, MockState, PortalRoute } from '@/mockToolbar'
import { screenPage } from '@/mockToolbar/screens'
import { routes } from '@/router'
import { APP_ERROR_PATH } from '@/router/paths'

/**
 * The admin portal's pages and states for the mock toolbar. Each page's label is its route's screen name
 * (`bdi-core/portal-shared/design/DESIGN.md` § Names). The administrator has one phase, so the toolbar shows no phase toggle
 * here.
 */

/** The facts the state predicates below are read from. */
export interface AdminSnapshot {
  readonly dashboardScenario: MockDashboardScenario
  readonly requestCount: number
  readonly participantCount: number
  /** How many systems the register-wide systems listing holds. */
  readonly systemCount: number
  /** How many users the users listing holds; zero where no listing is read. */
  readonly userCount: number
  /** Whether support actions on a user fail right now. */
  readonly userActionsFail: boolean
  /** The participant detail state the toolbar seeded; absent when none. */
  readonly participantDetailScenario?: ParticipantDetailScenario
  /** The status of the request a details page shows; absent on every other page. */
  readonly requestStatus?: OnboardingStatus
  /** Country of the actual request opened from the queue, including unseeded review moments. */
  readonly requestCountry?: string
  /** The three-step review state the toolbar put the request on screen in; absent when it holds none. */
  readonly reviewScenario?: ReviewScenario
  /** The status of the participant a detail page shows; absent on every other page. */
  readonly participantStatus?: ParticipantStatus
  /** The participant a detail page shows is terminated. */
  readonly participantTerminated?: boolean
  /** The country of the participant a detail page shows; absent on every other page. */
  readonly participantCountry?: string
  /** Whether the route asks for the bulk upload tab of New request. */
  readonly bulkTab: boolean
  /** The state of the background import on screen; absent when there is none. */
  readonly importStatus?: BackgroundTask['state']
  /** The reassessment state the toolbar seeded; absent when none. */
  readonly assessmentScenario?: AssessmentScenario
}

type DecidedFixture = readonly [id: string, status: OnboardingStatus, label: string]
/** The Dutch fixture requests in a decided status: see `@basic-data-infrastructure/core-ui/data/mock/fixtures.ts`. */
const DUTCH_DECIDED: readonly DecidedFixture[] = [
  ['44444444-4444-4444-4444-444444444444', 'Approved', 'Approved'],
  ['77777777-7777-7777-7777-777777777777', 'Archived', 'Archived'],
]

function decidedState([id, status, label]: DecidedFixture): MockState<AdminSnapshot> {
  return {
    id: status,
    label,
    path: `/admin/requests/${id}`,
    holds: (snapshot) => snapshot.requestStatus === status && snapshot.reviewScenario === undefined,
  }
}

/**
 * A review moment, then the administrator's decision on it: the request she declines or sends back, with the note she
 * gave.
 */
function decidedReviewState(
  scenario: ReviewScenario,
  status: 'Declined' | 'SentBack',
  label: string,
  note: string,
  path = NL_REQUEST,
): MockState<AdminSnapshot> {
  return {
    id: `review-${scenario}-${status}`,
    label,
    path,
    seed: async () => {
      const id = seedMockReviewScenario(scenario)
      // A declined request was rejected on step 1 first, with the same reason.
      if (status === 'Declined') await mock.rejectDecision(id, 'valid-registered-company', note)
      await (status === 'Declined' ? mock.reject(id, note) : mock.sendBack(id, note))
    },
    holds: (snapshot) => snapshot.requestStatus === status && snapshot.reviewScenario === scenario,
  }
}

/** One participant detail state: the design participant, seeded with every block filled, then that state's change. */
function participantDetailState(scenario: ParticipantDetailScenario, label: string): MockState<AdminSnapshot> {
  return {
    id: scenario,
    label,
    path: `/admin/participants/${PARTICIPANT_ID}`,
    seed: () => seedMockParticipantDetail(scenario),
    holds: (snapshot) => snapshot.participantDetailScenario === scenario && snapshot.assessmentScenario === undefined && !snapshot.participantTerminated,
  }
}

const DESIGN_PARTICIPANT_PATH = `/admin/participants/${PARTICIPANT_ID}`

const assessmentPathOf = (country: AssessmentCountry) =>
  `/admin/participants/${ASSESSMENT_STORY[country].participantId}/assessments/${ASSESSMENT_STORY[country].assessmentId}`

/** A participant's own page once its reassessment is decided: the document it sent is among its documents. */
function reassessedState(country: AssessmentCountry): MockState<AdminSnapshot> {
  return {
    id: 'reassessed',
    label: 'After reassessment',
    path: `/admin/participants/${ASSESSMENT_STORY[country].participantId}`,
    seed: () => {
      seedMockAssessment('finished', country)
    },
    holds: (snapshot) => snapshot.assessmentScenario === 'finished',
  }
}

/** One country's reassessment page: each country walks its own flow, in the order it happens. */
function assessmentPage(country: AssessmentCountry, states: MockState<AdminSnapshot>[]): MockPage<AdminSnapshot> {
  return {
    id: country === 'NL' ? 'participant-assessment' : `participant-assessment-${country.toLowerCase()}`,
    holds: (snapshot) => (snapshot.participantCountry ?? 'NL') === country,
    ...participantAssessmentPage,
    label: `${participantAssessmentPage.label} — ${{ NL: 'Netherlands', BE: 'Belgium', DE: 'Germany' }[country]}`,
    path: assessmentPathOf(country),
    states,
  }
}

/** One reassessment of the design participant, as the toolbar seeds it: the data picks the state, never the screen. */
function assessmentState(scenario: AssessmentScenario, label: string, country: AssessmentCountry = 'NL'): MockState<AdminSnapshot> {
  return {
    id: scenario,
    label,
    path: assessmentPathOf(country),
    seed: () => {
      seedMockAssessment(scenario, country)
    },
    holds: (snapshot) => snapshot.assessmentScenario === scenario,
  }
}

/**
 * The country's request as the applicant sent it from the wizard, every document tagged: the same request the
 * participant portal shows. First on each country's page.
 */
function wizardRequestState(country: keyof typeof APPLICANT_TAGGED_REQUEST_BY_COUNTRY): MockState<AdminSnapshot> {
  return {
    id: 'applicant-tagged',
    label: 'New — sent from the wizard',
    path: `/admin/requests/${APPLICANT_TAGGED_REQUEST_BY_COUNTRY[country]}`,
    seed: () => addMockApplicantTaggedRequests(),
    holds: (snapshot) => snapshot.requestStatus === 'NeedsReview' && snapshot.reviewScenario === 'applicant-tagged',
  }
}

const NL_REQUEST = '/admin/requests/11111111-1111-1111-1111-111111111111'
/** The German and Belgian moments both reshape the second fixture request into that country's request. */
const OTHER_REQUEST = '/admin/requests/22222222-2222-2222-2222-222222222222'

/** One review moment, seeded onto its country's request. */
function reviewState(scenario: ReviewScenario, label: string, path: string): MockState<AdminSnapshot> {
  return {
    id: `review-${scenario}`,
    label,
    path,
    seed: () => {
      seedMockReviewScenario(scenario)
    },
    // An unseeded Dutch request uses the original eHerkenning example.
    holds: (snapshot) =>
      snapshot.requestStatus === 'NeedsReview' &&
      (snapshot.reviewScenario === scenario || (scenario === 'new' && snapshot.reviewScenario === undefined)),
  }
}

/** The Dutch request back with the applicant: the header menu offers a reminder only here. */
function waitingState(
  id: string,
  label: string,
  status: 'Created' | 'InProgress' | 'SentBack',
  withoutEmail = false,
): MockState<AdminSnapshot> {
  return {
    id,
    label,
    path: NL_REQUEST,
    seed: () => {
      const requestId = seedMockReviewScenario('new')
      setMockRequestWaiting(requestId, status, { withoutEmail })
    },
    holds: (snapshot) => snapshot.requestStatus === status && snapshot.reviewScenario === 'new',
  }
}

/**
 * Request details, one page per country: each country walks its own flow. The page's states are that request's
 * real moments, not every variation the tests cover. The decided statuses sit on the Dutch page.
 */
const dutchStates: MockState<AdminSnapshot>[] = [
  wizardRequestState('NL'),
  reviewState('new', 'New - Eherkenning', NL_REQUEST),
  reviewState('manual-id', 'New - manual ID check', NL_REQUEST),
  reviewState('documents-to-tag', 'New - documents to sort', NL_REQUEST),
  reviewState('many-documents', 'New - 15 documents', NL_REQUEST),
  reviewState('partial', 'Organisation accepted', NL_REQUEST),
  reviewState('all-good', 'Ready to approve', NL_REQUEST),
  reviewState('register-failed', 'KvK fetch failed', NL_REQUEST),
  reviewState('extract-expired', 'KvK extract expired', NL_REQUEST),
  reviewState('step1-fails', 'Company deregistered', NL_REQUEST),
  reviewState('blocked', 'Already a participant', NL_REQUEST),
  reviewState('previously-terminated', 'Terminated before', NL_REQUEST),
  decidedReviewState('extract-expired', 'SentBack', 'Sent back', 'Stuur een recent uittreksel uit het KvK-handelsregister mee.'),
  decidedReviewState('step1-fails', 'Declined', 'Declined', 'Het bedrijf is uitgeschreven uit het KvK-handelsregister.'),
  waitingState('waiting-created', 'Created', 'Created'),
  waitingState('waiting-in-progress', 'In progress', 'InProgress'),
  waitingState('waiting-sent-back-no-email', 'Sent back — no email', 'SentBack', true),
  ...DUTCH_DECIDED.map(decidedState),
]
// Germany queries no register: the administrator checks the uploaded extract by hand. Belgium's KBO is
// queried, as the KvK is.
const germanStates = [
  wizardRequestState('DE'),
  reviewState('no-auto-check', 'New — nothing reviewed', OTHER_REQUEST),
  reviewState('german-ready', 'Ready to approve', OTHER_REQUEST),
  decidedReviewState('no-auto-check', 'SentBack', 'Sent back', 'Please upload a current extract from the Handelsregister.', OTHER_REQUEST),
  decidedReviewState('no-auto-check', 'Declined', 'Declined', 'The Handelsregister extract shows the company was dissolved.', OTHER_REQUEST),
]
const belgianStates = [
  wizardRequestState('BE'),
  reviewState('belgian', 'New — nothing reviewed', OTHER_REQUEST),
  decidedReviewState('belgian', 'SentBack', 'Sent back', 'Stuur een machtiging mee, ondertekend door een bestuurder.', OTHER_REQUEST),
  decidedReviewState('belgian', 'Declined', 'Declined', 'Het bedrijf staat niet actief ingeschreven in de KBO.', OTHER_REQUEST),
]

const BULK_UPLOAD_PATH = '/admin/requests/new?tab=bulk'

/** A background import held still at one moment, so the pill and the upload banner can be looked at. */
function importState(
  id: string,
  label: string,
  task: Pick<BackgroundTask, 'state'> & Partial<Pick<BackgroundTask, 'outcome'>>,
): MockState<AdminSnapshot> {
  return {
    id,
    label,
    path: BULK_UPLOAD_PATH,
    seed: () =>
      useImportTask().show({
        id: `mock-${id}`,
        kind: 'BULK_IMPORT',
        label: 'members-october.xlsx',
        total: 500,
        startedAt: new Date().toISOString(),
        finishedAt: task.state === 'RUNNING' || task.state === 'FAILED_UNKNOWN' ? null : new Date().toISOString(),
        state: task.state,
        outcome: task.outcome ?? null,
      }),
    holds: (snapshot) => snapshot.bulkTab && snapshot.importStatus === task.state,
  }
}

function param(route: PortalRoute, name: string): string | undefined {
  const value = route.params[name]
  return typeof value === 'string' ? value : undefined
}

const requestDetailsPage = screenPage(routes, 'admin-request-details')
const participantDetailPage = screenPage(routes, 'admin-participant-detail')
const participantAssessmentPage = screenPage(routes, 'admin-participant-assessment')

const COUNTRY_LABEL: Record<CountryParticipant, string> = { BE: 'Belgium', DE: 'Germany' }

/** Participant details for one country's active participant: a different company from that country's request. */
function countryParticipantPage(country: CountryParticipant): MockPage<AdminSnapshot> {
  const path = `/admin/participants/${countryParticipantSummary(country).participantId}`
  return {
    id: `participant-detail-${country.toLowerCase()}`,
    holds: (snapshot) => snapshot.participantCountry === country,
    ...participantDetailPage,
    label: `${participantDetailPage.label} — ${COUNTRY_LABEL[country]}`,
    path,
    states: [
      {
        id: 'active',
        label: 'Active',
        path,
        seed: () => {
          seedMockCountryParticipant(country)
        },
        holds: (snapshot) => snapshot.participantStatus === 'Active' && snapshot.assessmentScenario === undefined,
      },
      reassessedState(country),
    ],
  }
}

export const adminScenarios: MockScenarios<AdminSnapshot> = {
  reset: () => {
    resetMockOnboardingData()
    // Every request the toolbar opens shows the three-step review's checklist, filled in to fit its status.
    seedMockReviewOutcomes()
    useImportTask().reset()
  },

  async snapshot(route) {
    const requestId = param(route, 'requestId')
    const participantId = param(route, 'participantId')
    const [requests, participants, systems, users, request, participant] = await Promise.all([
      mock.listOnboardingRequests(),
      mock.listAllParticipants(),
      mock.listAllSystems(),
      mock.listAllUsers(),
      requestId ? mock.getOnboardingRequest(requestId) : undefined,
      // The "service unavailable" state makes this read fail; the snapshot reads that as no participant.
      participantId ? mock.getParticipantProfileForAdmin(participantId).catch(() => undefined) : undefined,
    ])
    const dashboard = mockDashboardScenario()
    return {
      dashboardScenario: dashboard === 'loading' || dashboard === 'figure-error' ? dashboard
        : requests.some((request) => requestOwner(request)) ? 'busy' : 'empty',
      requestCount: requests.length,
      participantCount: participants.length,
      systemCount: systems.length,
      userCount: users?.length ?? 0,
      userActionsFail: mockUserActionsFail(),
      participantDetailScenario: participantId ? mockParticipantDetailScenario() : undefined,
      requestStatus: request?.status,
      requestCountry: request?.intakeCountry ?? request?.countryCode ?? undefined,
      reviewScenario: requestId ? mockReviewScenarioOf(requestId) : undefined,
      participantStatus: participant?.status,
      participantTerminated: participants.some((item) => item.participantId === participantId && item.status === 'Terminated'),
      participantCountry: participant?.legalEntity?.countryCode ?? undefined,
      bulkTab: route.query?.tab === 'bulk',
      importStatus: useImportTask().current.value?.task.state,
      assessmentScenario: participantId ? mockAssessmentScenario() : undefined,
    }
  },

  phases: [
    {
      id: 'administrator',
      label: 'Administrator',
      icon: 'pi-user',
      seed: () => {},
      holds: () => true,
      pages: [
        {
          id: 'dashboard',
          ...screenPage(routes, 'admin-dashboard'),
          path: '/admin',
          states: ([
            ['busy', 'Many open'],
            ['empty', 'Nothing open'],
            ['figure-error', 'Figure failed'],
            ['loading', 'Loading'],
          ] as const).map(([id, label]) => ({
            id: id === 'busy' ? 'default' : id,
            label,
            seed: () => seedMockDashboard(id),
            holds: (snapshot) => snapshot.dashboardScenario === id,
          })),
        },
        {
          id: 'activity',
          ...screenPage(routes, 'admin-activity'),
          path: '/admin/activity',
          states: [{ id: 'default', label: 'Today', seed: () => seedMockDashboard('busy'), holds: () => true }],
        },
        {
          id: 'requests',
          ...screenPage(routes, 'admin-requests'),
          path: '/admin/requests',
          states: [
            // First, so opening Requests from the toolbar shows a full list.
            {
              id: 'busy',
              label: 'Busy queue',
              seed: () => seedMockBusyQueue(),
              holds: (snapshot) => snapshot.requestCount >= BUSY_QUEUE_SIZE,
            },
            { id: 'default', label: 'Default', holds: (snapshot) => snapshot.requestCount > 0 && snapshot.requestCount < BUSY_QUEUE_SIZE },
            {
              id: 'empty',
              label: 'Empty',
              seed: () => keepOnlyMockRequests([]),
              holds: (snapshot) => snapshot.requestCount === 0,
            },
          ],
        },
        {
          id: 'new-request',
          ...screenPage(routes, 'admin-request-new'),
          path: '/admin/requests/new',
          states: [
            { id: 'single-form', label: 'Single form', holds: (snapshot) => !snapshot.bulkTab },
            {
              id: 'bulk-upload',
              label: 'Bulk upload',
              path: BULK_UPLOAD_PATH,
              holds: (snapshot) => snapshot.bulkTab && snapshot.importStatus === undefined,
            },
            importState('bulk-upload-importing', 'Bulk upload — importing', { state: 'RUNNING' }),
            importState('bulk-upload-imported', 'Bulk upload — imported', {
              state: 'SUCCEEDED',
              outcome: {
                key: IMPORT_OUTCOME.succeeded,
                created: Array.from({ length: 500 }, (_, row) => `mock-request-${row + 1}`),
                // A company that was a participant before, terminated by an admin: a warning, the row is still created.
                warnings: [
                  { row: 3, key: 'onboarding.request.previouslyTerminated', column: 'KVK', params: { identifier: '24317856' } },
                ],
              },
            }),
            importState('bulk-upload-import-failed', 'Bulk upload — import failed', {
              state: 'FAILED',
              outcome: { key: IMPORT_OUTCOME.identityServiceUnavailable },
            }),
            importState('bulk-upload-outcome-unknown', 'Bulk upload — outcome unknown', {
              state: 'FAILED_UNKNOWN',
              outcome: { key: IMPORT_OUTCOME.outcomeUnknown },
            }),
          ],
        },
        {
          id: 'request-details-nl',
          holds: (snapshot) => snapshot.requestCountry === 'NL',
          ...requestDetailsPage,
          label: `${requestDetailsPage.label} — Netherlands`,
          path: dutchStates[0]!.path!,
          states: dutchStates,
        },
        {
          id: 'request-details-be',
          holds: (snapshot) => snapshot.requestCountry === 'BE',
          ...requestDetailsPage,
          label: `${requestDetailsPage.label} — Belgium`,
          path: belgianStates[0]!.path!,
          states: belgianStates,
        },
        {
          id: 'request-details-de',
          holds: (snapshot) => snapshot.requestCountry === 'DE',
          ...requestDetailsPage,
          label: `${requestDetailsPage.label} — Germany`,
          path: germanStates[0]!.path!,
          states: germanStates,
        },
        {
          id: 'participants',
          ...screenPage(routes, 'admin-participants'),
          path: '/admin/participants',
          states: [
            // First, so opening Participants from the toolbar shows a full register.
            {
              id: 'busy',
              label: 'Busy register',
              seed: () => {
                seedMockBusyRegister()
                seedMockOpenReassessments()
              },
              holds: (snapshot) => snapshot.participantCount >= BUSY_REGISTER_SIZE,
            },
            {
              id: 'default',
              label: 'Default',
              holds: (snapshot) => snapshot.participantCount > 0 && snapshot.participantCount < BUSY_REGISTER_SIZE,
            },
            {
              id: 'empty',
              label: 'Empty',
              seed: () => setMockAllParticipantSummaries([]),
              holds: (snapshot) => snapshot.participantCount === 0,
            },
          ],
        },
        {
          id: 'systems',
          ...screenPage(routes, 'admin-systems'),
          path: '/admin/systems',
          states: [
            // First, so opening Systems from the toolbar shows a full fleet: every status, both owners.
            {
              id: 'busy',
              label: 'Busy fleet',
              seed: () => seedMockBusySystems(),
              holds: (snapshot) => snapshot.systemCount >= BUSY_FLEET_SIZE,
            },
            {
              id: 'default',
              label: 'Default',
              holds: (snapshot) => snapshot.systemCount > 0 && snapshot.systemCount < BUSY_FLEET_SIZE,
            },
            {
              id: 'empty',
              label: 'No systems',
              seed: () => hideAllMockSystems(),
              holds: (snapshot) => snapshot.systemCount === 0,
            },
          ],
        },
        {
          id: 'users',
          ...screenPage(routes, 'admin-users'),
          path: '/admin/users',
          states: [
            // First, so opening Users from the toolbar shows a long list with every status and a user of two participants.
            {
              id: 'busy',
              label: 'Busy register',
              seed: () => seedMockBusyRegister(),
              holds: (snapshot) => snapshot.userCount >= BUSY_USERS_SIZE && !snapshot.userActionsFail,
            },
            {
              id: 'default',
              label: 'Default',
              holds: (snapshot) => snapshot.userCount > 0 && snapshot.userCount < BUSY_USERS_SIZE,
            },
            {
              id: 'empty',
              label: 'No users',
              seed: () => hideAllMockUsers(),
              holds: (snapshot) => snapshot.userCount === 0,
            },
            {
              // The busy register again, but the identity provider does not answer: every support action fails.
              id: 'action-fails',
              label: 'Support action fails',
              seed: () => {
                seedMockBusyRegister()
                failMockUserActions()
              },
              holds: (snapshot) => snapshot.userActionsFail,
            },
          ],
        },
        {
          id: 'participant-detail',
          // The Dutch participant, North Sea; a participant that is not found has no country, and shows here too.
          holds: (snapshot) => snapshot.participantCountry === undefined || snapshot.participantCountry === 'NL',
          ...participantDetailPage,
          label: `${participantDetailPage.label} — Netherlands`,
          path: `/admin/participants/${PARTICIPANT_ID}`,
          states: [
            participantDetailState('full', 'Active'),
            participantDetailState('own-address', 'Active — address differs from the register'),
            {
              // A reassessment was interrupted: the Assessments card shows it to resume, and a new one cannot start.
              id: 'assessment-open',
              label: 'Assessment open',
              path: DESIGN_PARTICIPANT_PATH,
              seed: () => {
                seedMockAssessment('running')
              },
              holds: (snapshot) => snapshot.participantDetailScenario === 'full' && snapshot.assessmentScenario === 'running',
            },
            reassessedState('NL'),
            {
              // Decided while GLEIF had not answered: the Assessments row says so.
              id: 'reassessed-incomplete',
              label: 'After reassessment — source unreachable',
              path: DESIGN_PARTICIPANT_PATH,
              seed: () => {
                seedMockAssessment('finished-incomplete')
              },
              holds: (snapshot) => snapshot.assessmentScenario === 'finished-incomplete',
            },
            {
              // It ends while a reassessment is open: the Assessments card stays, to read.
              id: 'terminated',
              label: 'Terminated',
              path: DESIGN_PARTICIPANT_PATH,
              seed: async () => {
                seedMockParticipantDetail('full')
                await mock.terminateParticipant(PARTICIPANT_ID, 'Bedrijf gestopt.', null)
              },
              holds: (snapshot) => snapshot.participantTerminated,
            },
            participantDetailState('suspended', 'Suspended'),
            participantDetailState('no-users', 'No users'),
            participantDetailState('no-systems', 'No systems'),
            participantDetailState('no-activity', 'No activity'),
            participantDetailState('many', 'Many users and systems'),
            participantDetailState('action-fails', 'Suspend fails'),
            participantDetailState('refetch-fails', 'Register fetch fails'),
            participantDetailState('unavailable', 'Service unavailable'),
            {
              id: 'not-found',
              label: 'Participant not found',
              path: '/admin/participants/00000000-0000-4000-8000-00000000dead',
              holds: (snapshot) => snapshot.participantStatus === undefined && snapshot.participantDetailScenario === undefined,
            },
            {
              // The plain fixture, as a participant reached from the list looks without the design data.
              id: 'plain',
              label: 'Plain fixture',
              path: `/admin/participants/${PARTICIPANT_ID}`,
              holds: (snapshot) => snapshot.participantStatus !== undefined && snapshot.participantDetailScenario === undefined,
            },
          ],
        },
        ...COUNTRY_PARTICIPANTS.map(countryParticipantPage),
        assessmentPage('NL', [
          assessmentState('running', 'Running — interrupted'),
          assessmentState('changes', 'Changes found'),
          assessmentState('info-requested', 'Information requested'),
          assessmentState('info-answered', 'Information answered'),
          assessmentState('finished', 'Finished'),
          assessmentState('no-changes', 'No changes'),
          assessmentState('failed-check', 'Check fails, same values'),
          assessmentState('still-fails', 'Check still fails since last review'),
          assessmentState('new-check', 'New check, one dropped'),
          assessmentState('incomplete', 'Source unreachable'),
          assessmentState('finished-incomplete', 'Finished — source unreachable'),
          assessmentState('suspended-changes', 'Suspended participant — deregistered'),
        ]),
        assessmentPage('BE', [
          assessmentState('changes', 'Changes found', 'BE'),
          assessmentState('info-requested', 'Information requested', 'BE'),
          assessmentState('info-answered', 'Information answered', 'BE'),
          assessmentState('finished', 'Finished', 'BE'),
        ]),
        // Germany queries no register: nothing is found by itself, the admin compares by hand.
        assessmentPage('DE', [
          assessmentState('no-changes', 'Checks done', 'DE'),
          assessmentState('extract-expired', 'Extract expired', 'DE'),
          assessmentState('extract-missing', 'Extract missing', 'DE'),
          assessmentState('info-requested', 'Information requested', 'DE'),
          assessmentState('info-answered', 'Information answered', 'DE'),
          assessmentState('finished', 'Finished', 'DE'),
        ]),
        {
          id: 'settings',
          ...screenPage(routes, 'admin-settings'),
          path: '/admin/settings',
          states: [{ id: 'default', label: 'Default', holds: () => true }],
        },
        {
          id: 'error-page',
          ...screenPage(routes, 'app-error'),
          path: APP_ERROR_PATH,
          states: [{ id: 'default', label: 'Default', holds: () => true }],
        },
        {
          id: 'page-not-found',
          ...screenPage(routes, 'not-found'),
          path: '/page-that-does-not-exist',
          states: [{ id: 'default', label: 'Default', holds: () => true }],
        },
      ],
    },
  ],
}
