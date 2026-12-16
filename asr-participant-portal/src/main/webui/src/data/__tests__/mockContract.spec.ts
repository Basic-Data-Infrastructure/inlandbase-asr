import { beforeEach, describe, expect, it } from 'vitest'

import {
  mockOnboardingDataSource as mock,
  resetMockOnboardingData,
  seedMockAwaitingHolderRequests,
  seedMockBusyQueue,
  seedMockBusyRegister,
} from '@/data/mock'
import * as onboardingFixtures from '@/data/mock/fixtures'
import * as participantFixtures from '@/data/mock/participantFixtures'
import * as countryParticipants from '@/data/mock/countryParticipantFixtures'

import { describeViolations, loadOpenApiSnapshot, type JsonSchema } from './openApiContract'

/**
 * The mock data both portals render, held against the committed OpenAPI snapshot. The designer
 * designs in the mock, so a field only the mock has becomes a field in the design; this is where
 * that difference fails the build instead.
 *
 * Two surfaces: every exported fixture against the schema its type names, and every read of the
 * mock seam against the 200 body of the endpoint the real seam calls. The second catches shapes
 * the mock builds itself, which no fixture shows.
 */

const contract = loadOpenApiSnapshot()
const NOW = Date.parse('2026-08-04T09:00:00Z')

/** Frontend-only state the mock keeps on a queue row; the applicant view projects it out. */
const QUEUE_ROW_MOCK_ONLY = ['$[].awaitingHolderConfirmation']

/**
 * Backend asks: fields the admin participants list is designed with that `GET /v1/participants` does not send yet
 * (`ParticipantListAsks`). Named here so they stay visibly mock-only until the contract carries them.
 */
const PARTICIPANT_LIST_ASKS = ['$[].primaryIdentifier', '$[].userNames']

/**
 * Backend asks: fields the admin systems list is designed with that `GET /v1/systems` (without participantId) does
 * not send yet (`SystemListAsks`).
 */
const SYSTEM_LIST_ASKS = ['$[].operatedByAssociation', '$[].kind']

/** Backend ask: the system a participant's system event names, which the activity feed does not send yet. */
const PARTICIPANT_ACTIVITY_ASKS = ['$[].systemName']

interface FixtureCase {
  value: unknown
  schema: JsonSchema
  mockOnly?: readonly string[]
}

const list = (name: string): JsonSchema => ({ type: 'array', items: contract.schema(name) })
const record = (schema: JsonSchema): JsonSchema => ({ type: 'object', additionalProperties: schema })

/**
 * Every value a fixture module exports, by export name. A new export fails the coverage test
 * below until it is listed here or in {@link NOT_PAYLOAD}.
 */
