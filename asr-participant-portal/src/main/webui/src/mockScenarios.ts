import type { ParticipantSummary } from '@/data'
import {
  hideMockSystems,
  keepOnlyMockRequests,
  mockOnboardingDataSource as mock,
  resetMockOnboardingData,
  setMockParticipantSummaries,
} from '@/data/mock'
import { PARTICIPANT_ID } from '@/data/mock/participantFixtures'
import type { MockScenarios } from '@/mockToolbar'

/**
 * The participant portal's phases, pages and states for the mock toolbar. Names follow `CONVENTIONS.md` § Screen
 * names. All three phases are the same person, Arda, at a different point in their life with the register.
 */

/** The facts the phase and state predicates below are read from. */
export interface ParticipantSnapshot {
  readonly requestCount: number
  readonly participantStatus: ParticipantSummary['status'] | 'none'
  readonly systemCount: number
}

/** Fixture requests, by status: see `@basic-data-infrastructure/core-ui/data/mock/fixtures.ts`. */
const NEEDS_REVIEW_REQUEST = '11111111-1111-1111-1111-111111111111'
const SENT_BACK_REQUEST = '33333333-3333-3333-3333-333333333333'
const DECLINED_REQUEST = '55555555-5555-5555-5555-555555555555'
const APPROVED_REQUEST = '44444444-4444-4444-4444-444444444444'

async function suspendParticipant(): Promise<void> {
  keepOnlyMockRequests([APPROVED_REQUEST])
  // The mock does not cascade a participant's suspension to its systems the way the service does, so the seed does.
  for (const system of (await mock.listMySystems(PARTICIPANT_ID)) ?? []) {
    if (system.id) await mock.suspendMySystem(system.id, 'Participant suspended')
  }
  await mock.suspendParticipant(PARTICIPANT_ID, 'Membership fee unpaid')
}

const landing = {
  id: 'landing',
  label: 'Landing',
  path: '/participant',
  routeNames: ['participant-overview'],
  states: [{ id: 'default', label: 'Default', holds: () => true }],
} as const

const hasSystems = {
  id: 'has-systems',
  label: 'Has systems',
  holds: (snapshot: ParticipantSnapshot) => snapshot.systemCount > 0,
}

export const participantScenarios: MockScenarios<ParticipantSnapshot> = {
  reset: resetMockOnboardingData,

  async snapshot() {
    const [requests, participants] = await Promise.all([
      mock.listMyOnboardingRequests(),
      mock.listMyParticipants(),
    ])
    const sole = participants.length === 1 ? participants[0] : undefined
    const systems = sole?.participantId ? await mock.listMySystems(sole.participantId) : undefined
    return {
      requestCount: requests.length,
      participantStatus: sole?.status ?? 'none',
      systemCount: systems?.length ?? 0,
    }
  },

  phases: [
    {
      id: 'applicant',
      label: 'Applicant',
      icon: 'pi-file-edit',
      seed: () => setMockParticipantSummaries([]),
      holds: (snapshot) => snapshot.participantStatus === 'none',
      pages: [
        {
          id: 'requests',
          label: 'Requests',
          path: '/my-requests',
          routeNames: ['my-requests'],
          states: [
            {
              id: 'default',
              label: 'Default (one application)',
              seed: () => keepOnlyMockRequests([NEEDS_REVIEW_REQUEST]),
              holds: (snapshot) => snapshot.requestCount === 1,
            },
            {
              id: 'multiple',
              label: 'Multiple applications',
              seed: () => keepOnlyMockRequests([NEEDS_REVIEW_REQUEST, SENT_BACK_REQUEST, DECLINED_REQUEST]),
              holds: (snapshot) => snapshot.requestCount > 1,
            },
            {
              id: 'empty',
              label: 'Empty',
              seed: () => keepOnlyMockRequests([]),
              holds: (snapshot) => snapshot.requestCount === 0,
            },
          ],
        },
      ],
    },
    {
      id: 'participant',
      label: 'Participant',
      icon: 'pi-building',
      seed: () => keepOnlyMockRequests([APPROVED_REQUEST]),
      holds: (snapshot) => snapshot.participantStatus === 'Active',
      pages: [
        landing,
        {
          id: 'my-systems',
          label: 'My systems',
          path: '/participant/systems',
          routeNames: ['participant-systems'],
          states: [
            hasSystems,
            {
              id: 'empty',
              label: 'Empty',
              seed: () => hideMockSystems(PARTICIPANT_ID),
              holds: (snapshot) => snapshot.systemCount === 0,
            },
          ],
        },
      ],
    },
    {
      id: 'participant-suspended',
      label: 'Participant — suspended',
      icon: 'pi-pause-circle',
      seed: suspendParticipant,
      holds: (snapshot) => snapshot.participantStatus === 'Suspended',
      pages: [
        landing,
        {
          id: 'my-systems',
          label: 'My systems',
          path: '/participant/systems',
          routeNames: ['participant-systems'],
          states: [hasSystems],
        },
      ],
    },
  ],
}
