import { useImportTask } from '@/composables/useImportTask'
import type { BackgroundTask, OnboardingStatus, ParticipantStatus } from '@/data'
import {
  keepOnlyMockRequests,
  mockOnboardingDataSource as mock,
  resetMockOnboardingData,
  setMockAllParticipantSummaries,
} from '@/data/mock'
import { PARTICIPANT_ID, SECOND_PARTICIPANT_ID } from '@/data/mock/participantFixtures'
import { IMPORT_OUTCOME } from '@/lib/bulkImportOutcome'
import type { MockScenarios, MockState, PortalRoute } from '@/mockToolbar'

/**
 * The admin portal's pages and states for the mock toolbar. Names follow `CONVENTIONS.md` § Screen names. The
 * administrator has one phase, so the toolbar shows no phase toggle here.
 */

/** The facts the state predicates below are read from. */
export interface AdminSnapshot {
  readonly requestCount: number
  readonly participantCount: number
  /** The status of the request a details page shows; absent on every other page. */
  readonly requestStatus?: OnboardingStatus
  /** The status of the participant a detail page shows; absent on every other page. */
  readonly participantStatus?: ParticipantStatus
  /** Whether the route asks for the bulk upload tab of New request. */
  readonly bulkTab: boolean
  /** The state of the background import on screen; absent when there is none. */
  readonly importStatus?: BackgroundTask['state']
}

/** One fixture request per lifecycle status: see `@basic-data-infrastructure/core-ui/data/mock/fixtures.ts`. */
const REQUEST_BY_STATUS: readonly (readonly [id: string, status: OnboardingStatus, label: string])[] = [
  ['11111111-1111-1111-1111-111111111111', 'NeedsReview', 'Needs review'],
  ['33333333-3333-3333-3333-333333333333', 'SentBack', 'Sent back'],
  ['44444444-4444-4444-4444-444444444444', 'Approved', 'Approved'],
  ['55555555-5555-5555-5555-555555555555', 'Declined', 'Declined'],
  ['77777777-7777-7777-7777-777777777777', 'Archived', 'Archived'],
]

const requestStates: MockState<AdminSnapshot>[] = REQUEST_BY_STATUS.map(([id, status, label]) => ({
  id: status,
  label,
  path: `/admin/requests/${id}`,
  holds: (snapshot) => snapshot.requestStatus === status,
}))

const BULK_UPLOAD_PATH = '/admin/requests/new?tab=bulk'

/** A background import held still at one moment, so the pill and the upload banner can be looked at. */
function importState(
  id: string,
  label: string,
  task: Pick<BackgroundTask, 'state' | 'outcome'>,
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
        ...task,
      }),
    holds: (snapshot) => snapshot.bulkTab && snapshot.importStatus === task.state,
  }
}

function param(route: PortalRoute, name: string): string | undefined {
  const value = route.params[name]
  return typeof value === 'string' ? value : undefined
}

export const adminScenarios: MockScenarios<AdminSnapshot> = {
  reset: () => {
    resetMockOnboardingData()
    useImportTask().reset()
  },

  async snapshot(route) {
    const requestId = param(route, 'requestId')
    const participantId = param(route, 'participantId')
    const [requests, participants, request, participant] = await Promise.all([
      mock.listOnboardingRequests(),
      mock.listAllParticipants(),
      requestId ? mock.getOnboardingRequest(requestId) : undefined,
      participantId ? mock.getParticipantProfileForAdmin(participantId) : undefined,
    ])
    return {
      requestCount: requests.length,
      participantCount: participants.length,
      requestStatus: request?.status,
      participantStatus: participant?.status,
      bulkTab: route.query?.tab === 'bulk',
      importStatus: useImportTask().current.value?.task.state,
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
          label: 'Dashboard',
          path: '/admin',
          routeNames: ['admin-dashboard'],
          states: [{ id: 'default', label: 'Default', holds: () => true }],
        },
        {
          id: 'requests',
          label: 'Requests',
          path: '/admin/requests',
          routeNames: ['admin-requests'],
          states: [
            { id: 'default', label: 'Default', holds: (snapshot) => snapshot.requestCount > 0 },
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
          label: 'New request',
          path: '/admin/requests/new',
          routeNames: ['admin-request-new'],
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
                warnings: [],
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
          id: 'request-details',
          label: 'Request details',
          path: requestStates[0]!.path!,
          routeNames: ['admin-request-details'],
          states: requestStates,
        },
        {
          id: 'participants',
          label: 'Participants',
          path: '/admin/participants',
          routeNames: ['admin-participants'],
          states: [
            { id: 'default', label: 'Default', holds: (snapshot) => snapshot.participantCount > 0 },
            {
              id: 'empty',
              label: 'Empty',
              seed: () => setMockAllParticipantSummaries([]),
              holds: (snapshot) => snapshot.participantCount === 0,
            },
          ],
        },
        {
          id: 'participant-detail',
          label: 'Participant detail',
          path: `/admin/participants/${PARTICIPANT_ID}`,
          routeNames: ['admin-participant-detail'],
          states: [
            {
              id: 'active',
              label: 'Active',
              path: `/admin/participants/${PARTICIPANT_ID}`,
              holds: (snapshot) => snapshot.participantStatus === 'Active',
            },
            {
              id: 'suspended',
              label: 'Suspended',
              path: `/admin/participants/${SECOND_PARTICIPANT_ID}`,
              holds: (snapshot) => snapshot.participantStatus === 'Suspended',
            },
          ],
        },
      ],
    },
  ],
}