const FIXTURES: Record<string, FixtureCase> = {
  buildOnboardingRequestFixtures: {
    value: onboardingFixtures.buildOnboardingRequestFixtures(NOW),
    schema: list('AdminOnboardingReqResp'),
  },
  buildBusyQueueFixtures: {
    value: onboardingFixtures.buildBusyQueueFixtures(NOW),
    schema: list('AdminOnboardingReqResp'),
  },
  buildAwaitingHolderRequest: {
    value: [onboardingFixtures.buildAwaitingHolderRequest(1, NOW)],
    schema: list('AdminOnboardingReqResp'),
    mockOnly: QUEUE_ROW_MOCK_ONLY,
  },
  buildHolderDeclinedRequest: {
    value: [onboardingFixtures.buildHolderDeclinedRequest(1, NOW)],
    schema: list('AdminOnboardingReqResp'),
    mockOnly: QUEUE_ROW_MOCK_ONLY,
  },
  buildInProgressRequest: {
    value: (['started', 'details', 'verified'] as const).map((stage) => onboardingFixtures.buildInProgressRequest(stage, NOW)),
    schema: list('AdminOnboardingReqResp'),
  },
  PARTICIPANT_PROFILE_FIXTURE: {
    value: participantFixtures.PARTICIPANT_PROFILE_FIXTURE,
    schema: contract.schema('ParticipantProfileResp'),
  },
  PARTICIPANT_PROFILE_FIXTURE_EMPTY: {
    value: participantFixtures.PARTICIPANT_PROFILE_FIXTURE_EMPTY,
    schema: contract.schema('ParticipantProfileResp'),
  },
  SECOND_PARTICIPANT_PROFILE_FIXTURE: {
    value: participantFixtures.SECOND_PARTICIPANT_PROFILE_FIXTURE,
    schema: contract.schema('ParticipantProfileResp'),
  },
  PARTICIPANT_PROFILES_BY_ID: {
    value: participantFixtures.PARTICIPANT_PROFILES_BY_ID,
    schema: record(contract.schema('ParticipantProfileResp')),
  },
  PARTICIPANT_SUMMARIES_SINGLE: {
    value: participantFixtures.PARTICIPANT_SUMMARIES_SINGLE,
    schema: list('ParticipantSummaryResp'),
  },
  PARTICIPANT_SUMMARIES_MULTI: {
    value: participantFixtures.PARTICIPANT_SUMMARIES_MULTI,
    schema: list('ParticipantSummaryResp'),
  },
  ALL_PARTICIPANT_SUMMARIES: {
    value: participantFixtures.ALL_PARTICIPANT_SUMMARIES,
    schema: list('ParticipantSummaryResp'),
    mockOnly: PARTICIPANT_LIST_ASKS,
  },
  buildBusyRegisterSummaries: {
    value: participantFixtures.buildBusyRegisterSummaries(NOW),
    schema: list('ParticipantSummaryResp'),
    mockOnly: PARTICIPANT_LIST_ASKS,
  },
  buildBusyRegisterProfiles: {
    value: participantFixtures.buildBusyRegisterProfiles(NOW),
    schema: record(contract.schema('ParticipantProfileResp')),
  },
  PARTICIPANT_ACTIVITY_FIXTURE: {
    value: participantFixtures.PARTICIPANT_ACTIVITY_FIXTURE,
    schema: record(list('ParticipantActivityResp')),
  },
  buildAssociationProfile: {
    value: participantFixtures.buildAssociationProfile(NOW),
    schema: contract.schema('ParticipantProfileResp'),
  },
  SYSTEM_CREATED_AT: {
    value: participantFixtures.SYSTEM_CREATED_AT,
    schema: record(contract.schema('Instant')),
  },
  countryParticipantProfile: {
    value: countryParticipants.COUNTRY_PARTICIPANTS.map(countryParticipants.countryParticipantProfile),
    schema: list('ParticipantProfileResp'),
  },
  countryParticipantSummary: {
    value: countryParticipants.COUNTRY_PARTICIPANTS.map(countryParticipants.countryParticipantSummary),
    schema: list('ParticipantSummaryResp'),
  },
  countryParticipantListItem: {
    value: countryParticipants.COUNTRY_PARTICIPANTS.map(countryParticipants.countryParticipantListItem),
    schema: list('ParticipantSummaryResp'),
    mockOnly: PARTICIPANT_LIST_ASKS,
  },
  countryParticipantActivity: {
    value: countryParticipants.COUNTRY_PARTICIPANTS.flatMap(countryParticipants.countryParticipantActivity),
    schema: list('ParticipantActivityResp'),
    mockOnly: PARTICIPANT_ACTIVITY_ASKS,
  },
}

/** Exports that are not a payload: ids the fixtures and specs share. */
const NOT_PAYLOAD = new Set(['IN_PROGRESS_REQUEST_ID', 'PARTICIPANT_ID', 'SECOND_PARTICIPANT_ID', 'MOCK_ADMIN_USER_ID', 'ASSOCIATION_PARTICIPANT_ID'])

describe('mock fixtures against the OpenAPI snapshot', () => {
  it('checks every exported fixture', () => {
    const exported = [...Object.keys(onboardingFixtures), ...Object.keys(participantFixtures)]

    const unchecked = exported.filter((name) => !(name in FIXTURES) && !NOT_PAYLOAD.has(name))

    expect(unchecked, 'list each new fixture export in FIXTURES, with the schema its type names').toEqual([])
  })

  it.each(Object.entries(FIXTURES))('%s matches the contract', (_name, { value, schema, mockOnly }) => {
    const violations = contract.validate(value, schema, { mockOnly })

    expect(violations, describeViolations(violations)).toEqual([])
  })
})

/**
 * One read of the mock seam: what it returned, and the 200 body of the endpoint the real seam
 * (`@/data/api`) calls for that method. Where that body is a `oneOf` of caller views, the read is
 * held to the one view it stands for, so an admin read cannot pass as the applicant shape.
 */
interface SeamRead {
  read: string
  endpoint: string
  body: JsonSchema
  value: unknown
  mockOnly?: readonly string[]
}

const ADMIN_VIEW = contract.schema('AdminOnboardingReqResp')
const APPLICANT_VIEW = contract.schema('OnboardingReqResp')

async function seamReads(): Promise<SeamRead[]> {
  const reads: SeamRead[] = []
  const take = async <T>(
    read: string,
    path: string,
    value: Promise<T>,
    body?: JsonSchema,
    mockOnly?: readonly string[],
  ): Promise<T> => {
    const resolved = await value
    if (resolved !== undefined) {
      reads.push({ read, endpoint: `GET ${path}`, body: body ?? contract.responseSchema('get', path), value: resolved, mockOnly })
    }
    return resolved
  }

  const requests = await take('listOnboardingRequests', '/v1/onboarding-requests', mock.listOnboardingRequests())
  for (const { id } of requests) {
    await take(`getOnboardingRequest(${id})`, '/v1/onboarding-requests/{requestId}', mock.getOnboardingRequest(id!), ADMIN_VIEW)
    await take(`getEvaluation(${id})`, '/v1/onboarding-requests/{requestId}/evaluation', mock.getEvaluation(id!))
    await take(`getLatestEnrichmentRun(${id})`, '/v1/onboarding-requests/{requestId}/enrichment-run', mock.getLatestEnrichmentRun(id!))
    await take(`listNotes(${id})`, '/v1/onboarding-requests/{requestId}/notes', mock.listNotes(id!))
    await take(`listActivity(${id})`, '/v1/onboarding-requests/{requestId}/activity', mock.listActivity(id!))
  }
  const mine = await take('listMyOnboardingRequests', '/v1/onboarding-requests/mine', mock.listMyOnboardingRequests())
  for (const { id } of mine) {
    await take(`getMyOnboardingRequest(${id})`, '/v1/onboarding-requests/{requestId}', mock.getMyOnboardingRequest(id!), APPLICANT_VIEW)
  }
  await take('listRecentActivity', '/v1/onboarding-requests/activity', mock.listRecentActivity(50))
  await take('listBackgroundTasks', '/v1/background-tasks', mock.listBackgroundTasks())
  await take('getOnboardingSettings', '/v1/onboarding/settings', mock.getOnboardingSettings())
  await take('listTermsAndConditions', '/v1/terms-and-conditions', mock.listTermsAndConditions())
  await take('getCurrentTerms', '/v1/terms-and-conditions/current', mock.getCurrentTerms('nl'))

  await take('listMyParticipants', '/v1/participants/mine', mock.listMyParticipants())
  const participants = await take(
    'listAllParticipants',
    '/v1/participants',
    mock.listAllParticipants(),
    undefined,
    PARTICIPANT_LIST_ASKS,
  )
  for (const { participantId: id } of participants) {
    await take(`getParticipantProfile(${id})`, '/v1/participants/{participantId}', mock.getParticipantProfile(id!))
    await take(`getParticipantProfileForAdmin(${id})`, '/v1/participants/{participantId}', mock.getParticipantProfileForAdmin(id!))
    await take(`listParticipantActivity(${id})`, '/v1/participants/{participantId}/activities', mock.listParticipantActivity(id!))
    await take(`listMySystems(${id})`, '/v1/systems', mock.listMySystems(id!))
  }
  const systems = await take('listAllSystems', '/v1/systems', mock.listAllSystems(), undefined, SYSTEM_LIST_ASKS)
  for (const { id } of systems) {
    await take(`getMySystemDetails(${id})`, '/v1/systems/{id}', mock.getMySystemDetails(id!))
    await take(`getSystemAuditTrail(${id})`, '/v1/systems/{id}/audit-trail', mock.getSystemAuditTrail(id!))
  }
  return reads
}

function failuresOf(reads: readonly SeamRead[]): string[] {
  return reads.flatMap(({ read, endpoint, body, value, mockOnly }) => {
    const violations = contract.validate(value, body, { mockOnly })
    return violations.length ? [`${read} → ${endpoint}\n${describeViolations(violations)}`] : []
  })
}

describe('mock seam reads against the OpenAPI snapshot', () => {
  beforeEach(() => resetMockOnboardingData())

  // A backend ask: no endpoint lists users yet, so the mock's users (the admin users page) are held to no contract.
  // When this fails, the contract has one: add `listAllUsers` to `seamReads` and let the generated schema replace the
  // hand-written user types.
  it('has no users endpoint yet to hold the mock users to', () => {
    expect(() => contract.responseSchema('get', '/v1/users')).toThrow()
  })

  it('answers every read with a body the endpoint could send', async () => {
    const failures = failuresOf(await seamReads())

    expect(failures, failures.join('\n\n')).toEqual([])
  })

  it('validates populated notes, enrichment reports and both background-import states', async () => {
    const requests = await mock.listOnboardingRequests()
    for (const { id } of requests) {
      await mock.addNote(id, 'Contract coverage note')
      await mock.enrichNow(id)
    }
    await mock.importOnboardingRequests(new File(['mock spreadsheet'], 'contract-coverage.xlsx'))

    const runningReads = await seamReads()
    const finishedReads = await seamReads()
    const notes = runningReads.filter(({ read }) => read.startsWith('listNotes('))
    const enrichment = runningReads.filter(({ read }) => read.startsWith('getLatestEnrichmentRun('))
    const tasks = [runningReads, finishedReads].map((reads) => reads.find(({ read }) => read === 'listBackgroundTasks'))

    expect(requests.length).toBeGreaterThan(0)
    expect(notes).toHaveLength(requests.length)
    for (const { value } of notes) {
      expect(value).toEqual(expect.arrayContaining([expect.objectContaining({ text: 'Contract coverage note' })]))
    }
    expect(enrichment).toHaveLength(requests.length)
    expect(enrichment.map(({ value }) => value)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ status: 'SUCCEEDED' }),
        expect.objectContaining({
          status: 'FAILED',
          enricherOutcomes: expect.arrayContaining([expect.objectContaining({ outcome: 'FAILED' })]),
        }),
      ]),
    )
    expect(tasks[0]?.value).toEqual(expect.arrayContaining([expect.objectContaining({ state: 'RUNNING' })]))
    expect(tasks[1]?.value).toEqual(expect.arrayContaining([expect.objectContaining({ state: 'SUCCEEDED' })]))

    const failures = failuresOf([...runningReads, ...finishedReads])
    expect(failures, failures.join('\n\n')).toEqual([])
  })

  it('answers every read with the busy queue seeded, so the design state stays one the service could send', async () => {
    seedMockBusyQueue()

    const failures = failuresOf(await seamReads())

    expect(failures, failures.join('\n\n')).toEqual([])
  })

  it('answers every read with the busy register seeded, so the design state stays one the service could send', async () => {
    seedMockBusyRegister()

    const failures = failuresOf(await seamReads())

    expect(failures, failures.join('\n\n')).toEqual([])
  })

  it('keeps the queue row marker out of the admin reads, and in the applicant read that sends it', async () => {
    const [seeded] = seedMockAwaitingHolderRequests(1)

    const failures = failuresOf(await seamReads())
    const applicantOne = await mock.getMyOnboardingRequest(seeded.id!)

    expect(failures, failures.join('\n\n')).toEqual([])
    expect(applicantOne?.awaitingHolderConfirmation).toBe(true)
  })

  it('reads systems after one is created, so a system the mock builds is checked too', async () => {
    const created = await mock.createMySystem(participantFixtures.PARTICIPANT_ID, 'Created in the mock')

    const listed = await mock.listMySystems(participantFixtures.PARTICIPANT_ID)
    const details = await mock.getMySystemDetails(created.id!)

    const violations = [
      ...contract.validate(listed, contract.responseSchema('get', '/v1/systems')),
      ...contract.validate(details, contract.responseSchema('get', '/v1/systems/{id}')),
    ]
    expect(details?.createdAt, 'a created system has a creation date on its detail page').toBeDefined()
    expect(violations, describeViolations(violations)).toEqual([])
  })
})
