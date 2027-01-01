import type { FieldOption, IntakeCountry, IntakeDescriptor, OnboardingDataSource } from '..'
import { ImportFileError, ImportValidationError } from '../importErrors'
import { applyDevSeedReview, buildDevSeedRequests, DEV_SEED_FAILED_ENRICHMENT_ID } from './devSeedFixtures'
import { APPLICANT_TAGGED_REQUEST_IDS, buildApplicantTaggedRequests } from './applicantTaggedRequests'
import { ApiError, ConflictError, ValidationError } from '../api'
import ctnCheckSets from './ctn-check-sets.json'
import type {
  AdminOnboardingRequest,
  AdmissionSummary,
  AssessmentChange,
  AssessmentOverride,
  AssessmentInfoRequest,
  AssessmentOutcome,
  ParticipantAssessment,
  CheckOverride,
  CheckResult,
  AttributeRequirement,
  EnrichmentRun,
  Evaluation,
  Evidence,
  EvidenceUploadKind,
  Identifier,
  BackgroundTask,
  ImportAccepted,
  Judgement,
  JudgementVerdict,
  OnboardingActivity,
  OnboardingNote,
  OnboardingRequest,
  OnboardingSettings,
  ParticipantActivity,
  ParticipantTermination,
  ParticipantActivityItem,
  ParticipantDetailAsks,
  ParticipantProfile,
  ParticipantSummary,
  ParticipantListItem,
  RecentActivity,
  Rollup,
  TermsAndConditions,
  System,
  SystemDetails,
  SystemKind,
  SystemListItem,
  SystemAuditEntry,
  UserCredential,
  UserListItem,
  ParticipantUsers,
  ParticipantUser,
  ParticipantInvite,
  ParticipantUserChange,
  ParticipantUserEvent,
} from '../types'
import { DEACTIVATION_REASON_MAX_LENGTH, hasParticipantAdminRights } from '../types'
import { buildUsers } from './userFixtures'
import { invitationExpiry, participantUsersFor, VIEWER_ID, VIEWER_NAME, type MockViewer } from './participantUserFixtures'
import { mockAuditCaller } from './auditCaller'
import { NORTH_SEA, NORTH_SEA_PEOPLE, northSeaSystems } from './northSeaFixture'
import {
  ADMISSION_ADDRESS,
  ASSESSMENT_STORY,
  ASSESSOR_NAME,
  DEREGISTERED_ON,
  DESIGN_ASSESSMENT,
  DESIGN_ASSESSMENT_REVIEW,
  LEI_OVERRIDE,
  SEPTEMBER_REASSESSMENT,
  storyOf,
  type AssessmentCountry,
  type AssessmentScenario,
  type AssessmentStory,
  NEW_VAT_NUMBER,
} from './assessmentFixtures'
import { mockPdf } from './mockPdf'

import {
  approvalBlocks,
  isNotGood,
  overridableApprovalBlocks,
} from '../../lib/checkSeverityRules'
import { statesAllowing } from '../../lib/onboardingLifecycle'
import { isPendingDecision } from '../../lib/requestQueue'
import { isReminderEligible } from '../../lib/requestMarkers'
import { systemAuditPayload } from '../../lib/systemAuditPresentation'
import { IMPORT_OUTCOME } from '../../lib/bulkImportOutcome'
import { MANDATE_EVIDENCE_TYPE, REGISTER_EXTRACT_DOCUMENT, registerExtractIdentifierId } from '../../lib/wizardVerification'

import {
  buildAwaitingHolderRequest,
  buildHolderDeclinedRequest,
  buildBusyQueueFixtures,
  buildInProgressRequest,
  buildOnboardingRequestFixtures,
  type InProgressStage,
  type InProgressCountry,
  MOCK_ADMIN_USER_ID,
  type MockQueueRow,
} from './fixtures'
import {
  ALL_PARTICIPANT_SUMMARIES,
  ASSOCIATION_PARTICIPANT_ID,
  buildAssociationProfile,
  buildBusyRegisterProfiles,
  buildBusyRegisterSummaries,
  PARTICIPANT_ACTIVITY_FIXTURE,
  PARTICIPANT_PROFILES_BY_ID,
  PARTICIPANT_SUMMARIES_SINGLE,
  SYSTEM_CREATED_AT,
} from './participantFixtures'
import {
  DESIGN_ASKS,
  DESIGN_EVIDENCE,
  DESIGN_EXTRACT_NOTE_TEXT,
  DESIGN_ONBOARDING_REQUEST_ID,
  DESIGN_SUSPENSION,
  DESIGN_SYSTEM_ACTIVITY,
  DESIGN_USER_NAMES,
  MANY_DESIGN_USER_NAMES,
  DESIGN_OWN_ADDRESS,
  designAddressChange,
  designParticipantActivity,
  designParticipantProfile,
  designParticipantUserActivity,
  designSystemAuditTrail,
  manyDesignSystems,
} from './participantDetailFixtures'
import { PARTICIPANT_ID as DESIGN_PARTICIPANT_ID } from './participantFixtures'
import {
  COUNTRY_PARTICIPANTS,
  countryParticipantActivity,
  countryParticipantAsks,
  countryParticipantDocument,
  countryParticipantListItem,
  countryParticipantProfile,
  countryParticipantSummary,
  type CountryParticipant,
} from './countryParticipantFixtures'
import { tagNote } from '../../lib/documentNotes'
import {
  adminOnboardingRequest,
  checkResult,
  legalEntity,
  participantIdentifier,
  participantProfile,
  evidence as evidenceRow,
  onboardingActivity,
  participantActivity,
  recentActivity,
  systemAuditEntry,
} from './wire'
import {
  applyReviewOutcome,
  applyReviewScenario,
  countryScheme,
  DOCUMENT_KIND_DETAIL,
  EUID_SCHEME,
  ID_COPY_DETAIL,
  isManualIdScenario,
  isRegisterFailedScenario,
  registerExtract,
  reviewDocument,
  REVIEW_DE_REQUEST_ID,
  REVIEW_NL_REQUEST_ID,
  type ReviewAnswersSeed,
  type ReviewOutcome,
  type ReviewScenario,
} from './reviewScenarios'
import { MOCK_REGISTER_COURTS } from './registerIdentifier'
import { buildRegisterChecks, type MockRegisterCheck } from './registerChecks'

export { MOCK_REGISTER_COURTS, mintedRegisterIdentifier, type IdentifierUri } from './registerIdentifier'

/** The deterministic participant id the mock admits every applicant as. */
const MOCK_PARTICIPANT_ID = '00000000-0000-4000-8000-000000000001'

const MOCK_ADMIN_NAME = 'Anneke Boekeloo-van der Smit'

/**
 * Mock implementation of the onboarding data seam (TDR-CORE-0010 Phase 1): an
 * in-memory queue seeded from the static fixtures so admin-portal screens can
 * be built — and their lifecycle flows exercised — before asr-service is wired
 * up. Kept behind the seam so it also serves as the Playwright fixture point
 * after coupling. Guards mirror the contract's 409s: illegal transitions
 * reject instead of silently succeeding, so screens are forced to gate their
 * actions on status exactly like they will against the real API.
 */

const clone = <T>(value: T): T => structuredClone(value)

const daysAgo = (days: number) =>
  new Date(Date.parse('2026-08-04T09:00:00Z') - days * 86_400_000).toISOString()

/**
 * The mock's one backing store, admin-shaped: it stands in for the real
 * database row, which every role reads a projection of. The applicant
 * (`mine`/byId-as-owner/intake) surface must never leak the flag trio or the
 * reminder pair, so those reads go through {@link toApplicantView} rather
 * than returning a queue row directly, mirroring the backend's
 * `OnboardingReqResp`/`AdminOnboardingReqResp` factories.
 */
/**
 * The fixtures, plus the dev preview's demo companies and the three requests the wizard sent fully tagged, when a
 * person looks at the mock (not in unit tests), so the queue reads like the environment testers use. Tests keep the
 * small fixture set their counts are written against.
 */
function seedQueue(): MockQueueRow[] {
  const fixtures = buildOnboardingRequestFixtures()
  return import.meta.env.MODE === 'test'
    ? fixtures
    : [...buildApplicantTaggedRequests(), ...fixtures, ...buildDevSeedRequests()]
}

let queue: MockQueueRow[] = seedQueue()

/** Strips the admin-only annotations a queue row carries, for the applicant-facing reads. */
function toApplicantView(row: MockQueueRow): OnboardingRequest {
  return {
    id: row.id,
    status: row.status,
    createdAt: row.createdAt,
    submittedAt: row.submittedAt,
    updatedAt: row.updatedAt,
    lastDecidedAt: row.lastDecidedAt,
    legalName: row.legalName,
    identifiers: row.identifiers,
    applicantName: row.applicantName,
    applicantEmail: row.applicantEmail,
    street: row.street,
    houseNumber: row.houseNumber,
    addition: row.addition,
    postalCode: row.postalCode,
    city: row.city,
    countryCode: row.countryCode,
    intakeCountry: row.intakeCountry,
    participantId: row.participantId,
    applicantUserId: row.applicantUserId,
    lastDecisionNote: row.lastDecisionNote,
    warning: row.warning,
    termsAndConditionsSigned: row.termsAndConditionsSigned,
    evidenceDetails: row.evidenceDetails,
    rollup: row.rollup,
    representativeRole: row.representativeRole,
    representativePhone: row.representativePhone,
    website: row.website,
    awaitingHolderConfirmation: row.awaitingHolderConfirmation ?? false,
    cancellationReason: row.cancellationReason,
  }
}

/**
 * Old Harbour Traders NV — the one fixture request whose Enrichment Run is always FAILED, with a `failedStep` on its
 * outcome, so dev mode shows the enrichment-failure banner rendering a localized step name rather than a raw
 * `getName()` value. Chosen because it is never mounted or asserted on by a vitest spec: every other fixture request
 * is, and a spec that mounts a request drives {@link enrichNow} on mount, so giving one of those a standing FAILED
 * result would flip an existing, unrelated assertion.
 */
const FAILED_ENRICHMENT_REQUEST_ID = '88888888-8888-8888-8888-888888888888'

/** The always-FAILED Enrichment Run {@link enrichNow} records for {@link FAILED_ENRICHMENT_REQUEST_ID}. */
function failedEnrichmentRunFixture(): EnrichmentRun {
  return {
    id: mintEnrichmentRunId(),
    trigger: 'MANUAL',
    status: 'FAILED',
    failureReason: 'BeReviewEnricher: register unreachable',
    blockedWrites: [],
    enricherOutcomes: [
      {
        enricher: 'BeReviewEnricher',
        outcome: 'FAILED',
        failureReason: 'register unreachable',
        failedStep: 'BeKboEnricher',
      },
    ],
    ranAt: new Date().toISOString(),
  }
}

/**
 * Returns a SUCCEEDED run for every seeded request past review, as the service ran one before deciding it.
 *
 * @implNote The requests still in review get theirs from the enrichNow their details screen drives on mount.
 */
function seededEnrichmentRuns(requests: readonly MockQueueRow[]): Map<string, EnrichmentRun> {
  const decided = requests.filter(
    (request) => request.submittedAt && ['Approved', 'Archived', 'Declined', 'Cancelled'].includes(request.status ?? ''),
  )
  return new Map(
    decided.map((request) => [
      request.id!,
      {
        id: `seeded-run-${request.id}`,
        trigger: 'MANUAL',
        status: 'SUCCEEDED',
        failureReason: null,
        blockedWrites: [],
        enricherOutcomes: [],
        ranAt: request.submittedAt!,
      },
    ]),
  )
}

let enrichmentRuns = seededEnrichmentRuns(queue)

/** A request's free-text admin notes (COMP-423), newest first, keyed by request id; `[]`/unset when none. */
let notesByRequestId = new Map<string, OnboardingNote[]>()

/**
 * The live admin judgement per request and check id: at most one per pair,
 * exactly like the service's own single live judgement row —
 * `expireJudgement` clears the slot, `recordJudgement` refuses while one
 * already stands (a `ConflictError`, mirroring the real expire-then-record
 * rule) and fills it otherwise. A check's own outcome (`evaluationFor` below)
 * is derived from this map, never persisted as a separate "outcome" field —
 * recording a judgement is the only write; the checklist's outcome always
 * follows it.
 */
let judgementsByRequest = new Map<string, Map<string, Judgement>>()

/** Uploaded bytes last for this mock session, so previews show the chosen file. */
// On globalThis: the dev server can load this module twice (through the package name and through its own path), and an
// upload filed by one copy must still show its page through the other.
const uploadedDocumentBytes: Map<string, File> = ((globalThis as { __mockUploadedDocumentBytes?: Map<string, File> })
  .__mockUploadedDocumentBytes ??= new Map<string, File>())

/**
 * Mock only: the documents an administrator linked as evidence to a review answer, per request and per
 * answer's subject (a check id, or `step-<n>`). The service has no such link yet.
 */
let reviewDocumentLinks = new Map<string, Map<string, string[]>>()

/** The administrator a mock judgement names: the same one its activity entry names, so the two never disagree. */
const MOCK_JUDGE = { id: MOCK_ADMIN_USER_ID, name: MOCK_ADMIN_NAME, resolution: 'Known' } as const

/**
 * A request's live judgements as the admin read carries them: one `AdminJudgement` evidence row
 * each, with the details the service's `AdminJudgementEvidenceDetailsProvider` fills in.
 */
function judgementRows(requestId: string): Evidence[] {
  return [...(judgementsByRequest.get(requestId)?.values() ?? [])].map((judgement) => evidenceRow({
    id: judgement.evidenceId,
    type: 'AdminJudgement',
    validationStatus: judgement.verdict,
    source: 'ByAdmin',
    createdAt: judgement.judgedAt,
    createdBy: MOCK_JUDGE,
    details: { judgedBy: MOCK_JUDGE, judgedAt: judgement.judgedAt, rationale: judgement.rationale },
  }))
}

/**
 * The seeded request that shows preview without a configured register lookup.
 *
 * @implNote It has no register extract, so its register checks stay PENDING
 * with `awaitingStep` `not-configured`, and an enrichNow adds nothing. The
 * admin has already flagged its company decision. The other seeded requests
 * show the happy path; this one keeps the unhappy one in front of the designer.
 */
export const STUCK_ENRICHMENT_REQUEST_ID = '12121212-1212-4121-8121-121212121212'

/** The admin answers the seed starts with: only the stuck request has one, its company decision flagged. */
function seededDecisionAnswers(): Map<string, Map<string, 'Verified' | 'Rejected'>> {
  return new Map([[STUCK_ENRICHMENT_REQUEST_ID, new Map([['valid-registered-company', 'Rejected' as const]])]])
}

/**
 * The admin's answers to the acceptance decisions, per request and decision id
 * (COMP-896). Held here rather than derived from the checks: the answer is the
 * admin's own judgement, persisted between visits and revisable, so the mock
 * has to remember it exactly like the `onboarding_decision_attribute` row the
 * service upserts. A decision absent from the inner map is unanswered, which
 * the evaluation reads out as `Pending`.
 */
let decisionAnswers = seededDecisionAnswers()

/**
 * The Approved register extract each enrichNow's lookup recorded, per request id.
 *
 * @implNote The service records the lookup's answer as a new register extract.
 * The mock keeps it here, off the document list, because a row added on every
 * mount would shift the document-list specs. evaluationFor weighs it against
 * the extracts on file by its `createdAt`, like any other extract.
 */
let lookupExtracts = new Map<string, Evidence>()

/**
 * The requests the mock toolbar reshaped into one of the three-step review states, by request id. Only these read
 * {@link reviewEvaluationFor}, whose checks follow the real NL/DE evaluators; every other request keeps the older
 * stub checklist its specs pin.
 */
let reviewScenarios = new Map<string, ReviewScenario>()
/** How often each request was enriched since the mock toolbar last seeded its review state. */
const enrichCallsSinceSeed = new Map<string, number>()
/**
 * What the service's review enrichment records on opening a Dutch or Belgian request: the register's extract on its
 * identifier, when it has none yet. Germany has no register the service can query.
 */
function fetchRegisterExtract(requestId: string): void {
  const row = queue.find((candidate) => candidate.id === requestId)
  const identifier = row?.identifiers?.[0]
  if (!row || !identifier || row.intakeCountry === 'DE') return
  if ((identifier.evidences ?? []).some((evidence) => evidence.type === 'RegisterExtract' && !evidence.supersededAt)) return
  identifier.evidences = [registerExtract(row, Date.now()), ...(identifier.evidences ?? [])]
}

/** One enrichment run of the mock's enrichNow, after the request was found. */
async function enrichRun(requestId: string): Promise<void> {
  // The first run is the page's own on opening; a later one is the administrator fetching again. That one takes a
  // moment, as a real register call does (not under test), and fails in the register-down review state.
  const fetchedAgain = (enrichCallsSinceSeed.get(requestId) ?? 0) > 0
  enrichCallsSinceSeed.set(requestId, (enrichCallsSinceSeed.get(requestId) ?? 0) + 1)
  if (fetchedAgain && import.meta.env.MODE !== 'test') await new Promise((resolve) => setTimeout(resolve, 1500))
  const scenarioNow = reviewScenarios.get(requestId)
  // register-down: the first fetch worked, fetching again fails. register-failed: the KvK never answered, so no
  // extract arrived on opening and none arrives on fetching again.
  if ((fetchedAgain && scenarioNow === 'register-down') || isRegisterFailedScenario(scenarioNow)) {
    enrichmentRuns.set(requestId, {
      id: mintEnrichmentRunId(),
      trigger: 'MANUAL',
      status: 'FAILED',
      failureReason: 'register unreachable',
      blockedWrites: [],
      enricherOutcomes: [],
      ranAt: new Date().toISOString(),
    })
    return
  }
  if (requestId === FAILED_ENRICHMENT_REQUEST_ID) {
    enrichmentRuns.set(requestId, failedEnrichmentRunFixture())
    return
  }
  if (reviewEverywhere && requestId === DEV_SEED_FAILED_ENRICHMENT_ID) {
    // The dev preview's forced-error KvK number: the register lookup fails, so no extract arrives.
    enrichmentRuns.set(requestId, {
      id: mintEnrichmentRunId(),
      trigger: 'MANUAL',
      status: 'FAILED',
      failureReason: 'CtnNlReviewEnricher: KvK returned an error for this number',
      blockedWrites: [],
      enricherOutcomes: [
        { enricher: 'CtnNlReviewEnricher', outcome: 'FAILED', failureReason: 'KvK returned an error', failedStep: 'NlKvkEnricher' },
      ],
      ranAt: new Date().toISOString(),
    })
    return
  }
  if (reviewEverywhere) fetchRegisterExtract(requestId)
  enrichmentRuns.set(requestId, {
    id: mintEnrichmentRunId(),
    trigger: 'MANUAL',
    status: 'SUCCEEDED',
    failureReason: null,
    blockedWrites: [],
    enricherOutcomes: [],
    ranAt: new Date().toISOString(),
  })
}

/** Requests {@link seedMockReviewOutcomes} gave a review by their status; they read the three-step checklist too. */
let reviewOutcomes = new Set<string>()
/**
 * Set once the admin mock toolbar seeded every request's review (a person looking at the mock, never a unit test):
 * from then on every request reads {@link reviewEvaluationFor}, the country's own checks, and opening one fetches its
 * register extract the way the service's enrichment does.
 */
let reviewEverywhere = false

/**
 * A request's real, recorded activity feed (COMP-424), newest first, keyed by request id — genuinely recorded
 * events, not values re-derived from the request's current status (the real backend's own distinction). Every
 * lifecycle/marker verb below pushes its own entry; {@link listActivity} seeds the one baseline `created` entry on
 * first read for a request nothing else has touched yet.
 */
let activityLog = new Map<string, OnboardingActivity[]>()

/** The request already decided at load time whose decision the browser mock shows as the system's own, not an admin's. */
const SYSTEM_DECIDED_MOCK_REQUEST = '77777777-7777-7777-7777-777777777777'

/**
 * In the browser mock, a request that is already Approved, Declined, Archived or Sent back at load time gets the feed
 * event of that decision, so the details banner can name who took it. Unit tests keep the bare `created` feed they were
 * written for.
 */
function seededDecisionEvent(request: MockQueueRow): OnboardingActivity | undefined {
  if (import.meta.env.MODE === 'test') return undefined
  const kind = ({ Approved: 'approved', Declined: 'declined', Archived: 'archived', SentBack: 'sent-back' } as const)[
    request.status as 'Approved' | 'Declined' | 'Archived' | 'SentBack'
  ]
  if (!kind) return undefined
  const bySystem = request.id === SYSTEM_DECIDED_MOCK_REQUEST
  return onboardingActivity({
    kind,
    actor: bySystem ? null : MOCK_ADMIN_USER_ID,
    actorName: bySystem ? null : MOCK_ADMIN_NAME,
    occurredAt: request.lastDecidedAt ?? request.updatedAt ?? new Date().toISOString(),
    reason: request.lastDecisionNote,
  })
}

/**
 * Who started the request, as they named themselves in Step 1 of the wizard. An invited applicant who has not begun
 * has given no name yet. Unit tests keep the bare `created` feed, as in {@link seededDecisionEvent}.
 */
function seededRequestor(request: MockQueueRow): Pick<OnboardingActivity, 'actorName'> | undefined {
  if (import.meta.env.MODE === 'test' || request.status === 'Created' || !request.applicantName) return undefined
  return { actorName: request.applicantName }
}

/** Records one activity event (COMP-424), newest first. Test-only seam: {@link setMockActivity}. */
function recordActivity(
  requestId: string,
  kind: string,
  reason?: string,
  override?: Partial<Pick<OnboardingActivity, 'overrideReason' | 'overriddenCheckIds' | 'verdictReason'>>,
): void {
  const log = activityLog.get(requestId) ?? []
  log.unshift(
    onboardingActivity({
      kind,
      actor: MOCK_ADMIN_USER_ID,
      actorName: MOCK_ADMIN_NAME,
      actorResolution: 'Known',
      occurredAt: new Date().toISOString(),
      reason: reason ?? null,
      ...override,
    }),
  )
  activityLog.set(requestId, log)
}

/**
 * A participant's real, recorded activity feed (COMP-977), newest first, keyed by participant id — seeded from
 * {@link PARTICIPANT_ACTIVITY_FIXTURE} for a participant already `Suspended` at fixture load time, then extended by
 * {@link suspendParticipant}/{@link reactivateParticipant} below.
 */
let participantActivityLog = seedParticipantActivity()

function seedParticipantActivity(): Map<string, ParticipantActivity[]> {
  return new Map(Object.entries(clone(PARTICIPANT_ACTIVITY_FIXTURE)))
}

/** Records one participant activity event (COMP-977), newest first. */
function recordParticipantActivity(
  participantId: string,
  kind: string,
  reason?: string,
  motivation?: string,
): void {
  const log = participantActivityLog.get(participantId) ?? []
  log.unshift(
    participantActivity({
      kind,
      actor: MOCK_ADMIN_USER_ID,
      actorName: MOCK_ADMIN_NAME,
      actorResolution: 'Known',
      occurredAt: new Date().toISOString(),
      reason: reason ?? null,
      motivation: motivation ?? null,
    }),
  )
  participantActivityLog.set(participantId, log)
}

/** A real transition's own kind: its target status, lowercased and hyphenated, mirroring the backend's mapping. */
function kindFromStatus(status: OnboardingRequest['status']): string {
  // The feed's kinds are kebab-case: SentBack is 'sent-back', NeedsReview 'needs-review'.
  return (status ?? '').replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase().replace(/_/g, '-')
}

let mintedNotes = 0
const mintNoteId = () => `44444444-0000-4000-8000-${String(++mintedNotes).padStart(12, '0')}`

let mintedEnrichmentRuns = 0
const mintEnrichmentRunId = () =>
  `55555555-0000-4000-8000-${String(++mintedEnrichmentRuns).padStart(12, '0')}`

/** One current version per language, plus an older inactive one, so the admin table shows both states. */
const seedTerms = (): TermsAndConditions[] => [
  {
    id: '77777777-0000-4000-8000-000000000001',
    version: '2.0.0',
    locale: 'en',
    isCurrent: true,
    documentId: '66666666-0000-4000-8000-000000000001',
    fileName: 'terms_en_2.0.0.pdf',
    createdAt: new Date('2026-01-01T00:00:00Z').toISOString(),
  },
  {
    id: '77777777-0000-4000-8000-000000000002',
    version: '2.0.0',
    locale: 'nl',
    isCurrent: true,
    documentId: '66666666-0000-4000-8000-000000000002',
    fileName: 'voorwaarden_nl_2.0.0.pdf',
    createdAt: new Date('2026-01-01T00:00:00Z').toISOString(),
  },
  {
    id: '77777777-0000-4000-8000-000000000003',
    version: '2.0.0',
    locale: 'de',
    isCurrent: true,
    documentId: '66666666-0000-4000-8000-000000000003',
    fileName: 'agb_de_2.0.0.pdf',
    createdAt: new Date('2026-01-01T00:00:00Z').toISOString(),
  },
  {
    id: '77777777-0000-4000-8000-000000000101',
    version: '1.0.0',
    locale: 'en',
    isCurrent: false,
    documentId: '66666666-0000-4000-8000-000000000101',
    fileName: 'terms_en_1.0.0.pdf',
    createdAt: new Date('2025-10-01T00:00:00Z').toISOString(),
  },
  {
    id: '77777777-0000-4000-8000-000000000102',
    version: '1.0.0',
    locale: 'nl',
    isCurrent: false,
    documentId: '66666666-0000-4000-8000-000000000102',
    fileName: 'voorwaarden_nl_1.0.0.pdf',
    createdAt: new Date('2025-10-01T00:00:00Z').toISOString(),
  },
  {
    id: '77777777-0000-4000-8000-000000000103',
    version: '1.0.0',
    locale: 'de',
    isCurrent: false,
    documentId: '66666666-0000-4000-8000-000000000103',
    fileName: 'agb_de_1.0.0.pdf',
    createdAt: new Date('2025-10-01T00:00:00Z').toISOString(),
  },
]

let terms = seedTerms()

/** Seam for the "terms changed" state: publishes a newer version, current in every language, until the next reset. */
export function publishMockTermsVersion(version: string): void {
  for (const previous of terms.filter((tc) => tc.isCurrent)) {
    const documentId = crypto.randomUUID()
    uploadedDocumentBytes.set(
      documentId,
      new File([mockPdf(`Terms and conditions, version ${version}`, ['Synthetic sample.'])], 'terms.pdf', { type: 'application/pdf' }),
    )
    previous.isCurrent = false
    terms.push({
      ...previous,
      id: crypto.randomUUID(),
      version,
      isCurrent: true,
      documentId,
      fileName: previous.fileName?.replace(previous.version ?? '', version),
      createdAt: new Date().toISOString(),
    })
  }
}

/** Whether {@link publishMockTermsVersion} replaced the seeded current version. */
export function areMockTermsChanged(): boolean {
  return terms.some((tc) => tc.isCurrent && !seedTerms().some((seeded) => seeded.isCurrent && seeded.version === tc.version))
}

/** Audit records the system verbs wrote since the last reset, newest first, as the API orders them. */
let systemAuditLog: SystemAuditEntry[] = []
const designSystemAudits = new Map<string, SystemAuditEntry[]>()

/** North Sea's system histories, the same in both portals; the participant detail toolbar reseeds them per state. */
function seedNorthSeaSystemAudits(systems: readonly System[], activity: readonly ParticipantActivityItem[]): void {
  designSystemAudits.clear()
  for (const linked of systems) designSystemAudits.set(linked.id, designSystemAuditTrail(linked, activity))
}

seedNorthSeaSystemAudits(northSeaSystems(), designParticipantActivity())

/**
 * Records a system verb the way the API does: the reason on the record, and again as the payload `{ reason }`.
 * The mock records every verb as the participant's own, never an association admin's.
 * The recorded action carries no `performedBy`, as in the requestor's view.
 */
function recordSystemAudit(systemId: string, action: 'Suspended' | 'Unsuspended' | 'Deleted', reason: string): void {
  systemAuditLog.unshift(
    systemAuditEntry({
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      entityKey: systemId,
      action,
      performedByAdmin: false,
      reason,
      payload: systemAuditPayload({ reason }),
    }),
  )
}

/** The rows every mock bulk import creates: legal name, applicant e-mail, applicant name. */
const MOCK_IMPORT_ROWS = [
  ['Waalhaven Stevedoring B.V.', 'mia@waalhaven.example', 'Mia Visser'],
  ['Twente Cargo Coöperatie', 'jan@twentecargo.example', 'Jan Smit'],
  ['Maasvlakte Container Services', 'eva@mcs.example', 'Eva Bakker'],
] as const

/** The caller's Background Tasks, newest first, each with how often the list has shown it running. */
let backgroundTasks: { task: BackgroundTask; readsWhileRunning: number }[] = []

/** Commits a mock bulk import all at once, as the real task does, and answers with its succeeded outcome. */
function finishMockImport(task: BackgroundTask): BackgroundTask {
  const now = new Date().toISOString()
  const imported = MOCK_IMPORT_ROWS.map(([legalName, applicantEmail, applicantName]) =>
    mockRequestQueue.add({
      status: 'Created',
      legalName,
      applicantEmail,
      applicantName,
      intakeCountry: 'NL',
      createdAt: now,
      updatedAt: now,
      rollup: 'WAITING',
    }),
  )
  return {
    ...task,
    state: 'SUCCEEDED',
    finishedAt: new Date().toISOString(),
    outcome: {
      key: IMPORT_OUTCOME.succeeded,
      created: imported.map((request) => request.id!),
      warnings: [
        {
          row: 2,
          key: 'onboarding.request.duplicateInProgress',
          column: 'KVK',
          params: { identifier: '68750110' },
        },
        // The same company was a participant before and an admin terminated it: a warning, the row is still created.
        {
          row: 3,
          key: 'onboarding.request.previouslyTerminated',
          column: 'KVK',
          params: { identifier: '24317856' },
        },
      ],
    },
  }
}

/** Reseeds the fixtures relative to the current clock; for tests that exercise mutations. */
export function resetMockOnboardingData(): void {
  signatoryInvitations.clear()
  revokedSignatories.clear()
  cancelledByOther.clear()
  dashboardScenario = 'busy'
  dashboardSignIns = new Map()
  submitsFail = false
  systemCreateFails = false
  systemAuditLog = []
  seedNorthSeaSystemAudits(northSeaSystems(), designParticipantActivity())
  queue = seedQueue()
  enrichmentRuns = seededEnrichmentRuns(queue)
  notesByRequestId = new Map<string, OnboardingNote[]>()
  decisionAnswers = seededDecisionAnswers()
  lookupExtracts = new Map<string, Evidence>()
  judgementsByRequest = new Map<string, Map<string, Judgement>>()
  uploadedDocumentBytes.clear()
  reviewDocumentLinks = new Map<string, Map<string, string[]>>()
  reviewScenarios = new Map<string, ReviewScenario>()
  reviewOutcomes = new Set<string>()
  reviewEverywhere = false
  activityLog = new Map<string, OnboardingActivity[]>()
  terms = seedTerms()
  participantSummaries = clone(PARTICIPANT_SUMMARIES_SINGLE)
  blockedParticipantIds = new Set<string>()
  allParticipantSummaries = clone(ALL_PARTICIPANT_SUMMARIES)
  participantProfiles = clone(PARTICIPANT_PROFILES_BY_ID)
  participantActivityLog = seedParticipantActivity()
  systemCreatedAt = { ...SYSTEM_CREATED_AT }
  noSystemsAnywhere = false
  noUsersAnywhere = false
  participantViewer = 'admin'
  viewerAlone = false
  sentInvites = []
  participantUserEdits = new Map()
  userActionsFail = false
  userChanges = new Map()
  backgroundTasks = []
  participantDetailScenario = undefined
  // The design participant's onboarding answers, so both portals show the same trading name.
  participantDetailAsks = { [DESIGN_PARTICIPANT_ID]: clone(DESIGN_ASKS) }
  participantActionsFail = false
  participantTerminations = new Map()
  registerRefetchFails = false
  participantReadFails = false
  systemLastActivity = {}
  userAsks = new Map()
  revokedMemberships = new Set()
  assessments = []
  assessmentRows = []
  assessmentOutcomes = new Map()
  assessmentScenario = undefined
  seedCountryParticipants()
}

/** The participant detail states the mock toolbar can put on screen. */
export const PARTICIPANT_DETAIL_SCENARIOS = [
  'full',
  'own-address',
  'suspended',
  'no-users',
  'no-systems',
  'no-activity',
  'many',
  'action-fails',
  'refetch-fails',
  'unavailable',
] as const
export type ParticipantDetailScenario = (typeof PARTICIPANT_DETAIL_SCENARIOS)[number]

/** Which participant detail state {@link seedMockParticipantDetail} seeded, until the next reset. */
let participantDetailScenario: ParticipantDetailScenario | undefined
/** The participant detail's backend asks, by participant id; only seeded participants have them. */
let participantDetailAsks: Record<string, ParticipantDetailAsks> = {}
/** Whether suspending or reactivating a participant fails, until the next reset. */
let participantActionsFail = false
/** Terminations an admin confirmed, by participant id, until the next reset (a backend ask). */
let participantTerminations = new Map<string, ParticipantTermination>()

/** Runs every planned termination whose date has passed, as the scheduler would; returns the terminated participants. */
function settleDueTerminations(): Set<string> {
  const now = Date.now()
  const terminated = new Set<string>()
  for (const termination of participantTerminations.values()) {
    if (termination.state === 'scheduled' && Date.parse(termination.effectiveAt) <= now) {
      termination.state = 'terminated'
      recordParticipantActivity(termination.participantId, 'terminated', termination.reason)
      closeForTermination(termination)
    }
    if (termination.state === 'terminated') terminated.add(termination.participantId)
  }
  return terminated
}
/** Whether fetching a participant's register extract again fails, until the next reset. */
let registerRefetchFails = false
/** Whether the admin profile read fails, as when the service does not answer, until the next reset. */
let participantReadFails = false
/** When each system last did something, by system id (a backend ask). */
let systemLastActivity: Record<string, string> = {}
/** Invitation facts the users listing does not send (a backend ask), by user id. */
let userAsks = new Map<string, Pick<UserListItem, 'invitedByName' | 'invitationExpiresAt' | 'invitedAt'>>()
/** `userId|participantId` memberships an admin revoked, until the next reset. */
let revokedMemberships = new Set<string>()

/** The participant detail state on screen, for the toolbar's state check. */
export function mockParticipantDetailScenario(): ParticipantDetailScenario | undefined {
  return participantDetailScenario
}

/**
 * Puts the admin participant detail's design data on the default participant: every block filled, then the one
 * thing the state changes. Until the next {@link resetMockOnboardingData}.
 */
export function seedMockParticipantDetail(scenario: ParticipantDetailScenario): void {
  participantDetailScenario = scenario
  assessmentScenario = undefined
  const profile = designParticipantProfile()
  let activity = designParticipantActivity()
  let userNames = [...DESIGN_USER_NAMES]
  if (scenario === 'many') {
    profile.linkedSystems!.m2mClients = [...(profile.linkedSystems?.m2mClients ?? []), ...manyDesignSystems()]
    userNames = [...userNames, ...MANY_DESIGN_USER_NAMES]
  }
  if (scenario === 'no-systems') {
    profile.linkedSystems = { endpoints: [], m2mClients: [] }
    activity = activity.filter((event) => !event.kind?.startsWith('system-'))
  }
  if (scenario === 'no-users') {
    userNames = []
    profile.contacts = []
  }
  if (scenario === 'no-activity') activity = []
  if (scenario === 'own-address') {
    Object.assign(profile.legalEntity!, DESIGN_OWN_ADDRESS)
    activity = [designAddressChange(), ...activity]
  }
  if (scenario === 'suspended') {
    profile.status = 'Suspended'
    const cascaded = (profile.linkedSystems?.m2mClients ?? []).filter((system) => system.status === 'ACTIVE')
    for (const system of cascaded) Object.assign(system, { status: 'SUSPENDED', suspended: true, suspendedByAssociation: true })
    activity = [
      ...cascaded.map((system) => ({
        ...participantActivity({
          kind: 'system-suspended',
          occurredAt: DESIGN_SUSPENSION.at,
          actor: MOCK_ADMIN_USER_ID,
          actorName: DESIGN_SUSPENSION.actorName,
          actorResolution: 'Known',
          reason: 'Participant suspended.',
        }),
        systemName: system.name,
      })),
      participantActivity({
        kind: 'suspended',
        occurredAt: DESIGN_SUSPENSION.at,
        actor: MOCK_ADMIN_USER_ID,
        actorName: DESIGN_SUSPENSION.actorName,
        actorResolution: 'Known',
        reason: DESIGN_SUSPENSION.reason,
      }),
      ...activity,
    ]
  }
  if (scenario === 'action-fails') participantActionsFail = true
  if (scenario === 'refetch-fails') registerRefetchFails = true
  if (scenario === 'unavailable') participantReadFails = true

  participantProfiles[DESIGN_PARTICIPANT_ID] = profile
  participantActivityLog.set(DESIGN_PARTICIPANT_ID, activity)
  participantDetailAsks[DESIGN_PARTICIPANT_ID] = clone(DESIGN_ASKS)
  systemLastActivity = { ...DESIGN_SYSTEM_ACTIVITY }
  const systems = profile.linkedSystems?.m2mClients ?? []
  seedNorthSeaSystemAudits(scenario === 'no-activity' ? [] : systems, activity)
  for (const system of systems) {
    systemCreatedAt[system.id!] = system.validFrom!
    systemLastActivity[system.id!] ??= '2026-11-12T09:00:00Z'
  }
  for (const summary of [...participantSummaries, ...allParticipantSummaries]) {
    if (summary.participantId !== DESIGN_PARTICIPANT_ID) continue
    Object.assign(summary, { status: profile.status, createdAt: profile.createdAt, city: 'Rotterdam' })
  }
  setNorthSeaPeople(userNames)
  seedDesignAssessments(scenario === 'suspended')
  // The note the reviewer left on the KvK extract during onboarding.
  notesByRequestId.set(DESIGN_ONBOARDING_REQUEST_ID, [
    {
      id: mintNoteId(),
      authorSub: MOCK_ADMIN_USER_ID,
      authorName: DESIGN_SUSPENSION.actorName,
      authorResolution: 'Known',
      text: tagNote(DESIGN_EVIDENCE.extract, DESIGN_EXTRACT_NOTE_TEXT),
      createdAt: '2026-03-12T13:40:00Z',
    },
  ])
}

/**
 * The caller's own participants — single-holding by default (D3: that is the
 * common case, and the case the selector must never render for). Tests that
 * need the multi-holding case call {@link setMockParticipantSummaries}.
 */
let participantSummaries: ParticipantSummary[] = clone(PARTICIPANT_SUMMARIES_SINGLE)

/**
 * The participant profiles, systems included, as this mock run has changed them. A copy of the fixtures, so a
 * suspend or a system edit is undone by {@link resetMockOnboardingData}.
 */
let participantProfiles: Record<string, ParticipantProfile> = clone(PARTICIPANT_PROFILES_BY_ID)

/** Simulates a failed create request until the mock resets. */
let systemCreateFails = false

export function makeMockSystemCreatesFail(): void {
  systemCreateFails = true
}

export function areMockSystemCreatesFailing(): boolean {
  return systemCreateFails
}

/** Each system's creation date, which only the system's detail read sends; a created system adds its own. */
let systemCreatedAt: Record<string, string> = { ...SYSTEM_CREATED_AT }

/**
 * Test-only seam into the "requests filed against my claimed account" scenario:
 * adds `count` requests awaiting the caller's confirmation to the seeded queue,
 * until the next {@link resetMockOnboardingData}.
 */
export function seedMockAwaitingHolderRequests(count: number): OnboardingRequest[] {
  const rows = Array.from({ length: count }, (_, index) => buildAwaitingHolderRequest(index + 1))
  queue.push(...rows)
  return rows.map((row) => toApplicantView(clone(row)))
}

/**
 * Test-only seam into the "the account owner refused a request" scenario: adds one `Cancelled` request that
 * carries the holder-declined reason to the seeded queue, until the next {@link resetMockOnboardingData}.
 */
export function seedMockHolderDeclinedRequest(): OnboardingRequest {
  const row = buildHolderDeclinedRequest(1)
  queue.push(row)
  return toApplicantView(clone(row))
}

/** How many requests the busy queue adds; a list this long or longer has it seeded. */
export const BUSY_QUEUE_SIZE = buildBusyQueueFixtures().length

/** Adds the busy queue's extra requests to the seeded queue, for the request list's design, until the next {@link resetMockOnboardingData}. */
export function seedMockBusyQueue(): void {
  queue.push(...buildBusyQueueFixtures())
}

export const MOCK_DASHBOARD_SCENARIOS = ['busy', 'empty', 'figure-error', 'loading'] as const
export type MockDashboardScenario = (typeof MOCK_DASHBOARD_SCENARIOS)[number]
let dashboardScenario: MockDashboardScenario = 'busy'
let dashboardSignIns = new Map<string, string>()

export function mockDashboardScenario(): MockDashboardScenario {
  return dashboardScenario
}

export function seedMockDashboard(scenario: MockDashboardScenario): void {
  dashboardScenario = scenario
  activityLog.clear()
  if (scenario === 'loading') {
    queue = []
    return
  }

  seedMockBusyRegister()
  const now = new Date()
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const span = now.getTime() - midnight
  const today = (fraction: number) => new Date(midnight + Math.floor(span * fraction)).toISOString()
  const activeUsers = buildUsers(allParticipantSummaries).filter((user) => user.status === 'ACTIVE')
  dashboardSignIns = new Map(activeUsers.slice(0, 36).map((user, index) => [user.id, today(1 - index / 36)]))

  if (scenario === 'empty') {
    queue = queue.filter((request) =>
      request.status === 'Approved' || request.status === 'Declined' ||
      request.status === 'Cancelled' || request.status === 'Archived',
    )
    return
  }

  seedMockOpenReassessments()
  const samples = buildBusyQueueFixtures()
  queue.push(...samples)
  const recentlyReminded = samples.find((request) => request.legalName === 'Limburg Expresse B.V.')
  if (recentlyReminded) recentlyReminded.lastReminderAt = today(0.8)
  const activity = [
    { request: queue.find((request) => request.status === 'Approved'), kind: 'approved', actorName: MOCK_ADMIN_NAME, occurredAt: today(0.9) },
    { request: recentlyReminded, kind: 'reminder-sent', actorName: MOCK_ADMIN_NAME, occurredAt: today(0.8) },
    { request: samples[2], kind: 'needs-review', actorName: 'Peter Visser', occurredAt: today(0.7) },
  ]
  for (const { request, ...event } of activity) {
    if (request?.id) setMockActivity(request.id, [onboardingActivity({ ...event, actorResolution: 'Known' })])
  }

  // One unconfirmed account is overdue, while a started request's last reminder is old but its update is recent.
  const olderReminder = samples.find((request) => request.legalName === 'Lowlands Parcel Group B.V.')
  if (olderReminder) olderReminder.lastReminderAt = new Date(now.getTime() - 11 * 86_400_000).toISOString()
}

/** The period the dashboard's token figure counts over. */
export type TokenPeriod = 'today' | 'week' | 'month'
const MOCK_TOKEN_EXCHANGES: Record<TokenPeriod, number> = { today: 12480, week: 84310, month: 361920 }

/** Illustrative totals until the register exposes its token exchange counter. Retry recovers this fixture. */
export async function readMockTokenExchanges(retry = false, period: TokenPeriod = 'today'): Promise<number> {
  if (dashboardScenario === 'figure-error') {
    if (retry) dashboardScenario = 'busy'
    else throw new Error('Mock: token exchange count unavailable')
  }
  return MOCK_TOKEN_EXCHANGES[period]
}

export { DOCUMENT_KIND_DETAIL } from './reviewScenarios'
export { ASSESSMENT_SCENARIOS, ASSESSMENT_STORY, DESIGN_ASSESSMENT, type AssessmentCountry, type AssessmentScenario } from './assessmentFixtures'
export { IN_PROGRESS_REQUEST_ID, type InProgressStage, type InProgressCountry } from './fixtures'

/**
 * Seam into the "Onboarding Request not submitted yet" scenario: adds one `InProgress` request, filled in up to
 * `stage`, to the seeded queue, until the next {@link resetMockOnboardingData}.
 */
export function seedMockInProgressRequest(stage: InProgressStage, country: InProgressCountry = 'NL'): OnboardingRequest {
  const row = buildInProgressRequest(stage, Date.now(), country)
  queue.push(row)
  return toApplicantView(clone(row))
}

/**
 * Seam into a working eHerkenning step-up: the request comes back matched (EH3), as the BFF reports it after the
 * idp_link round trip. The mock has no broker, so "Doorgaan met eHerkenning" calls this instead of leaving the page.
 */
export function matchMockEherkenning(requestId: string): void {
  const row = queue.find((candidate) => candidate.id === requestId)
  if (!row) return
  row.evidenceDetails = {
    type: 'EHerkenning',
    matched: true,
    flagged: false,
    status: 'Approved',
    assuranceLevel: 'EH3',
    verifiedAt: new Date().toISOString(),
    details: {},
  }
}

/**
 * MOCK DESIGN: the signatory a request's requestor invited, by request id. The backend will carry the
 * invitation on the request (backend ask); the mock keeps it here so the status page and the list can say the request
 * waits for the signatory.
 */
/** Where an invitation stands: open until the signatory accepts it, or until it runs out. Absent means open. */
export interface MockSignatoryInvitation {
  fullName: string
  email: string
  status?: 'pending' | 'accepted' | 'expired'
}

const signatoryInvitations = new Map<string, MockSignatoryInvitation>()

/** Records (or, with null, withdraws) the invitation the requestor sent for this request. */
export function setMockSignatoryInvitation(requestId: string, invitation: MockSignatoryInvitation | null): void {
  if (invitation) signatoryInvitations.set(requestId, invitation)
  else signatoryInvitations.delete(requestId)
}

/** The invitation the requestor sent for this request, if any. */
export function mockSignatoryInvitation(requestId: string | undefined): MockSignatoryInvitation | null {
  return (requestId && signatoryInvitations.get(requestId)) || null
}

/**
 * MOCK DESIGN: the signatories who lost access to a request, newest first: the requestor chose someone else
 * (`replaced`), or the signatory said they would not sign (`refused`). The backend will carry them (backend ask).
 */
export interface MockRevokedSignatory {
  fullName: string
  email: string
  reason: 'replaced' | 'refused'
  /** When they lost access, ISO date-time. */
  at: string
  /** Why they would not sign, when they said so: optional. */
  note?: string
}

const revokedSignatories = new Map<string, MockRevokedSignatory[]>()

/** Records a signatory who lost access to this request, as the newest one. */
export function addMockRevokedSignatory(requestId: string, revoked: MockRevokedSignatory): void {
  revokedSignatories.set(requestId, [revoked, ...(revokedSignatories.get(requestId) ?? [])])
}

/** Replaces this request's revoked signatories (newest first), for a toolbar state. */
export function setMockRevokedSignatories(requestId: string, revoked: readonly MockRevokedSignatory[]): void {
  if (revoked.length > 0) revokedSignatories.set(requestId, [...revoked])
  else revokedSignatories.delete(requestId)
}

/** The signatories who lost access to this request, newest first. */
export function mockRevokedSignatories(requestId: string | undefined): readonly MockRevokedSignatory[] {
  return (requestId && revokedSignatories.get(requestId)) || []
}

/**
 * MOCK DESIGN: who cancelled a request, by request id, when it was the other person (the signatory for the requestor,
 * or the other way round). The backend will carry it on the request (backend ask).
 */
const cancelledByOther = new Map<string, string>()

/** Records (or, with null, clears) the name of the other person who cancelled this request. */
export function setMockCancelledBy(requestId: string, name: string | null): void {
  if (name) cancelledByOther.set(requestId, name)
  else cancelledByOther.delete(requestId)
}

/** The automatic register checks of this request, newest first. */
export function mockRegisterChecks(requestId: string | undefined): readonly MockRegisterCheck[] {
  const row = queue.find((candidate) => candidate.id === requestId)
  return row ? buildRegisterChecks(row) : []
}

/** The name of the other person who cancelled this request, if it was not the viewer. */
export function mockCancelledBy(requestId: string | undefined): string | null {
  return (requestId && cancelledByOther.get(requestId)) || null
}

/** Whether every submit fails, until the next {@link resetMockOnboardingData}: see {@link makeMockSubmitsFail}. */
let submitsFail = false

/** Seam into the wizard's "submit failed" state: every submit and resubmit rejects until the next reset. */
export function makeMockSubmitsFail(): void {
  submitsFail = true
}

/** Whether {@link makeMockSubmitsFail} is in force. */
export function areMockSubmitsFailing(): boolean {
  return submitsFail
}

/** Sends the Onboarding Request with `send`, unless {@link makeMockSubmitsFail} has every send fail. */
function unlessSubmitsFail(send: () => Promise<void>): Promise<void> {
  return submitsFail ? Promise.reject(new Error('Mock: submit failed')) : send()
}

/** Test-only seam into the "how many participants does this caller hold" scenario (D3/COMP-384). */
export function setMockParticipantSummaries(summaries: ParticipantSummary[]): void {
  participantSummaries = summaries
}

/**
 * MOCK DESIGN: the organisations where the signed-in person's own account was deactivated. They still
 * belong to the person's list, but the person can no longer open them. The backend will say this per organisation
 * (backend ask); until then only the mock knows it.
 */
let blockedParticipantIds = new Set<string>()

/** Seam for the org switcher's "Access blocked" state (mock toolbar). */
export function setMockBlockedParticipants(participantIds: readonly string[]): void {
  blockedParticipantIds = new Set(participantIds)
}

/** Whether the signed-in person's account for this organisation was deactivated (MOCK DESIGN, see above). */
export function isMockParticipantBlocked(participantId: string | undefined): boolean {
  return participantId !== undefined && blockedParticipantIds.has(participantId)
}

/** The register-wide admin listing (GET /v1/participants, COMP-598) — every participant, not just the caller's own. */
let allParticipantSummaries: ParticipantListItem[] = clone(ALL_PARTICIPANT_SUMMARIES)

/**
 * Puts one country's participant on the register: its profile, listing row, history and detail asks. Returns its id.
 */
function installCountryParticipant(country: CountryParticipant): string {
  const row = countryParticipantListItem(country)
  const participantId = row.participantId!
  const profile = countryParticipantProfile(country)
  participantProfiles[participantId] = profile
  participantActivityLog.set(participantId, countryParticipantActivity(country))
  participantDetailAsks[participantId] = countryParticipantAsks(country)
  allParticipantSummaries = [...allParticipantSummaries.filter((summary) => summary.participantId !== participantId), row]
  for (const system of profile.linkedSystems?.m2mClients ?? []) systemCreatedAt[system.id!] = system.validFrom!
  return participantId
}

/**
 * Seam for a state that shows one country's participant (mock toolbar): puts it on the register, as it is outside
 * unit tests already, and returns its id.
 */
export function seedMockCountryParticipant(country: CountryParticipant): string {
  return installCountryParticipant(country)
}

/**
 * When a person looks at the mock (not in unit tests): one active participant per onboarding country, and North Sea
 * with the design's documents and people, so both portals show the same companies. North Sea keeps its own systems,
 * which the participant portal's states are built on. Tests keep the small fixture set their counts are written
 * against.
 */
/**
 * North Sea's people in the admin listings, the same ones the participant portal's users page lists
 * (`participantUserFixtures.ts`): the invited one with who invited her and when the link stops working.
 */
function setNorthSeaPeople(userNames: readonly string[]): void {
  for (const summary of allParticipantSummaries) {
    if (summary.participantId === DESIGN_PARTICIPANT_ID) summary.userNames = [...userNames]
  }
  const sanne = buildUsers(allParticipantSummaries).find((user) => user.fullName === 'Sanne Bakker')
  if (sanne) {
    userAsks.set(sanne.id, {
      invitedAt: NORTH_SEA_PEOPLE.sanne.invitedAt,
      invitedByName: NORTH_SEA_PEOPLE.sanne.invitedBy,
      invitationExpiresAt: NORTH_SEA_PEOPLE.sanne.invitationExpiresAt,
    })
  }
}

function seedCountryParticipants(): void {
  if (import.meta.env.MODE === 'test') return
  participantProfiles[DESIGN_PARTICIPANT_ID] = designParticipantProfile()
  systemLastActivity = { ...DESIGN_SYSTEM_ACTIVITY }
  setNorthSeaPeople(DESIGN_USER_NAMES)
  for (const country of COUNTRY_PARTICIPANTS) installCountryParticipant(country)
}

seedCountryParticipants()

/** Test-only seam into the admin Participants listing, e.g. the `[]` empty-state scenario. */
export function setMockAllParticipantSummaries(summaries: ParticipantListItem[]): void {
  allParticipantSummaries = summaries
}

/** How many participants the busy register adds; a register this long or longer has it seeded. */
export const BUSY_REGISTER_SIZE = buildBusyRegisterSummaries().length

/**
 * Adds the busy register's participants, with their profiles, for the participants list's design, until the next
 * {@link resetMockOnboardingData}.
 */
export function seedMockBusyRegister(): void {
  // The server lists oldest first, so the seeded rows take their place among the default ones.
  allParticipantSummaries = [...allParticipantSummaries, ...buildBusyRegisterSummaries()].sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt),
  )
  const profiles = buildBusyRegisterProfiles()
  Object.assign(participantProfiles, profiles)
  // A system's detail read sends its creation date; the busy systems were created when their participant was admitted.
  for (const profile of Object.values(profiles)) {
    for (const system of profile.linkedSystems?.m2mClients ?? []) systemCreatedAt[system.id!] = system.validFrom!
  }
}

/** Whether {@link hideAllMockSystems} emptied the register-wide systems listing, until the next reset. */
let noSystemsAnywhere = false

/** Empties the register-wide systems listing until the next reset, for the systems list's "no systems yet" state. */
export function hideAllMockSystems(): void {
  noSystemsAnywhere = true
}

/** Who the signed-in person is on the participant users page, until the next reset. */
let participantViewer: MockViewer = 'admin'
/** Whether {@link leaveMockViewerAlone} left the signed-in person as their organisation's only user. */
let viewerAlone = false

/** The invitations the users page sent since the last reset, newest last. */
let sentInvites: ParticipantUser[] = []
/** The users page's changes since the last reset: each changed row as it is now. */
let participantUserEdits = new Map<string, ParticipantUser>()

/** Seam into the participant users page's roles: the signed-in person is its admin, or a normal user. */
export function setMockParticipantViewer(viewer: MockViewer): void {
  participantViewer = viewer
}

/** The participant users page's viewer, for the toolbar's state check. */
export function mockParticipantViewer(): MockViewer {
  const edited = participantUserEdits.get(VIEWER_ID)
  if (!edited) return participantViewer
  if (edited.roles.includes('PARTICIPANT_ADMIN')) return 'admin'
  return hasParticipantAdminRights(edited.roles) ? 'signatory' : 'user'
}

/** Whether an invited user's link stopped working, so the admin listing shows the invitation as expired. */
function invitationRanOut({ invitedAt, invitationExpiresAt }: UserListItem): boolean {
  const expiresAt = invitationExpiresAt ?? (invitedAt ? invitationExpiry(Date.parse(invitedAt)) : null)
  return expiresAt !== null && Date.parse(expiresAt) < Date.now()
}

function listParticipantUsers(participantId: string): ParticipantUsers | undefined {
  if (!participantSummaries.some((summary) => summary.participantId === participantId)) return undefined
  const listed = participantUsersFor(participantViewer, viewerAlone, sentInvites)
  const users = listed.users.map((row) => participantUserEdits.get(row.id) ?? row)
  const visible = mockParticipantViewer() === 'user' ? users.filter((row) => row.status !== 'INACTIVE') : users
  return { ...listed, users: visible }
}

/** Seam into the participant users page's empty state: nobody else has access yet, until the next reset. */
export function leaveMockViewerAlone(): void {
  viewerAlone = true
}

/**
 * Seam into the users page's "reactivated" details: this user was deactivated once and the signed-in participant admin
 * reactivated them `days` days ago, until the next reset. Their joined date stays the one they first joined on.
 */
export function reactivateMockParticipantUserEarlier(participantId: string, userId: string, days = 3): void {
  const row = listParticipantUsers(participantId)?.users.find((user) => user.id === userId)
  if (!row) return
  participantUserEdits.set(userId, {
    ...row,
    status: 'ACTIVE',
    deactivatedAt: null,
    deactivatedBy: null,
    deactivationReason: null,
    reactivatedAt: new Date(Date.now() - days * 86_400_000).toISOString(),
    reactivatedBy: VIEWER_NAME,
  })
}

/**
 * Seam into the participant users page's sign-in states (an open password reset, an external login, a user the
 * association deactivated): sets those facts on one user, until the next reset.
 */
export function setMockParticipantUserSignIn(
  participantId: string,
  userId: string,
  signIn: Pick<ParticipantUser, 'passwordResetAt' | 'externalLogin' | 'deactivatedBy' | 'deactivatedByAssociation' | 'deactivationReason'>,
): void {
  const row = listParticipantUsers(participantId)?.users.find((user) => user.id === userId)
  if (row) participantUserEdits.set(userId, { ...row, ...signIn })
}

/** Whether {@link hideAllMockUsers} emptied the users listing, until the next reset. */
let noUsersAnywhere = false
/** Whether {@link failMockUserActions} makes every support action fail, until the next reset. */
let userActionsFail = false
/** What support actions changed on a user since the last reset, by user id; the users are rebuilt on every read. */
let userChanges = new Map<string, Pick<UserListItem, 'credentials' | 'passwordResetPending'>>()

/** Seam into the users page's "no users yet" scenario: the users listing returns none, until the next reset. */
export function hideAllMockUsers(): void {
  noUsersAnywhere = true
}

/** Seam into the users page's failed support action: the identity provider does not answer, until the next reset. */
export function failMockUserActions(): void {
  userActionsFail = true
}

/** Whether support actions fail right now, for the toolbar's state check. */
export function mockUserActionsFail(): boolean {
  return userActionsFail
}

/** How many users the busy register lists; a listing this long or longer has it seeded. */
export const BUSY_USERS_SIZE = buildUsers(buildBusyRegisterSummaries()).length

/** One user as the mock lists them now, or an error the real endpoint would answer for an unknown id. */
async function mockUser(userId: string): Promise<UserListItem> {
  if (userActionsFail) throw new ApiError(502, 'The identity provider did not answer')
  const user = (await mockOnboardingDataSource.listAllUsers())?.find((candidate) => candidate.id === userId)
  if (!user) throw new ApiError(404, `No user ${userId}`)
  return user
}

/** How many systems the busy fleet adds; a listing this long or longer has it seeded. */
export const BUSY_FLEET_SIZE = [...Object.values(buildBusyRegisterProfiles()), buildAssociationProfile()].reduce(
  (count, profile) => count + (profile.linkedSystems?.m2mClients?.length ?? 0),
  0,
)

/**
 * Seeds the busy register plus the association's own systems, in every status, until the next
 * {@link resetMockOnboardingData}.
 *
 * @implNote a suspended participant's systems are suspended with it, a few are archived, and one is suspended by its
 * own participant. The systems list's design needs a long list, every status and both owners.
 */
export function seedMockBusySystems(): void {
  seedMockBusyRegister()
  const now = Date.now()
  const association = buildAssociationProfile(now)
  participantProfiles[ASSOCIATION_PARTICIPANT_ID] = association
  for (const system of association.linkedSystems?.m2mClients ?? []) systemCreatedAt[system.id!] = system.validFrom!
  const busyIds = new Set(Object.keys(buildBusyRegisterProfiles(now)))
  const busy = Object.values(participantProfiles).filter((profile) => busyIds.has(profile.participantId))
  /** A typed change to a seeded system, so a renamed contract field fails to compile here. */
  const patch = (system: System, change: Partial<System>) => Object.assign(system, change)
  busy.forEach((profile, participantIndex) => {
    const systems = profile.linkedSystems?.m2mClients ?? []
    systems.forEach((system, index) => {
      if (profile.status === 'Suspended') {
        // Suspending a participant suspends its systems with it, by the association.
        patch(system, { status: 'SUSPENDED', suspended: true, suspendedByAssociation: true })
      } else if (systems.length >= 3 && index === 1) {
        patch(system, { status: 'ARCHIVED', archived: true, validUntil: new Date(now - (12 + participantIndex) * 86_400_000).toISOString() })
      } else if (participantIndex === 4 && index === 0) {
        // Suspended by its own participant, which may lift it again.
        patch(system, { status: 'SUSPENDED', suspended: true, suspendedByAssociation: false })
      }
    })
  })
}

/**
 * Returns the kind the mock gives a system, since the backend does not send one yet (`SystemListAsks.kind`).
 *
 * @implNote the association's systems are general; a participant's are mostly clients, decided by its id, so a system
 * keeps its kind.
 */
function mockSystemKind(system: System): SystemKind {
  if (system.participantId === ASSOCIATION_PARTICIPANT_ID) return 'GENERAL'
  return parseInt(system.id.slice(-1), 16) % 3 === 0 ? 'GENERAL' : 'CLIENT'
}

/** Seam into a scenario with fewer requests: keeps only the requests with these ids, until the next reset. */
/**
 * Reshapes a seeded NeedsReview request into one state of the three-step review (mock toolbar), and returns the
 * id of the request that now shows it.
 */
export function seedMockReviewScenario(scenario: ReviewScenario): string {
  const requestId =
    scenario === 'no-auto-check' || scenario === 'german-ready' || scenario === 'belgian'
      ? REVIEW_DE_REQUEST_ID : REVIEW_NL_REQUEST_ID
  const row = requireRequest(requestId)
  const seeded = applyReviewScenario(row, scenario, Date.now())
  if (scenario === 'previously-terminated') seedEarlierTermination(row)
  reviewScenarios.set(requestId, scenario)
  enrichCallsSinceSeed.set(requestId, 0)
  enrichmentRuns.delete(requestId)
  seedReviewAnswers(requestId, seeded)
  return requestId
}

/** The earlier participant the previously-terminated request shares its KvK number with. */
const EARLIER_TERMINATED_ID = '00000000-0000-4000-8000-0000000e0001'

/**
 * The same company applied before, was admitted and was terminated by an admin: a terminated participant on the
 * register with the request's KvK number, which the request's review warns about without blocking.
 */
function seedEarlierTermination(row: MockQueueRow): void {
  const kvk = row.identifiers?.[0]?.identifierUri?.value ?? ''
  const admittedAt = new Date(Date.now() - 600 * 86_400_000).toISOString()
  const terminatedAt = new Date(Date.now() - 140 * 86_400_000).toISOString()
  const legalName = row.legalName ?? 'Acme Logistics B.V.'
  participantProfiles[EARLIER_TERMINATED_ID] = participantProfile({
    participantId: EARLIER_TERMINATED_ID,
    status: 'Suspended',
    createdAt: admittedAt,
    admittedAt,
    legalEntity: legalEntity({ primaryLegalName: legalName, city: 'Rotterdam', countryCode: 'NL', verified: true }),
    identifiers: [
      participantIdentifier({
        id: '00000000-0000-4000-8000-0000000e0002',
        identifierUri: `urn:iso6523:0106:${kvk}`,
        primary: true,
        validationStatus: 'Verified',
      }),
    ],
  })
  participantTerminations.set(EARLIER_TERMINATED_ID, {
    participantId: EARLIER_TERMINATED_ID,
    reason: 'Herhaalde betalingsachterstand',
    effectiveAt: terminatedAt,
    state: 'terminated',
    decidedBy: MOCK_ADMIN_NAME,
  })
  row.earlierTermination = { participantId: EARLIER_TERMINATED_ID, legalName, terminatedAt }
}

/**
 * The reason a seeded decision answer was given with, as an administrator would type it: the service keeps one on
 * every answer.
 */
const SEEDED_DECISION_REASON = {
  Verified: 'Gecontroleerd tegen het register en de documenten.',
  Rejected: 'Klopt niet met de aangeleverde documenten.',
} as const

/**
 * Records what a seeded review already holds: the decisions settled, each with its reason on the activity feed as the
 * service records it, and the judgements on checks.
 */
function seedReviewAnswers(requestId: string, seeded: ReviewAnswersSeed): void {
  decisionAnswers.set(requestId, new Map(Object.entries(seeded.decisions)))
  reviewDocumentLinks.set(requestId, new Map(Object.entries(seeded.links ?? {}).map(([subject, ids]) => [subject, [...ids]])))
  for (const [decisionId, answer] of Object.entries(seeded.decisions)) {
    if (answer !== 'Verified' && answer !== 'Rejected') continue
    recordActivity(requestId, answer === 'Verified' ? 'decision-verified' : 'decision-rejected', decisionId, {
      verdictReason: SEEDED_DECISION_REASON[answer],
    })
  }
  const judgedAt = new Date(Date.now() - 86_400_000).toISOString()
  judgementsByRequest.set(
    requestId,
    new Map(
      Object.entries(seeded.judgements).map(([checkId, verdict]) => [
        checkId,
        {
          checkId,
          // Its own evidence row, as a recorded judgement has: the check names it, and the read carries it.
          evidenceId: crypto.randomUUID(),
          verdict,
          rationale: 'Checked against the documents.',
          examinedEvidenceId: null,
          judgedBy: MOCK_JUDGE.id,
          judgedAt,
        },
      ]),
    ),
  )
}

/**
 * The fixture requests the mock toolbar opens by status, each with a review that fits it and its country (and a
 * made-up number of that country for the ones without an identifier), so every request shows the three-step review's
 * checklist rather than an older one.
 */
const REVIEW_OUTCOME_BY_REQUEST: readonly (readonly [id: string, outcome: ReviewOutcome, fakeNumber: string])[] = [
  [REVIEW_NL_REQUEST_ID, 'new', '68750110'],
  [REVIEW_DE_REQUEST_ID, 'new', 'DEK1101R.HRB88221'],
  ['33333333-3333-3333-3333-333333333333', 'sent-back', '0776123456'],
  ['44444444-4444-4444-4444-444444444444', 'approved', '72345678'],
  ['55555555-5555-5555-5555-555555555555', 'declined-not-found', '0734567891'],
  ['66666666-6666-6666-6666-666666666666', 'new', '75678901'],
  ['77777777-7777-7777-7777-777777777777', 'new', '74567890'],
  ['88888888-8888-8888-8888-888888888888', 'approved', '0456789123'],
  ['f1f1f1f1-f1f1-4f1f-8f1f-f1f1f1f1f1f1', 'approved', '90001999'],
  ['f2f2f2f2-f2f2-4f2f-8f2f-f2f2f2f2f2f2', 'approved', '90001998'],
]

/**
 * Gives every request its review (mock toolbar, on every reset): the fixtures by {@link REVIEW_OUTCOME_BY_REQUEST},
 * the dev preview's demo companies as its seed holds them. From then on every request reads its country's checks.
 */
export function seedMockReviewOutcomes(): void {
  const now = Date.now()
  for (const [requestId, outcome, fakeNumber] of REVIEW_OUTCOME_BY_REQUEST) {
    const row = queue.find((candidate) => candidate.id === requestId)
    if (!row) continue
    seedReviewAnswers(requestId, applyReviewOutcome(row, outcome, fakeNumber, now))
    reviewOutcomes.add(requestId)
  }
  // Belgium has no contact-person step: the sent-back request was sent back for its mandate, so its note says so.
  const sentBack = queue.find((row) => row.id === '33333333-3333-3333-3333-333333333333')
  if (sentBack) {
    sentBack.lastDecisionNote =
      'The authorisation form is not signed by a director of the company. Please upload a new one, signed by a director.'
  }
  // The requests the wizard sent fully tagged: the review reads their documents by the kinds the applicant gave them.
  for (const requestId of APPLICANT_TAGGED_REQUEST_IDS) {
    if (queue.some((row) => row.id === requestId)) reviewScenarios.set(requestId, 'applicant-tagged')
  }
  for (const row of queue) {
    const seeded = applyDevSeedReview(row, now)
    if (!seeded) continue
    seedReviewAnswers(row.id!, seeded)
    reviewOutcomes.add(row.id!)
  }
  reviewEverywhere = true
}

/** The review state the mock toolbar last put this request in, if any. */
export function mockReviewScenarioOf(requestId: string): ReviewScenario | undefined {
  return reviewScenarios.get(requestId)
}

/**
 * Seam into a request that waits on the applicant: puts it back in Created, In progress or Sent back, optionally with
 * no applicant email on file (no reminder can go out then).
 */
export function setMockRequestWaiting(
  requestId: string,
  status: 'Created' | 'InProgress' | 'SentBack',
  options: { withoutEmail?: boolean } = {},
): void {
  const row = requireRequest(requestId)
  row.status = status
  if (options.withoutEmail) row.applicantEmail = null
}

/**
 * Seam for a state that shows a request the wizard sent fully tagged: adds the ones the queue lacks (unit tests seed
 * only the small fixture set), read by the kinds the applicant gave their documents.
 */
export function addMockApplicantTaggedRequests(): void {
  for (const row of buildApplicantTaggedRequests()) {
    if (!queue.some((candidate) => candidate.id === row.id)) queue.push(row)
    reviewScenarios.set(row.id!, 'applicant-tagged')
  }
}

/**
 * Seam for a state where the applicant already tagged her uploads: records the kind she gave a document (or that it is
 * her ID copy) on its evidence, as the wizard's own tagged requests carry it, so every page that lists the document
 * shows the same tag.
 */
export function tagMockDocument(requestId: string, evidenceId: string, tag: { kind: string } | 'id-copy'): void {
  const evidence = (queue.find((row) => row.id === requestId)?.identifiers ?? [])
    .flatMap((identifier) => identifier.evidences ?? [])
    .find((candidate) => candidate.id === evidenceId)
  if (!evidence) return
  evidence.details = {
    ...(evidence.details as Record<string, unknown> | undefined),
    ...(tag === 'id-copy' ? { [ID_COPY_DETAIL]: true } : { [DOCUMENT_KIND_DETAIL]: tag.kind }),
  }
}

/**
 * Seam for a sent-back state on a request the wizard sent fully tagged: the administrator sent it back an hour ago
 * with a note and rejected its board resolution, so the applicant's wizard opens on what to fix. Keeps each country's
 * one example company in every state, instead of an older fixture. Without `rejectsDocument` every document stands.
 */
export function sendBackMockTaggedRequest(requestId: string, note: string, rejectsDocument = true): void {
  const row = requireRequest(requestId)
  const at = new Date(Date.now() - 60 * 60_000).toISOString()
  row.status = 'SentBack'
  row.lastDecisionNote = note
  row.lastDecidedAt = at
  row.updatedAt = at
  if (!rejectsDocument) return
  const resolution = (row.identifiers ?? [])
    .flatMap((identifier) => identifier.evidences ?? [])
    .find((evidence) => (evidence.details as Record<string, unknown> | undefined)?.[DOCUMENT_KIND_DETAIL] === 'signing-authority')
  if (resolution) {
    resolution.validationStatus = 'Rejected'
    resolution.updatedAt = at
  }
}

export function keepOnlyMockRequests(ids: readonly string[]): void {
  queue = queue.filter((row) => row.id !== undefined && ids.includes(row.id))
  for (const id of [...signatoryInvitations.keys()]) if (!ids.includes(id)) signatoryInvitations.delete(id)
  for (const id of [...revokedSignatories.keys()]) if (!ids.includes(id)) revokedSignatories.delete(id)
  for (const id of [...cancelledByOther.keys()]) if (!ids.includes(id)) cancelledByOther.delete(id)
}

/** Seam into the "no systems yet" scenario: lists none for this participant, until the next reset. */
export function hideMockSystems(participantId: string): void {
  const systems = participantProfiles[participantId]?.linkedSystems?.m2mClients
  systems?.splice(0)
}

/**
 * Test-only seam to seed a request's latest Enrichment Run report (COMP-422)
 * — e.g. a FAILED run with a failureReason — without going through
 * {@link enrichNow}, which records SUCCEEDED for every request but {@link FAILED_ENRICHMENT_REQUEST_ID}.
 */
export function setMockEnrichmentRun(requestId: string, run: EnrichmentRun): void {
  enrichmentRuns.set(requestId, run)
}

/**
 * Test-only seam to seed a request's whole activity feed (COMP-424), replacing anything recorded so far — the way a
 * test proves the tab renders the feed's OWN events rather than the request's current status (e.g. an Approved
 * fixture whose feed still shows an earlier send-back, which a status-derived timeline could never render).
 */
export function setMockActivity(requestId: string, events: OnboardingActivity[]): void {
  activityLog.set(requestId, events)
}

/**
 * Keeps the request's control-evidence summary in step with a verdict on the evidence it summarises, as the backend
 * derives it afresh from that evidence: matched only when Approved, flagged only when Rejected, and its own status.
 * The backend summarises the newest control evidence of the summary's type, so a verdict on an older one leaves the
 * summary alone.
 */
function syncControlEvidenceSummary(request: OnboardingRequest, evidence: Evidence): void {
  const summary = request.evidenceDetails
  if (!summary || summary.type !== evidence.type || !evidence.validationStatus) return
  if (newestEvidenceOfType(request, evidence.type) !== evidence) return
  summary.matched = evidence.validationStatus === 'Approved'
  summary.flagged = evidence.validationStatus === 'Rejected'
  summary.status = evidence.validationStatus
}

/** The newest identifier evidence of `type` on `request` by creation instant; one without a stamp counts oldest. */
function newestEvidenceOfType(request: OnboardingRequest, type: string | undefined): Evidence | undefined {
  const instant = (evidence: Evidence) => {
    const parsed = Date.parse(evidence.createdAt ?? '')
    return Number.isNaN(parsed) ? Number.NEGATIVE_INFINITY : parsed
  }
  return (request.identifiers ?? [])
    .flatMap((identifier) => identifier.evidences ?? [])
    .filter((candidate) => candidate.type === type)
    .reduce<Evidence | undefined>((newest, candidate) => (!newest || instant(candidate) > instant(newest) ? candidate : newest), undefined)
}

/**
 * Finds one evidence row anywhere on `request` — across every identifier's evidence collection and, if present, the
 * signed-T&C attribute's own, mirroring `EvidenceRepository.findInRequest` on the real backend: an evidence verdict
 * acts on a row without knowing in advance which collection holds it.
 */
function findEvidence(request: OnboardingRequest, evidenceId: string): Evidence | undefined {
  const evidenceLists = [
    ...(request.identifiers ?? []).map((identifier) => identifier.evidences ?? []),
    request.termsAndConditionsSigned?.evidences ?? [],
  ]
  for (const evidences of evidenceLists) {
    const match = evidences.find((candidate) => candidate.id === evidenceId)
    if (match) return match
  }
  return undefined
}

/**
 * The statuses org.bdinetwork.asr.onboarding.internal.OnboardingLifecycle calls
 * terminal — the ones `isOpen` is false for, and so the ones every admin write
 * against the request refuses with a 409.
 */
const TERMINAL_STATUSES: OnboardingRequest['status'][] = ['Approved', 'Declined', 'Cancelled', 'Archived']

function requireRequest(requestId: string): MockQueueRow {
  const match = findRow(requestId)
  if (!match) throw new Error(`No onboarding request ${requestId}`)
  return match
}

/** The refusal every assessment gives a missing or blank reason, as the real endpoint's 400 does. */
function reasonRequired(): ValidationError {
  return new ValidationError('An assessment needs a reason')
}

/**
 * Records the admin's answer to one acceptance decision (COMP-896), upserting
 * it exactly like the service's own single live `onboarding_decision_attribute`
 * row: the previous answer is replaced, never appended to, and re-affirming the
 * standing answer changes nothing. Mirrors the ways the real endpoint refuses —
 * an undeclared decision id is a 404, a request past its terminal status is a
 * 409, and an answer without a reason is a 400 —
 * so a screen cannot pass here and fail there. An override lands on the
 * activity entry with its reason and, for a Yes, the not-good checks it
 * overrode. The override ceiling is not mirrored: every stub check is
 * overridable.
 */
function answerDecision(
  requestId: string,
  decisionId: string,
  answer: 'Verified' | 'Rejected',
  reason: string,
): Promise<void> {
  const request = requireRequest(requestId)
  if (!reason.trim()) return Promise.reject(reasonRequired())
  const decision = evaluationFor(request).attributeRequirements?.find((candidate) => candidate.id === decisionId)
  if (!decision) {
    return Promise.reject(new Error(`Request ${requestId} declares no acceptance decision ${decisionId}`))
  }
  if (TERMINAL_STATUSES.includes(request.status!)) {
    return Promise.reject(
      new ConflictError(`Request ${requestId} is ${request.status} and no longer open for review.`),
    )
  }
  if (decisionAnswers.get(requestId)?.get(decisionId) === answer) return Promise.resolve()
  const advice = decision.suggestedRollup
  const overrides = advice != null && (answer === 'Verified' ? advice !== 'GREEN' : advice === 'GREEN')
  const answers = decisionAnswers.get(requestId) ?? new Map<string, 'Verified' | 'Rejected'>()
  answers.set(decisionId, answer)
  decisionAnswers.set(requestId, answers)
  const overriddenCheckIds =
    overrides && answer === 'Verified'
      ? (decision.checks ?? []).filter(isNotGood).map((check) => check.checkId!)
      : []
  recordActivity(
    requestId,
    answer === 'Verified' ? 'decision-verified' : 'decision-rejected',
    decisionId,
    overrides
      ? {
          overrideReason: reason.trim(),
          overriddenCheckIds: overriddenCheckIds.length > 0 ? overriddenCheckIds : undefined,
          verdictReason: reason.trim(),
        }
      : { verdictReason: reason.trim() },
  )
  return Promise.resolve()
}

function transition(
  requestId: string,
  from: OnboardingRequest['status'][],
  to: OnboardingRequest['status'],
  note?: string,
): Promise<void> {
  const request = requireRequest(requestId)
  if (!request.status || !from.includes(request.status)) {
    return Promise.reject(
      new Error(`Illegal transition: ${request.status} → ${to} (requires ${from.join('/')})`),
    )
  }
  request.status = to
  request.updatedAt = new Date().toISOString()
  if (note !== undefined) request.lastDecisionNote = note
  recordActivity(requestId, kindFromStatus(to), note)
  return Promise.resolve()
}

/**
 * The owner's answer to a request awaiting holder confirmation: the request
 * moves to `to` and the marker clears. A request that is not awaiting, or whose
 * status refuses the move, is refused like the service's 409 and left
 * unchanged, marker included.
 */
function answerAwaitingHolder(requestId: string, to: 'InProgress' | 'Cancelled'): Promise<void> {
  const request = requireRequest(requestId)
  if (!request.awaitingHolderConfirmation) {
    return Promise.reject(new Error(`Request ${requestId} is not awaiting holder confirmation`))
  }
  return transition(requestId, ['Created'], to).then(() => {
    request.awaitingHolderConfirmation = false
    if (to === 'Cancelled') request.cancellationReason = 'HolderDeclined'
  })
}

// The CTN check sets, one per intake country, copied from the evaluators in
// asr-service/src/main/java/nl/ctn/asr/onboarding/{nl,be,de} (TDR-CORE-0016).
//
// The copy lives in ./ctn-check-sets.json. Each evaluator's test asserts it
// matches what the evaluator composes: requirements, checks, order, severities,
// message keys, English defaults and each verified check's scheme. That test
// does not cover what a check concludes. The outcome rules, the awaitingStep
// rule and the approve gate below re-state the service by hand, and only this
// module's own specs pin them.
type Observation = NonNullable<CheckResult['submitObs']>
type CheckSpec = Required<Pick<CheckResult, 'checkId' | 'messageKey' | 'defaultMessage'>> & {
  submitObs: Observation
  acceptObs: Observation
  /** The scheme a per-scheme verified check reads; absent on every other check. */
  scheme?: string
}
type AttributeRequirementSpec = { id: string; defaultLabel: string; checks: CheckSpec[] }
/** One evaluator: its attribute requirements, and the highest acceptObs an admin may override at approval. */
type CheckSet = { approvalOverrideCeiling: Observation; attributeRequirements: AttributeRequirementSpec[] }

/** Severity in the service's declaration order, weakest first, so `<=` compares like Severity#compareTo. */
const SEVERITY_ORDER: readonly Observation[] = ['ADVISORY', 'BLOCKS', 'BLOCKS_TECHNICAL']

/**
 * Returns the check sets in ctn-check-sets.json, throwing on a severity the service does not have.
 *
 * @apiNote A JSON import widens every string to `string`, so `satisfies` cannot
 * catch a typo such as "BLOCK" at compile time. This throws on module load
 * instead, which fails every spec that touches the mock.
 */
function loadCheckSets(raw: Record<string, { approvalOverrideCeiling: string; attributeRequirements: unknown[] }>): Record<string, CheckSet> {
  const severity = (value: unknown, where: string): Observation => {
    if (SEVERITY_ORDER.includes(value as Observation)) return value as Observation
    throw new Error(`ctn-check-sets.json: ${where} is ${JSON.stringify(value)}, not one of ${SEVERITY_ORDER.join(', ')}`)
  }
  return Object.fromEntries(
    Object.entries(raw).map(([country, set]) => {
      const requirements = set.attributeRequirements as AttributeRequirementSpec[]
      for (const requirement of requirements) {
        for (const check of requirement.checks) {
          severity(check.submitObs, `${country} ${check.checkId}.submitObs`)
          severity(check.acceptObs, `${country} ${check.checkId}.acceptObs`)
        }
      }
      return [
        country,
        {
          approvalOverrideCeiling: severity(set.approvalOverrideCeiling, `${country}.approvalOverrideCeiling`),
          attributeRequirements: requirements,
        },
      ]
    }),
  )
}

const CHECK_SETS_BY_COUNTRY = loadCheckSets(ctnCheckSets)

/** A country without a CTN evaluator of its own reads as NL, the mock's home country. */
function checkSetFor(intakeCountry: string | null | undefined): CheckSet {
  return CHECK_SETS_BY_COUNTRY[intakeCountry ?? 'NL'] ?? CHECK_SETS_BY_COUNTRY.NL!
}

/** The checks that read a register extract, and so wait on the register lookup when none is configured. */
const REGISTER_EXTRACT_CHECKS = new Set(['register.entry-present', 'register.name-match', 'register.active'])

/**
 * The same worst-first rule as org.bdinetwork.asr.onboarding.Evaluation#rollupOf,
 * run here so the stub's `suggestedRollup` stays plausible against the checks
 * it ships. The frontend never recomputes it in production — it renders
 * whatever the response states (COMP-656); this is the stub standing in for
 * the absent backend, and nothing else may call it.
 *
 * Each side of the copy is pinned by its own test, and only by its own test —
 * nothing here observes Java, so neither test can catch the two sides drifting
 * apart. Pair them by hand when either rule changes:
 *   - this TypeScript copy: `data/__tests__/dataSeam.spec.ts` asserts the
 *     per-decision rollups it yields for the seeded fixtures as literals;
 *   - the backend rule it mirrors:
 *     `asr-service/src/test/java/org/bdinetwork/asr/spi/EvaluationRollupTest.java`
 *     (the `rollupOf_*` cases) pins ATTENTION-iff-every-not-good-check-awaits-
 *     the-admin and the RED/GREEN/WAITING branches.
 * A change to `Evaluation#rollupOf` alone therefore stays green on both sides
 * while the stub starts disagreeing with the service — so touch that method
 * and this function together.
 */
function suggestedRollupOf(checks: CheckResult[]): Rollup | undefined {
  if (checks.length === 0) return undefined
  const notGood = checks.filter(isNotGood)
  if (
    notGood.some(
      (check) => check.submitObs === 'BLOCKS' || check.acceptObs === 'BLOCKS_TECHNICAL',
    )
  )
    return 'RED'
  if (notGood.length === 0) return 'GREEN'
  return notGood.every((check) => check.outcome === 'AWAITING_JUDGEMENT') ? 'ATTENTION' : 'WAITING'
}

/**
 * Returns the request's own stoplight, as Evaluation#rollup computes it from the checks.
 *
 * @implNote RED when a not-good check blocks submit or sits at BLOCKS_TECHNICAL.
 * GREEN when no not-good check blocks approval; an ADVISORY one does not.
 * Otherwise ATTENTION when every approval block awaits the admin's judgement,
 * and WAITING when one does not. This differs from {@link suggestedRollupOf},
 * the per-requirement rule.
 */
function requestRollupOf(checks: CheckResult[]): Rollup {
  const notGood = checks.filter(isNotGood)
  if (notGood.some((check) => check.submitObs !== 'ADVISORY' || check.acceptObs === 'BLOCKS_TECHNICAL')) return 'RED'
  const approvalBlocking = notGood.filter((check) => check.acceptObs !== 'ADVISORY')
  if (approvalBlocking.length === 0) return 'GREEN'
  return approvalBlocking.every((check) => check.outcome === 'AWAITING_JUDGEMENT') ? 'ATTENTION' : 'WAITING'
}

/** The register schemes a register extract is read on, as RegisterSchemes lists them: KvK and KBO. */
const REGISTER_SCHEMES = new Set(['urn:iso6523:0106', 'urn:iso6523:0208'])
const VAT_SCHEME = 'urn:bdi:legal-id:vat'

const AUTOMATIC_EXTRACT_TYPES = new Set(['RegisterExtract'])
const ENTRY_PRESENCE_TYPES = new Set(['RegisterExtract', REGISTER_EXTRACT_DOCUMENT])

/** The primary identifier's scheme per intake country, as `asr.participant.organization.alias-scheme` configures it. */
const PRIMARY_SCHEME_BY_COUNTRY: Record<string, string> = {
  NL: 'urn:iso6523:0106',
  BE: 'urn:iso6523:0208',
  DE: 'urn:bdi:legal-id:euid',
}

type Support = 'Supported' | 'AwaitingJudgement' | 'Unsupported'

/** An evidence's validation status read as the attestation support the service's checks switch on. */
function supportOf(evidence: Evidence): Support {
  return evidence.validationStatus === 'Approved'
    ? 'Supported'
    : evidence.validationStatus === 'Pending'
      ? 'AwaitingJudgement'
      : 'Unsupported'
}

/**
 * The newest live evidence of one of `types` on the request's identifiers under one of
 * `schemes`, as EnrichedAttestations#newest picks it; undefined when there is none.
 */
function newestEvidence(request: OnboardingRequest, schemes: Set<string>, types?: Set<string>): Evidence | undefined {
  return (request.identifiers ?? [])
    .filter((identifier) => schemes.has(identifier.identifierUri?.scheme?.value ?? ''))
    .flatMap((identifier) => identifier.evidences ?? [])
    .filter((evidence) => !evidence.supersededAt && (types === undefined || types.has(evidence.type ?? '')))
    .sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''))
    .at(-1)
}

/** The attestation type each evidence type declares in DefaultEvidenceTypeCatalogue, for the reads a check returns. */
const ATTESTATION_TYPE_BY_EVIDENCE_TYPE: Record<string, string> = {
  RegisterExtract: 'present',
  [REGISTER_EXTRACT_DOCUMENT]: 'present',
  LeiCheck: 'derived',
  EuidDerivation: 'derived',
  VatDerivation: 'derived',
  VatValidation: 'active',
  EHerkenning: 'signatory',
  [MANDATE_EVIDENCE_TYPE]: 'signatory',
}

type EvidenceRead = NonNullable<CheckResult['evidence']>[number]
type Outcome = NonNullable<CheckResult['outcome']>
type Finding = { outcome: Outcome; evidence: EvidenceRead[] }

/**
 * Returns the attestation read a check declares for one evidence it read.
 *
 * @apiNote `attestationType` names the attestation the check read, when the evidence declares more than one.
 */
function readOf(evidence: Evidence, attestationType?: string): EvidenceRead {
  return {
    attestationId: `attestation-${evidence.id}-${attestationType ?? 'default'}`,
    evidenceId: evidence.id,
    evidenceType: evidence.type,
    attestationType: attestationType ?? ATTESTATION_TYPE_BY_EVIDENCE_TYPE[evidence.type ?? ''] ?? 'present',
    support: supportOf(evidence),
  }
}

/**
 * Returns a register check's outcome and the extract it read, as EnrichedAttestations reads the newest one.
 *
 * @implNote No extract yet is PENDING for all three checks. `entry-present`
 * reads the support straight (RegisterEntryPresentCheck). `name-match` and
 * `active` are NOT_APPLICABLE on an Unsupported extract (#judgeRegisterAnswer).
 * The mock has no register answer to judge, so a Supported extract reads as a
 * found, active entry under the intake name. A lookup's extract is declared
 * but sits off the document list, so the evidence modal cannot show it.
 */
function registerFinding(request: OnboardingRequest, checkId: string): Finding {
  const registered = (request.identifiers ?? []).some((identifier) =>
    REGISTER_SCHEMES.has(identifier.identifierUri?.scheme?.value ?? ''),
  )
  const lookup = registered ? lookupExtracts.get(request.id ?? '') : undefined
  // Only the entry check also reads an applicant's uploaded extract (#registerEntryPresence).
  const types = checkId === 'register.entry-present' ? ENTRY_PRESENCE_TYPES : AUTOMATIC_EXTRACT_TYPES
  // On a tie the extract on file wins: it was recorded after the lookup that shares its instant.
  const extract = [lookup, newestEvidence(request, REGISTER_SCHEMES, types)]
    .filter((candidate): candidate is Evidence => candidate !== undefined)
    .sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''))
    .at(-1)
  if (!extract) return { outcome: 'PENDING', evidence: [] }
  const evidence = [readOf(extract, checkId === 'register.active' ? 'active' : 'present')]
  const support = supportOf(extract)
  if (support === 'AwaitingJudgement') return { outcome: 'PENDING', evidence }
  if (checkId === 'register.entry-present') return { outcome: support === 'Supported' ? 'SATISFIED' : 'FAILED', evidence }
  if (support === 'Unsupported') return { outcome: 'NOT_APPLICABLE', evidence }
  // RegisterNameMatchCheck#judge: a blank intake name has nothing to compare.
  if (checkId === 'register.name-match' && !request.legalName?.trim()) return { outcome: 'MISSING', evidence }
  // Once names were compared, name-match also declares the newest VIES verdict.
  const vies = checkId === 'register.name-match' ? newestEvidence(request, new Set([VAT_SCHEME]), new Set(['VatValidation'])) : undefined
  return { outcome: 'SATISFIED', evidence: vies ? [...evidence, readOf(vies, 'active')] : evidence }
}

/**
 * Returns the VAT check's finding as IdentifierVatValidCheck does: NOT_APPLICABLE without a VAT identifier.
 *
 * @implNote With one, it reads the newest VIES verdict (`VatValidation`), and PENDING while there is none.
 */
function vatValidFinding(request: OnboardingRequest): Finding {
  const vatSchemes = new Set([VAT_SCHEME])
  if (!(request.identifiers ?? []).some((identifier) => vatSchemes.has(identifier.identifierUri?.scheme?.value ?? ''))) {
    return { outcome: 'NOT_APPLICABLE', evidence: [] }
  }
  const verdict = newestEvidence(request, vatSchemes, new Set(['VatValidation']))
  if (!verdict) return { outcome: 'PENDING', evidence: [] }
  const outcomes: Record<Support, Outcome> = { Supported: 'SATISFIED', AwaitingJudgement: 'PENDING', Unsupported: 'FAILED' }
  return { outcome: outcomes[supportOf(verdict)], evidence: [readOf(verdict)] }
}

/**
 * A matched eHerkenning settles the contact person's identity and the signing authority by itself, so those decisions
 * are Verified without the administrator, who cannot change them (designer, 2026-12-04, FigJam comments 23 and 24).
 * Backend ask: the evaluator verifies them on a matched eHerkenning.
 */
function settledByEherkenning(request: OnboardingRequest, decisionId: string | undefined): boolean {
  return (
    (decisionId === 'contact-person-identity' || decisionId === 'terms-and-conditions-accepted') &&
    request.evidenceDetails?.type === 'EHerkenning' &&
    request.evidenceDetails.matched === true
  )
}

/**
 * The decision groups for one checklist: each decision's own checks, in its own
 * evidence order, each carrying the admin's standing answer (COMP-896) —
 * `Pending` until she has answered it.
 */
function attributeRequirementsFor(
  requestId: string,
  requirements: AttributeRequirementSpec[],
  checks: CheckResult[],
): AttributeRequirement[] {
  const answers = decisionAnswers.get(requestId)
  return requirements.map((spec) => {
    const own = spec.checks
      .map(({ checkId }) => checks.find((check) => check.checkId === checkId))
      .filter((check): check is CheckResult => check !== undefined)
    return {
      id: spec.id,
      labelKey: `onboarding.evaluation.decision.${spec.id}`,
      defaultLabel: spec.defaultLabel,
      suggestedRollup: suggestedRollupOf(own) ?? null,
      checks: own,
      validationStatus: answers?.get(spec.id) ?? (settledByEherkenning(requireRequest(requestId), spec.id) ? 'Verified' : 'Pending'),
    }
  })
}

/** The evidence types that verify an identifier under each scheme, as each per-scheme verified check names them. */
const VERIFICATION_TYPES_BY_SCHEME: Record<string, ReadonlySet<string>> = {
  'urn:iso6523:0106': new Set(['RegisterExtract']),
  'urn:iso6523:0208': new Set(['RegisterExtract']),
  'urn:bdi:legal-id:euid': new Set(['EuidDerivation']),
  'urn:iso6523:0199': new Set(['LeiCheck']),
}

/**
 * Returns a per-scheme verified check's finding over that scheme's identifiers, as IdentifierSchemeVerifiedCheck does.
 *
 * @implNote NOT_APPLICABLE with none, FAILED when any is Rejected, PENDING
 * while any is Pending, and SATISFIED when all are Verified. A decided
 * rejection outranks an in-flight verification. It declares the live
 * verification evidence of those identifiers.
 */
function schemeVerifiedFinding(identifiers: Identifier[], scheme: string): Finding {
  const own = identifiers.filter((identifier) => identifier.identifierUri?.scheme?.value === scheme)
  const types = VERIFICATION_TYPES_BY_SCHEME[scheme] ?? new Set<string>()
  const evidence = own
    .flatMap((identifier) => identifier.evidences ?? [])
    .filter((item) => item.id && !item.supersededAt && types.has(item.type ?? ''))
    // A register extract declares both `present` and `active` on its own scheme.
    .flatMap((item) => (item.type === 'RegisterExtract' ? [readOf(item, 'present'), readOf(item, 'active')] : [readOf(item)]))
  const statuses = own.map((identifier) => identifier.validationStatus)
  const outcome: Outcome =
    own.length === 0
      ? 'NOT_APPLICABLE'
      : statuses.includes('Rejected')
        ? 'FAILED'
        : statuses.includes('Pending')
          ? 'PENDING'
          : 'SATISFIED'
  return { outcome, evidence }
}

/** Returns `identifier.present` as IdentifierPresentCheck does: MISSING without any identifier. */
function identifierPresentOutcome(request: OnboardingRequest): Outcome {
  return (request.identifiers ?? []).length === 0 ? 'MISSING' : 'SATISFIED'
}

/**
 * Returns `identifier.alias-scheme` as AliasSchemeIdentifierCheck does, over the country's primary scheme.
 *
 * @implNote None of that scheme is MISSING, one is SATISFIED, and more than one is FAILED.
 */
function aliasSchemeOutcome(request: OnboardingRequest): Outcome {
  const scheme = PRIMARY_SCHEME_BY_COUNTRY[request.intakeCountry ?? '']
  if (!scheme) return 'MISSING'
  const matches = (request.identifiers ?? []).filter((identifier) => identifier.identifierUri?.scheme?.value === scheme).length
  return matches === 0 ? 'MISSING' : matches === 1 ? 'SATISFIED' : 'FAILED'
}

/**
 * Returns `identifier.available` as IdentifierAvailableCheck does: FAILED when another participant holds an identifier.
 *
 * @implNote The mock's participants are its profile fixtures. Without identifiers it is NOT_APPLICABLE.
 */
function identifierAvailableOutcome(request: OnboardingRequest): Outcome {
  const identifiers = request.identifiers ?? []
  if (identifiers.length === 0) return 'NOT_APPLICABLE'
  const ownParticipantId = request.participantId
  const heldElsewhere = new Set(
    Object.entries(participantProfiles)
      .filter(([participantId]) => participantId !== ownParticipantId)
      .flatMap(([, profile]) => (profile.identifiers ?? []).map((identifier) => String(identifier.identifierUri ?? ''))),
  )
  const uriOf = (identifier: Identifier) =>
    `${identifier.identifierUri?.scheme?.value ?? ''}:${identifier.identifierUri?.value ?? ''}`
  return identifiers.some((identifier) => heldElsewhere.has(uriOf(identifier))) ? 'FAILED' : 'SATISFIED'
}

/** Returns `address.line1-present` as AddressLine1PresentCheck does: street, number, postcode and city all filled. */
function addressPresentOutcome(request: OnboardingRequest): Outcome {
  const filled = (value: string | null | undefined) => !!value?.trim()
  return filled(request.street) && filled(request.houseNumber) && filled(request.postalCode) && filled(request.city)
    ? 'SATISFIED'
    : 'MISSING'
}

/** Returns `register.no-blocked-writes` as RegisterNoBlockedWritesCheck does, from the latest Enrichment Run. */
function noBlockedWritesOutcome(requestId: string): Outcome {
  const run = enrichmentRuns.get(requestId)
  if (!run) return 'PENDING'
  return (run.blockedWrites ?? []).length === 0 ? 'SATISFIED' : 'FAILED'
}

/**
 * Returns `verification.on-file` as VerificationOnFileCheck does, with the proof it read.
 *
 * @implNote It reads the newest eHerkenning verification when Approved, and
 * every mandate document that is not Rejected. Without identifiers it is
 * NOT_APPLICABLE, and with no such proof MISSING.
 */
function verificationOnFileFinding(request: OnboardingRequest): Finding {
  if ((request.identifiers ?? []).length === 0) return { outcome: 'NOT_APPLICABLE', evidence: [] }
  const newestEherkenning = liveIdentifierEvidence(request, 'EHerkenning').at(-1)
  const onFile = [
    ...(newestEherkenning?.validationStatus === 'Approved' ? [newestEherkenning] : []),
    ...liveIdentifierEvidence(request, MANDATE_EVIDENCE_TYPE).filter((item) => supportOf(item) !== 'Unsupported'),
  ]
  return { outcome: onFile.length === 0 ? 'MISSING' : 'SATISFIED', evidence: onFile.map((item) => readOf(item)) }
}

/**
 * Returns an admin judgement's finding on one check, as JudgementFinding does: AWAITING_JUDGEMENT without one.
 *
 * @implNote The mock stores judgements apart from the evidence list and names their reads by `attestationId`.
 */
function judgementFinding(requestId: string, checkId: string): Finding {
  const judgement = judgementsByRequest.get(requestId)?.get(checkId)
  if (!judgement) return { outcome: 'AWAITING_JUDGEMENT', evidence: [] }
  const supported = judgement.verdict === 'Approved'
  return {
    outcome: supported ? 'SATISFIED' : 'FAILED',
    evidence: [
      {
        attestationId: `judgement-${requestId}-${checkId}`,
        evidenceId: judgement.evidenceId,
        evidenceType: 'AdminJudgement',
        attestationType: 'judged',
        support: supported ? 'Supported' : 'Unsupported',
      },
    ],
  }
}

/** Returns the live evidence of one type on the request's identifiers, oldest first. */
function liveIdentifierEvidence(request: OnboardingRequest, type: string): Evidence[] {
  return (request.identifiers ?? [])
    .flatMap((identifier) => identifier.evidences ?? [])
    .filter((item) => item.id && !item.supersededAt && item.type === type)
    .sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''))
}

/**
 * Returns the eHerkenning signing path as TermsSignatoryAuthorizedEherkenningCheck does.
 *
 * @implNote NOT_APPLICABLE without an eHerkenning step-up. SATISFIED when an
 * Approved one records `represents: true`, else FAILED.
 */
function eherkenningPathFinding(request: OnboardingRequest): Finding {
  const reads = liveIdentifierEvidence(request, 'EHerkenning')
  if (reads.length === 0) return { outcome: 'NOT_APPLICABLE', evidence: [] }
  const authorises = reads.some(
    (item) => supportOf(item) === 'Supported' && (item.details as Record<string, unknown> | undefined)?.represents === true,
  )
  return { outcome: authorises ? 'SATISFIED' : 'FAILED', evidence: reads.map((item) => readOf(item, 'signatory')) }
}

/** Returns the mandate signing path as TermsSignatoryAuthorizedMandateCheck does: NOT_APPLICABLE without a mandate. */
function mandatePathFinding(request: OnboardingRequest, requestId: string): Finding {
  const mandates = liveIdentifierEvidence(request, MANDATE_EVIDENCE_TYPE)
  if (mandates.length === 0) return { outcome: 'NOT_APPLICABLE', evidence: [] }
  const judgement = judgementFinding(requestId, 'terms.signatory-authorized.mandate')
  return { outcome: judgement.outcome, evidence: [...mandates.map((item) => readOf(item, 'signatory')), ...judgement.evidence] }
}

/**
 * Returns the NL signing authority as TermsSignatoryAuthorizedCompositionCheck combines its two paths.
 *
 * @implNote A standing judgement decides. Else either path SATISFIED wins, then
 * AWAITING_JUDGEMENT, then FAILED, and MISSING when neither path applies.
 */
function composedSignatoryFinding(request: OnboardingRequest, requestId: string): Finding {
  const judged = judgementFinding(requestId, 'terms.signatory-authorized')
  const paths = [eherkenningPathFinding(request), mandatePathFinding(request, requestId)]
  const evidence = [...paths.flatMap((path) => path.evidence), ...judged.evidence]
  const outcomes = paths.map((path) => path.outcome)
  const outcome: Outcome =
    judged.outcome === 'SATISFIED' || judged.outcome === 'FAILED'
      ? judged.outcome
      : outcomes.includes('SATISFIED')
        ? 'SATISFIED'
        : outcomes.includes('AWAITING_JUDGEMENT')
          ? 'AWAITING_JUDGEMENT'
          : outcomes.includes('FAILED')
            ? 'FAILED'
            : 'MISSING'
  return { outcome, evidence }
}

/**
 * Returns the two signature checks' findings from the live signature evidence, as SignatureAttestations reads it.
 *
 * @implNote `terms.signed` is SATISFIED while any signature is not
 * Unsupported. `terms.signature-accepted` is SATISFIED on an Approved one,
 * AWAITING_JUDGEMENT on a Pending one, and MISSING otherwise.
 */
function signatureFindings(request: OnboardingRequest): { signed: Finding; accepted: Finding } {
  const signatures = (request.termsAndConditionsSigned?.evidences ?? []).filter(
    (evidence) => evidence.id && !evidence.supersededAt && evidence.type === 'TermsAndConditionsSignature',
  )
  const evidence = signatures.map((item) => readOf(item, 'accepted'))
  const supports = signatures.map(supportOf)
  return {
    signed: { outcome: supports.some((support) => support !== 'Unsupported') ? 'SATISFIED' : 'MISSING', evidence },
    accepted: {
      outcome: supports.includes('Supported')
        ? 'SATISFIED'
        : supports.includes('AwaitingJudgement')
          ? 'AWAITING_JUDGEMENT'
          : 'MISSING',
      evidence,
    },
  }
}

/**
 * The evaluation is recomputed on demand server-side; the mock derives a
 * plausible checklist from the request's status and intake country, so every
 * screen state has a matching acceptance-criteria card and the cards match
 * the ones that country's evaluator produces.
 */
function signatureAcceptedCheck(request: OnboardingRequest, fromEvidenceOnly = false): CheckResult {
  const signatures = (request.termsAndConditionsSigned?.evidences ?? []).filter(
    (evidence) => evidence.id && !evidence.supersededAt,
  )
  // `fromEvidenceOnly`: the review's own path, which reads the signature's verdict alone, as the service does. A
  // request's status says nothing about its signature: an archived request may never have had it judged.
  const admitted = !fromEvidenceOnly && (request.status === 'Approved' || request.status === 'Archived')
  const submitted = !fromEvidenceOnly && request.status !== 'Created' && request.status !== 'InProgress'
  const outcome =
    // The applicant scrolls, ticks and signs; there is nothing for an administrator to judge on the
    // signature, so one on file that was not rejected holds. (Backend: the check still waits for a judgement.)
    admitted || signatures.some((evidence) => evidence.validationStatus === 'Approved' || evidence.validationStatus === 'Pending')
      ? 'SATISFIED'
      : (submitted && !request.termsAndConditionsSigned) ||
          signatures.some((evidence) => evidence.validationStatus === 'Pending')
        ? 'AWAITING_JUDGEMENT'
        : signatures.some((evidence) => evidence.validationStatus === 'Rejected')
          ? 'FAILED'
          : 'MISSING'
  return checkResult({
    checkId: 'terms.signature-accepted',
    outcome,
    submitObs: 'ADVISORY',
    acceptObs: 'BLOCKS',
    overridableAtApproval: request.intakeCountry !== 'DE',
    restatableByAdmin: true,
    messageKey: 'checks.terms.signature-accepted',
    defaultMessage: 'Terms and conditions signature is accepted',
    evidence: signatures.map((evidence) => ({
      attestationId: `attestation-${evidence.id}`,
      evidenceId: evidence.id,
      evidenceType: evidence.type,
      attestationType: 'accepted',
      support:
        evidence.validationStatus === 'Approved'
          ? 'Supported'
          : evidence.validationStatus === 'Pending'
            ? 'AwaitingJudgement'
            : 'Unsupported',
    })),
  })
}

function evaluationFor(request: OnboardingRequest): Evaluation {
  if (reviewEverywhere || reviewScenarios.has(request.id!) || reviewOutcomes.has(request.id!)) {
    return reviewEvaluationFor(request)
  }
  const { approvalOverrideCeiling, attributeRequirements } = checkSetFor(request.intakeCountry)
  const requestId = request.id!
  const stuck = requestId === STUCK_ENRICHMENT_REQUEST_ID

  // The check's own finding, with `restatableByAdmin` where the service's check returns true.
  const composed = attributeRequirements.some((requirement) =>
    requirement.checks.some((check) => check.checkId === 'terms.signatory-authorized.eherkenning'),
  )
  const ownFinding = (spec: CheckSpec): Partial<CheckResult> => {
    if (REGISTER_EXTRACT_CHECKS.has(spec.checkId)) return { ...registerFinding(request, spec.checkId), restatableByAdmin: true }
    if (spec.checkId === 'identifier.vat-valid') return { ...vatValidFinding(request), restatableByAdmin: true }
    if (spec.scheme) return { ...schemeVerifiedFinding(request.identifiers ?? [], spec.scheme), restatableByAdmin: true }
    switch (spec.checkId) {
      case 'terms.signed':
        return { ...signatureFindings(request).signed, restatableByAdmin: true }
      case 'terms.signature-accepted':
        return { ...signatureFindings(request).accepted, restatableByAdmin: true }
      case 'terms.signatory-authorized':
        // NL composes both signing paths; BE and DE judge it alone (TermsSignatoryAuthorizedCheck).
        return {
          ...(composed ? composedSignatoryFinding(request, requestId) : judgementFinding(requestId, spec.checkId)),
          restatableByAdmin: true,
        }
      case 'terms.signatory-authorized.eherkenning':
        return eherkenningPathFinding(request)
      case 'terms.signatory-authorized.mandate':
        return { ...mandatePathFinding(request, requestId), restatableByAdmin: true }
      case 'identifier.present':
        return { outcome: identifierPresentOutcome(request) }
      case 'identifier.alias-scheme':
        return { outcome: aliasSchemeOutcome(request) }
      case 'identifier.available':
        return { outcome: identifierAvailableOutcome(request) }
      case 'address.line1-present':
        return { outcome: addressPresentOutcome(request) }
      case 'register.no-blocked-writes':
        return { outcome: noBlockedWritesOutcome(requestId) }
      case 'verification.on-file':
        return verificationOnFileFinding(request)
    }
    throw new Error(`The mock has no rule for check ${spec.checkId}`)
  }

  const findingFor = (spec: CheckSpec): Partial<CheckResult> => {
    const finding = ownFinding(spec)
    // The service names the step a PENDING or MISSING check waits on, and
    // `not-configured` when no composed step produces what it reads — the stuck
    // request's register checks, which no register lookup will ever answer.
    const waiting = finding.outcome === 'PENDING' || finding.outcome === 'MISSING'
    return {
      ...finding,
      ...(stuck && waiting && REGISTER_EXTRACT_CHECKS.has(spec.checkId) ? { awaitingStep: 'not-configured' } : {}),
    }
  }

  const checkFor = (spec: CheckSpec): CheckResult => {
    // The scheme is the mock's own input, not a field the service sends.
    return checkResult({
      checkId: spec.checkId,
      outcome: 'PENDING',
      submitObs: spec.submitObs,
      acceptObs: spec.acceptObs,
      messageKey: spec.messageKey,
      defaultMessage: spec.defaultMessage,
      ...findingFor(spec),
      // Evaluation#overridableAtApproval: never BLOCKS_TECHNICAL, else acceptObs at
      // or below the country's ceiling (ADR-00024).
      overridableAtApproval:
        spec.acceptObs !== 'BLOCKS_TECHNICAL' &&
        SEVERITY_ORDER.indexOf(spec.acceptObs) <= SEVERITY_ORDER.indexOf(approvalOverrideCeiling),
    })
  }

  const checks: CheckResult[] = attributeRequirements.flatMap((requirement) => requirement.checks).map(checkFor)
  return {
    rollup: requestRollupOf(checks),
    checks,
    attributeRequirements: attributeRequirementsFor(requestId, attributeRequirements, checks),
  }
}

/**
 * The checklist of a request the mock toolbar put in a three-step review state. The check ids, severities and their
 * order are the real NL evaluator's (`CtnNlOnboardingEvaluator`): `verification.on-file` is a company check that
 * reads whether a matched eHerkenning or a live mandate is on file, never an admin judgement, and the contact-person
 * decision has no checks of its own, as the administrator answers it as a whole.
 * Per country, as the NL, BE and DE evaluators compose them: Belgium has no contact-person step; Germany has no register checks, verifies the EUID by hand and allows no override.
 */
function reviewEvaluationFor(request: OnboardingRequest): Evaluation {
  const id = request.id!
  const judgement = (checkId: string) => judgementsByRequest.get(id)?.get(checkId)
  const judged = (checkId: string): CheckResult['outcome'] => {
    const verdict = judgement(checkId)?.verdict
    return !verdict ? 'AWAITING_JUDGEMENT' : verdict === 'Approved' ? 'SATISFIED' : 'FAILED'
  }
  const check = (
    checkId: string,
    outcome: CheckResult['outcome'],
    submitObs: CheckResult['submitObs'],
    acceptObs: CheckResult['acceptObs'],
    defaultMessage: string,
  ): CheckResult => checkResult({
    checkId,
    outcome,
    submitObs,
    acceptObs,
    overridableAtApproval: acceptObs === 'BLOCKS',
    messageKey: `onboarding.evaluation.${checkId}`,
    defaultMessage,
  })
  const country = request.intakeCountry ?? 'NL'
  const german = country === 'DE'
  const dutch = country === 'NL'
  const dutchManualIdentity = dutch && isManualIdScenario(reviewScenarios.get(id))
  const manualIdentity = dutchManualIdentity || german
  const contactStep = dutch || german
  // Germany's override ceiling is ADVISORY: nothing that blocks approval there can be waved through.
  const overridable = (result: CheckResult): CheckResult => ({
    ...result,
    overridableAtApproval: result.acceptObs === 'BLOCKS' && !german,
  })
  const identifiers = request.identifiers ?? []
  const ofScheme = (scheme: string) => identifiers.filter((identifier) => identifier.identifierUri?.scheme?.value === scheme)
  // `IdentifierSchemeVerifiedCheck`: none of the scheme is NOT_APPLICABLE, else the identifiers' own status.
  const schemeVerified = (scheme: string): CheckResult['outcome'] => {
    const own = ofScheme(scheme)
    if (own.length === 0) return 'NOT_APPLICABLE'
    if (own.some((identifier) => identifier.validationStatus === 'Rejected')) return 'FAILED'
    if (own.some((identifier) => identifier.validationStatus === 'Pending')) return 'PENDING'
    return 'SATISFIED'
  }
  const evidences = identifiers.flatMap((identifier) => identifier.evidences ?? [])
  const extract = evidences.find((evidence) => evidence.type === 'RegisterExtract' && !evidence.supersededAt)
  const extractDetails = (extract?.details ?? {}) as {
    registrationEndDate?: string | null
    officialName?: string
    statutoryName?: string
  }
  const extractApproved = extract?.validationStatus === 'Approved'
  const extractRefused = extract?.validationStatus === 'Rejected' || extract?.validationStatus === 'Expired'
  // The register checks read the newest extract, as `RegisterEntryPresentCheck` and `RegisterActiveCheck` do: nothing
  // fetched yet is PENDING, never a success.
  const entryPresent: CheckResult['outcome'] = extractApproved ? 'SATISFIED' : extractRefused ? 'FAILED' : 'PENDING'
  const active: CheckResult['outcome'] = !extractApproved
    ? extractRefused
      ? 'NOT_APPLICABLE'
      : 'PENDING'
    : extractDetails.registrationEndDate && new Date(extractDetails.registrationEndDate).getTime() < Date.now()
      ? 'FAILED'
      : 'SATISFIED'
  // `RegisterNoBlockedWritesCheck` reads the last enrichment run; the register's own extract is that run's result.
  const run = enrichmentRuns.get(id)
  const noBlockedWrites: CheckResult['outcome'] =
    run?.status === 'SUCCEEDED' || (extractApproved && extract?.source === 'Automatic') ? 'SATISFIED' : 'PENDING'
  const mandate = evidences.find((evidence) => evidence.type === 'Mandate' && !evidence.supersededAt)
  const eHerkenningMatched = request.evidenceDetails?.type === 'EHerkenning' && request.evidenceDetails.matched === true
  const own = ofScheme(countryScheme(country))
  const signatures = (request.termsAndConditionsSigned?.evidences ?? []).filter((evidence) => !evidence.supersededAt)

  const company: CheckResult[] = [
    check('identifier.present', identifiers.length ? 'SATISFIED' : 'MISSING', 'BLOCKS', 'BLOCKS_TECHNICAL', 'An identifier is present'),
    // `AddressLine1PresentCheck`, NL only: street, house number, postal code and city all given.
    ...(dutch
      ? [
          check(
            'address.line1-present',
            [request.street, request.houseNumber, request.postalCode, request.city].every((part) => !!part?.trim())
              ? 'SATISFIED'
              : 'MISSING',
            'BLOCKS',
            'BLOCKS',
            'The statutory address is present',
          ),
        ]
      : []),
    // Germany has no register the service can query: `CtnDeOnboardingEvaluator` asks for the identifier, the country's
    // scheme (the EUID) and the EUID's verification instead, which the administrator gives on the identifier itself.
    ...(german
      ? []
      : [
          check('register.entry-present', entryPresent, 'ADVISORY', 'BLOCKS', 'Company entry is present in the business register'),
          check('register.active', active, 'ADVISORY', 'ADVISORY', 'Company is active in the business register'),
        ]),
    check(
      'identifier.available',
      reviewScenarios.get(id) === 'blocked' ? 'FAILED' : 'SATISFIED',
      'ADVISORY',
      'BLOCKS_TECHNICAL',
      'This company is not yet a participant',
    ),
    check(
      'identifier.alias-scheme',
      own.length === 1 ? 'SATISFIED' : own.length ? 'FAILED' : 'MISSING',
      'BLOCKS',
      'BLOCKS_TECHNICAL',
      "The country's identifier scheme is present",
    ),
    german
      ? check('identifier.euid.verified', schemeVerified(EUID_SCHEME), 'ADVISORY', 'BLOCKS', 'EUID is verified')
      : check('identifier.euid.verified', schemeVerified(EUID_SCHEME), 'ADVISORY', 'ADVISORY', 'EUID is verified'),
    // LEI and VAT are EU identifiers, so a German request is checked for them too (designer, FigJam comment 14).
    // For the backend: run these two checks for every country.
    check('identifier.lei.verified', schemeVerified('urn:iso6523:0199'), 'ADVISORY', 'ADVISORY', 'LEI is verified'),
    check('identifier.vat-valid', 'NOT_APPLICABLE', 'ADVISORY', 'ADVISORY', 'VAT number is valid'),
    ...(german
      ? []
      : [check('register.no-blocked-writes', noBlockedWrites, 'ADVISORY', 'ADVISORY', 'No conflicts found during enrichment')]),
  ].map(overridable)
  if (dutch && !dutchManualIdentity) {
    // `VerificationOnFileCheck`: a matched eHerkenning, or a mandate not rejected, is on file.
    const mandateOnFile = !!mandate && mandate.validationStatus !== 'Rejected'
    company.push({
      ...overridable(
        check(
          'verification.on-file',
          eHerkenningMatched || mandateOnFile ? 'SATISFIED' : 'MISSING',
          'BLOCKS',
          'ADVISORY',
          'Contact person is who they say they are',
        ),
      ),
      // The service's own message key for this check, which does not follow the `onboarding.evaluation.<checkId>` shape.
      messageKey: 'onboarding.evaluation.verification-on-file',
      evidence: mandateOnFile
        ? [{ attestationId: `attestation-${mandate.id}`, evidenceId: mandate.id, evidenceType: mandate.type, attestationType: 'control', support: 'Supported' }]
        : [],
    })
  }
  const contact: CheckResult[] = manualIdentity
    ? [check('identity.signatory-verified', judged('identity.signatory-verified'), 'ADVISORY', 'BLOCKS', 'Signatory identity is verified')]
    : []
  const signing: CheckResult[] = [
    check('terms.signed', signatures.length ? 'SATISFIED' : 'MISSING', 'BLOCKS', 'BLOCKS', 'Terms and conditions are signed'),
    signatureAcceptedCheck(request, true),
    // The Netherlands composes the signatory from eHerkenning or the mandate; Belgium and Germany only ask for the
    // administrator's judgement, which blocks nothing.
    dutch
      ? check(
          'terms.signatory-authorized',
          // A request the wizard sent with its documents tagged rests on the ones that show who may sign.
          eHerkenningMatched
            ? 'SATISFIED'
            : mandate || reviewScenarios.get(id) === 'applicant-tagged'
              ? judged('terms.signatory-authorized')
              : 'MISSING',
          'ADVISORY',
          'BLOCKS',
          'Signatory is authorised to represent the company',
        )
      : check('terms.signatory-authorized', judged('terms.signatory-authorized'), 'ADVISORY', 'ADVISORY', 'Signatory is authorised to represent the company'),
  ].map(overridable)
  const answers = decisionAnswers.get(id)
  // A standing judgement is attested on its check, as the service reads it back from its AdminJudgement evidence.
  const withJudgement = (checks: CheckResult[]): CheckResult[] =>
    checks.map((result) => {
      const standing = judgement(result.checkId ?? '')
      if (!standing) return result
      return {
        ...result,
        evidence: [
          ...(result.evidence ?? []),
          {
            attestationId: `attestation-judgement-${result.checkId}`,
            // The judgement's own evidence row, which the request read carries in `judgements`: the screen reads who
            // judged, when and why from it.
            evidenceId: standing.evidenceId,
            evidenceType: 'AdminJudgement',
            attestationType: 'judgement',
            support: standing.verdict === 'Approved' ? 'Supported' : 'Unsupported',
          },
        ],
      }
    })
  const decision = (decisionId: string, defaultLabel: string, own: CheckResult[]): AttributeRequirement => {
    const checks = withJudgement(own)
    return {
      id: decisionId,
      labelKey: `onboarding.evaluation.decision.${decisionId}`,
      defaultLabel,
      suggestedRollup: suggestedRollupOf(checks) ?? null,
      checks,
      validationStatus: answers?.get(decisionId) ?? (settledByEherkenning(request, decisionId) ? 'Verified' : 'Pending'),
    }
  }
  // A country with no evaluator of its own gets the service's `DefaultOnboardingEvaluator`: one decision, the
  // registration confirmed, and no register to query, so the administrator judges the register question herself.
  if (!dutch && !german && country !== 'BE') {
    const floor: CheckResult[] = withJudgement([
      check('identifier.present', identifiers.length ? 'SATISFIED' : 'MISSING', 'BLOCKS', 'BLOCKS_TECHNICAL', 'An identifier is present'),
      check(
        'identifier.available',
        reviewScenarios.get(id) === 'blocked' ? 'FAILED' : 'SATISFIED',
        'ADVISORY',
        'BLOCKS_TECHNICAL',
        'This company is not yet a participant',
      ),
      check('identifier.alias-scheme', identifiers.length ? 'SATISFIED' : 'MISSING', 'ADVISORY', 'BLOCKS_TECHNICAL', "The country's identifier scheme is present"),
      check('register.manual-judgement', judged('register.manual-judgement'), 'ADVISORY', 'BLOCKS', 'Register details are checked by hand'),
    ])
    return {
      rollup: request.rollup ?? 'WAITING',
      checks: floor,
      attributeRequirements: [
        {
          id: 'registration-confirmed',
          labelKey: 'onboarding.evaluation.decision.registration-confirmed',
          defaultLabel: 'Company registration confirmed',
          suggestedRollup: suggestedRollupOf(floor) ?? null,
          checks: floor,
          validationStatus: answers?.get('registration-confirmed') ?? 'Pending',
        },
      ],
    }
  }
  const attributeRequirements = [
    decision('valid-registered-company', 'Valid, registered company', company),
    ...(contactStep ? [decision('contact-person-identity', manualIdentity ? 'Signatory identity' : "Contact person's identity", contact)] : []),
    decision('terms-and-conditions-accepted', 'Terms & conditions signed', signing),
  ]
  return {
    rollup: request.rollup ?? 'WAITING',
    checks: [...company, ...(contactStep ? contact : []), ...signing],
    attributeRequirements,
  }
}

let mintedRequests = 0
const mintRequestId = () =>
  `99999999-0000-4000-8000-${String(++mintedRequests).padStart(12, '0')}`

let mintedEvidence = 0
const mintEvidenceId = () =>
  `88888888-0000-4000-8000-${String(++mintedEvidence).padStart(12, '0')}`

/**
 * Mirrors `AdminOnboardingReqResp.forAdminList`, which maps every evidence through
 * `EvidenceResp.from(e, Map.of())`: the admin list projection never carries an evidence's
 * `details` (its `documentId`/`fileName`) — only the byId read does. Stripping it here, at read
 * time, keeps the queue itself as the one stored shape and lets both projections derive from
 * it, the way the two backend factories share one `OnboardingRequest`.
 */
function stripEvidenceDetails(evidence: Evidence): Evidence {
  return { ...evidence, details: {} }
}

/** A queue row as the admin reads it: without the applicant-side marker, which the admin endpoints never send. */
function toAdminView(row: MockQueueRow): AdminOnboardingRequest {
  const view = clone(row)
  delete view.awaitingHolderConfirmation
  return view
}

function toAdminListView(request: MockQueueRow): AdminOnboardingRequest {
  // The rollup reads the full evidence, before the list drops its details.
  const view = { ...toAdminView(request), rollup: evaluationFor(request).rollup }
  view.identifiers = (view.identifiers ?? []).map((identifier) => ({
    ...identifier,
    evidences: (identifier.evidences ?? []).map(stripEvidenceDetails),
  }))
  if (view.termsAndConditionsSigned) {
    view.termsAndConditionsSigned = {
      ...view.termsAndConditionsSigned,
      evidences: (view.termsAndConditionsSigned.evidences ?? []).map(stripEvidenceDetails),
    }
  }
  view.judgements = judgementRows(request.id ?? '').map(stripEvidenceDetails)
  return view
}

/**
 * Returns `view` with its stoplight set from its live evaluation, as the service sets `rollup` at read time.
 *
 * @implNote The fixtures store no rollup, so the detail read shows the one the checks add up to.
 */
function withDerivedRollup<T extends OnboardingRequest>(view: T): T {
  view.rollup = evaluationFor(view).rollup
  return view
}

/**
 * The mock queue's write hooks for an association's own mock endpoints: its intake and edit bodies are its own, so
 * Core's mock only stores what they produce.
 */
// ---- Assessments: the admission and the reassessments of a participant (a backend ask) ---------------------------

/** Every participant's reassessments, as this mock run has them; the admission is derived from the participant. */
let assessments: ParticipantAssessment[] = []
/**
 * The review records of the reassessments: the participant's data with that run's check results. Read through the
 * request reads, so the review screen shows them, but never in the onboarding queue.
 */
let assessmentRows: MockQueueRow[] = []
/** Per review record: the outcomes that run found where they differ from what the review's own data gives. */
let assessmentOutcomes = new Map<string, Record<string, CheckResult['outcome']>>()
/** Which reassessment moment the toolbar seeded, until the next reset. */
let assessmentScenario: AssessmentScenario | undefined

/** A queue row, or a reassessment's review record. */
function findRow(requestId: string): MockQueueRow | undefined {
  return queue.find((request) => request.id === requestId) ?? assessmentRows.find((row) => row.id === requestId)
}

/** Checks only an admission asks: a reassessment never runs them. */
const ADMISSION_ONLY_CHECKS: ReadonlySet<string> = new Set(['identifier.available', 'verification.on-file'])
/** Who signed and whether they may was settled at the admission: a reassessment looks at the organisation only. */
const ADMISSION_ONLY_DECISIONS: ReadonlySet<string> = new Set(['contact-person-identity', 'terms-and-conditions-accepted'])

/**
 * A reassessment's evaluation: the country's checks without the admission-only ones, with that run's outcomes. While it
 * runs, the checks it has not reached yet wait. Any other request's evaluation is returned as it is.
 */
function withAssessmentRun(row: MockQueueRow, evaluation: Evaluation): Evaluation {
  const outcomes = assessmentOutcomes.get(row.id ?? '')
  if (!outcomes) return evaluation
  const assessment = assessments.find((candidate) => candidate.reviewId === row.id)
  const running = assessment?.state === 'Running' || assessment?.state === 'Interrupted'
  let ran = 0
  const adjust = (check: CheckResult): CheckResult => {
    const reached = !running || ran++ < (assessment?.progress.done ?? 0)
    return { ...check, outcome: reached ? (outcomes[check.checkId ?? ''] ?? check.outcome) : 'MISSING' }
  }
  const keep = (check: CheckResult) => !ADMISSION_ONLY_CHECKS.has(check.checkId ?? '')
  const attributeRequirements = (evaluation.attributeRequirements ?? [])
    .filter((requirement) => !ADMISSION_ONLY_DECISIONS.has(requirement.id ?? ''))
    .map((requirement) => ({ ...requirement, checks: (requirement.checks ?? []).filter(keep).map(adjust) }))
  return { ...evaluation, attributeRequirements, checks: attributeRequirements.flatMap((requirement) => requirement.checks) }
}

/** How many checks a reassessment's review runs. */
function assessmentCheckCount(row: MockQueueRow): number {
  return (evaluationFor(row).attributeRequirements ?? [])
    .filter((requirement) => !ADMISSION_ONLY_DECISIONS.has(requirement.id ?? ''))
    .flatMap((requirement) => requirement.checks ?? [])
    .filter((check) => !ADMISSION_ONLY_CHECKS.has(check.checkId ?? '')).length
}

const extractOf = (row: MockQueueRow) =>
  (row.identifiers ?? []).flatMap((identifier) => identifier.evidences ?? []).find((evidence) => evidence.type === 'RegisterExtract')

/**
 * A reassessment's review record for the design participant: North Sea's own data, as its admission reviewed it, with
 * what the register and GLEIF answer on `startedAt`.
 */
function designAssessmentReview(id: string, startedAt: string): MockQueueRow {
  const row: MockQueueRow = adminOnboardingRequest({
    id,
    status: 'NeedsReview',
    createdAt: startedAt,
    submittedAt: startedAt,
    updatedAt: startedAt,
    legalName: NORTH_SEA.legalName,
    applicantName: 'Arda Yilmaz',
    applicantEmail: 'arda.yilmaz@north.nl',
    representativeRole: 'Directeur',
    representativePhone: '06 1234 5678',
    intakeCountry: 'NL',
    countryCode: 'NL',
    street: NORTH_SEA.street,
    houseNumber: NORTH_SEA.houseNumber,
    addition: NORTH_SEA.addition,
    postalCode: NORTH_SEA.postalCode,
    city: NORTH_SEA.city,
    website: NORTH_SEA.website,
    identifiers: [
      {
        id: `${id.slice(0, 8)}-0000-4000-8000-00000000c0c0`,
        label: `KvK ${NORTH_SEA.kvk}`,
        identifierUri: { scheme: { value: 'urn:iso6523:0106' }, value: NORTH_SEA.kvk },
        validationStatus: 'Verified',
        primary: true,
        evidences: [],
      },
    ],
  })
  row.tradeName = 'NSL'
  applyReviewScenario(row, 'all-good', Date.parse(startedAt))
  const lei = row.identifiers?.find((identifier) => identifier.identifierUri?.scheme?.value === 'urn:iso6523:0199')
  if (lei) Object.assign(lei, { label: `LEI ${NORTH_SEA.lei}`, identifierUri: { scheme: { value: 'urn:iso6523:0199' }, value: NORTH_SEA.lei } })
  const extract = extractOf(row)
  if (extract) Object.assign(extract.details ?? {}, { registrationStartDate: '2011-04-05', address: ADMISSION_ADDRESS })
  return row
}

/**
 * A reassessment's review record for any other participant: its profile's company and identifiers, reviewed the way its
 * country reviews a request that is ready to approve.
 */
function profileAssessmentReview(id: string, profile: ParticipantProfile, startedAt: string): MockQueueRow {
  const entity = profile.legalEntity
  const country = entity?.countryCode ?? 'NL'
  const signatory = (profile.contacts ?? []).find((candidate) => candidate.contactType === 'Primary')
  const row: MockQueueRow = adminOnboardingRequest({
    id,
    status: 'NeedsReview',
    createdAt: startedAt,
    submittedAt: startedAt,
    updatedAt: startedAt,
    legalName: entity?.primaryLegalName ?? '',
    intakeCountry: country,
    countryCode: country,
    street: entity?.street,
    houseNumber: entity?.houseNumber,
    postalCode: entity?.postalCode,
    city: entity?.city,
    website: entity?.website,
    applicantName: signatory?.fullName ?? undefined,
    applicantEmail: signatory?.email ?? undefined,
    representativePhone: signatory?.phone ?? undefined,
    identifiers: (profile.identifiers ?? []).map((identifier, index) => {
      const [, scheme = '', value = ''] = /^(.*):([^:]+)$/.exec(identifier.identifierUri ?? '') ?? []
      return {
        id: `${id.slice(0, 8)}-0000-4000-8000-${String(index).padStart(12, '0')}`,
        label: value,
        identifierUri: { scheme: { value: scheme }, value },
        validationStatus: identifier.validationStatus ?? 'Pending',
        primary: !!identifier.primary,
        evidences: [],
      }
    }),
  })
  const own = clone(row)
  applyReviewScenario(row, country === 'DE' ? 'german-ready' : country === 'BE' ? 'belgian' : 'all-good', Date.parse(startedAt))
  // The Belgian preset is another company: this one keeps its own name, address, people and numbers.
  if (country === 'BE') {
    const { legalName, street, houseNumber, postalCode, city, website, applicantName, applicantEmail, representativePhone } = own
    Object.assign(row, { legalName, street, houseNumber, postalCode, city, website, applicantName, applicantEmail, representativePhone })
    row.representativeRole = null
    row.identifiers = (row.identifiers ?? []).map((identifier) => {
      const mine = own.identifiers?.find((candidate) => candidate.identifierUri?.scheme?.value === identifier.identifierUri?.scheme?.value)
      return { ...identifier, label: mine?.label ?? identifier.label, identifierUri: mine?.identifierUri ?? identifier.identifierUri }
    })
    const admitted = profileExtract(profile)
    const extract = extractOf(row)
    if (extract && admitted) extract.details = clone(admitted.details)
  }
  row.tradeName = participantDetailAsks[profile.participantId ?? '']?.tradeName ?? null
  // The documents carry the kind they were tagged with at the admission.
  for (const evidence of (row.identifiers ?? []).flatMap((identifier) => identifier.evidences ?? [])) {
    const details = evidence.details as Record<string, unknown> | undefined
    if (!details?.documentId || details.documentKind) continue
    details.documentKind = evidence.type === 'RegisterExtract' ? 'register-extract' : evidence.type === 'Mandate' ? 'signing-authority' : 'identity'
  }
  return row
}

/** The register extract a participant keeps: the register's data, not an uploaded file. */
const profileExtract = (profile: ParticipantProfile) =>
  (profile.identifiers ?? []).flatMap((identifier) => identifier.evidence ?? []).find((evidence) => evidence.type === 'RegisterExtract' && evidence.source === 'Automatic')

/** Where a reassessment opens: its own page, under its participant. */
const assessmentPath = (assessment: ParticipantAssessment) =>
  `/admin/participants/${assessment.participantId}/assessments/${assessment.id}`

/** Stores a reassessment with its review record, the outcomes its run found and its activity so far. */
function storeReassessment(
  assessment: ParticipantAssessment,
  row: MockQueueRow,
  outcomes: Record<string, CheckResult['outcome']>,
  activity: OnboardingActivity[],
  run?: EnrichmentRun,
): void {
  assessmentRows = [...assessmentRows.filter((candidate) => candidate.id !== row.id), row]
  assessmentOutcomes.set(row.id!, { ...outcomes })
  const extract = extractOf(row)
  if (extract?.source === 'Automatic') extract.validationStatus = outcomes['register.active'] === 'FAILED' ? 'Rejected' : 'Approved'
  reviewScenarios.set(row.id!, 'all-good')
  assessment.progress.total = assessmentCheckCount(row)
  if (assessment.state !== 'Running' && assessment.state !== 'Interrupted') assessment.progress.done = assessment.progress.total
  assessments = [...assessments.filter((candidate) => candidate.id !== assessment.id), assessment]
  activityLog.set(row.id!, activity)
  enrichmentRuns.set(row.id!, run ?? {
    id: mintEnrichmentRunId(),
    trigger: 'MANUAL',
    status: 'SUCCEEDED',
    failureReason: null,
    blockedWrites: [],
    enricherOutcomes: [],
    ranAt: assessment.startedAt,
  })
}

/** One activity entry of a reassessment, by the admin unless another actor is named. */
function assessmentEvent(kind: string, occurredAt: string, reason?: string, actorName: string | null = MOCK_ADMIN_NAME): OnboardingActivity {
  return onboardingActivity({
    kind,
    occurredAt,
    reason: reason ?? null,
    actor: actorName ? MOCK_ADMIN_USER_ID : null,
    actorName,
    actorResolution: actorName ? 'Known' : null,
  })
}

/** The activity a decision is logged as: its outcome is the entry's name. */
const CLOSED_EVENT: Readonly<Record<Exclude<AssessmentOutcome, 'Admitted'>, string>> = {
  NoAction: 'reassessment-no-action',
  Suspended: 'reassessment-suspended',
  Reactivated: 'reassessment-reactivated',
  Terminated: 'reassessment-terminated',
}

const minutesAfter = (iso: string, minutes: number) => new Date(Date.parse(iso) + minutes * 60_000).toISOString()

/** The design participant's September reassessment: nothing changed, no action needed; suspended in the suspended moment. */
function seedSeptemberReassessment(suspended: boolean): void {
  const { decidedAt, reason } = SEPTEMBER_REASSESSMENT
  const outcome = suspended ? 'Suspended' : 'NoAction'
  const outcomeReason = suspended ? DESIGN_SUSPENSION.reason : reason
  const at = suspended ? DESIGN_SUSPENSION.at : decidedAt
  // A suspended participant was suspended by that reassessment: it ran on the day of the suspension.
  const startedAt = previousAssessmentStart(suspended)
  const row = designAssessmentReview(DESIGN_ASSESSMENT_REVIEW.september, startedAt)
  storeReassessment(
    {
      id: DESIGN_ASSESSMENT.september,
      participantId: DESIGN_PARTICIPANT_ID,
      kind: 'Reassessment',
      state: 'Finished',
      startedAt,
      startedBy: ASSESSOR_NAME,
      decidedAt: at,
      decidedBy: ASSESSOR_NAME,
      outcome,
      outcomeReason,
      reviewId: row.id!,
      baseline: { kind: 'Admission', decidedAt: NORTH_SEA.admittedAt },
      changes: [],
      overrides: designOverrides(),
      progress: { done: 0, total: 0 },
    },
    row,
    { 'identifier.lei.verified': 'FAILED' },
    [
      assessmentEvent(CLOSED_EVENT[outcome], at, outcomeReason, ASSESSOR_NAME),
      assessmentEvent('reassessment-started', startedAt, undefined, ASSESSOR_NAME),
    ],
  )
  const summary = allParticipantSummaries.find((candidate) => candidate.participantId === DESIGN_PARTICIPANT_ID)
  if (summary) summary.lastAssessedAt = at
}

/** When the design participant's previous reassessment started, and so when its sources were fetched. */
function previousAssessmentStart(suspended: boolean): string {
  return suspended ? new Date(Date.parse(DESIGN_SUSPENSION.at) - 80 * 60_000).toISOString() : SEPTEMBER_REASSESSMENT.startedAt
}

/** The design participant's assessments every participant detail state shows: the admission, then September's. */
function seedDesignAssessments(suspended: boolean): void {
  assessments = assessments.filter((assessment) => assessment.participantId !== DESIGN_PARTICIPANT_ID)
  seedSeptemberReassessment(suspended)
}

/** The changes the current reassessment finds on North Sea: it moved, and its LEI holds again. */
function designChanges(): AssessmentChange[] {
  return [
    { checkId: 'register.active', field: 'address', before: ADMISSION_ADDRESS, source: 'KvK', fetchedAt: SEPTEMBER_REASSESSMENT.startedAt },
    {
      checkId: 'identifier.lei.verified',
      field: 'lei',
      beforeOutcome: 'FAILED',
      source: 'GLEIF',
      fetchedAt: SEPTEMBER_REASSESSMENT.startedAt,
    },
  ]
}

/** The override that stands on the design participant since its admission: its LEI was not valid. */
const designOverrides = (): AssessmentOverride[] => [{ checkId: 'identifier.lei.verified', ...LEI_OVERRIDE }]
const overridesOf = (participantId: string) => (participantId === DESIGN_PARTICIPANT_ID ? designOverrides() : [])

/** What a country's reassessment finds: North Sea's changes, Belgium's new address, nothing where no register is queried. */
function storyChanges(story: AssessmentStory): AssessmentChange[] {
  if (story.participantId === DESIGN_PARTICIPANT_ID) return designChanges()
  const profile = participantProfiles[story.participantId]
  const admitted = profile && profileExtract(profile)
  if (!story.register || !admitted) return []
  const before = (admitted.details as { address?: string } | undefined)?.address ?? ''
  return [{ checkId: 'register.active', field: 'address', before, source: story.register, fetchedAt: admitted.createdAt ?? '' }]
}

/** The review record of a story's reassessment, as the register answers now: at the new address when it `moved`. */
function storyReview(story: AssessmentStory, id: string, startedAt: string, moved: boolean): MockQueueRow {
  const row = story.participantId === DESIGN_PARTICIPANT_ID
    ? designAssessmentReview(id, startedAt)
    : profileAssessmentReview(id, participantProfiles[story.participantId]!, startedAt)
  const extract = extractOf(row)
  if (moved && extract?.source === 'Automatic') Object.assign(extract.details ?? {}, { address: story.movedAddress })
  return row
}

/**
 * Seeds the design participant with the reassessment the toolbar state shows, and returns the page to open: the
 * current reassessment, or September's for the finished one.
 */
export function seedMockAssessment(scenario: AssessmentScenario, country: AssessmentCountry = 'NL'): string {
  const story = ASSESSMENT_STORY[country]
  const suspended = scenario === 'suspended-changes'
  if (country === 'NL') seedMockParticipantDetail(suspended ? 'suspended' : 'full')
  else {
    installCountryParticipant(country)
    assessments = assessments.filter((assessment) => assessment.participantId !== story.participantId)
  }
  assessmentScenario = scenario

  const incomplete = scenario === 'incomplete' || scenario === 'finished-incomplete'
  const finished = scenario === 'finished' || scenario === 'finished-incomplete'
  const answered = scenario === 'info-answered' || scenario === 'finished'
  const infoRequested = scenario === 'info-requested' || answered
  // A question goes out after the checks ran, so a reassessment with one started a day before it.
  const startedAt = new Date(Date.now() - (infoRequested ? 3 * 86_400_000 : 50 * 60_000)).toISOString()
  const evidenceState = scenario === 'extract-expired' ? 'Expired' : scenario === 'extract-missing' ? 'Missing' : undefined
  const changed = !['no-changes', 'failed-check', 'still-fails', 'new-check'].includes(scenario) && !evidenceState
  const row = storyReview(story, story.reviewId, startedAt, changed)
  const extract = extractOf(row)
  const outcomes: Record<string, CheckResult['outcome']> = {}
  let changes = changed ? storyChanges(story) : []
  if (suspended) {
    if (extract) Object.assign(extract.details ?? {}, { address: ADMISSION_ADDRESS, registrationEndDate: DEREGISTERED_ON })
    outcomes['register.active'] = 'FAILED'
    // The company is still in the register, as struck off: only being active fails.
    outcomes['register.entry-present'] = 'SATISFIED'
    changes = [
      { checkId: 'register.active', beforeOutcome: 'SATISFIED', source: 'KvK', fetchedAt: previousAssessmentStart(true) },
      {
        checkId: 'register.active',
        field: 'registrationStatus',
        before: `Ingeschreven sinds ${formatDutchDate('2011-04-05')}`,
        source: 'KvK',
        fetchedAt: previousAssessmentStart(true),
      },
    ]
  }
  // The LEI that was set aside at the admission still does not hold: the override stands, and asks nothing again.
  if (country === 'NL' && (suspended || !changed)) outcomes['identifier.lei.verified'] = 'FAILED'
  if (scenario === 'failed-check') {
    outcomes['identifier.euid.verified'] = 'FAILED'
    changes = [{ checkId: 'identifier.euid.verified', beforeOutcome: 'SATISFIED', source: 'EUID', fetchedAt: SEPTEMBER_REASSESSMENT.startedAt }]
  }
  // It failed at the last review too, so nothing changed.
  if (scenario === 'still-fails') outcomes['identifier.euid.verified'] = 'FAILED'
  if (scenario === 'new-check') {
    // Since the last review the btw number is checked too, and the LEI no longer is.
    outcomes['identifier.vat-valid'] = 'SATISFIED'
    outcomes['identifier.lei.verified'] = 'NOT_APPLICABLE'
    row.identifiers = [...(row.identifiers ?? []), {
      id: `${row.id!.slice(0, 8)}-0000-4000-8000-00000000c0c1`,
      label: NEW_VAT_NUMBER,
      identifierUri: { scheme: { value: 'urn:bdi:legal-id:vat' }, value: NEW_VAT_NUMBER },
      validationStatus: 'Verified',
      primary: false,
      evidences: [],
    }]
    changes = [
      { checkId: 'identifier.vat-valid', added: true, source: 'VIES', fetchedAt: startedAt },
      { checkId: 'identifier.lei.verified', beforeOutcome: 'FAILED', source: 'GLEIF', fetchedAt: SEPTEMBER_REASSESSMENT.startedAt },
    ]
  }
  if (evidenceState) {
    if (extract && evidenceState === 'Expired') extract.validationStatus = 'Expired'
    if (evidenceState === 'Missing') {
      for (const identifier of row.identifiers ?? []) identifier.evidences = (identifier.evidences ?? []).filter((evidence) => evidence !== extract)
    }
    changes = [{ checkId: 'identifier.euid.verified', evidence: { type: 'RegisterExtract', state: evidenceState }, source: '', fetchedAt: startedAt }]
  }
  const activity = [assessmentEvent('reassessment-started', startedAt)]
  let run: EnrichmentRun | undefined
  if (incomplete) {
    outcomes['identifier.lei.verified'] = 'MISSING'
    changes = changes.filter((change) => change.field !== 'lei')
    run = {
      id: mintEnrichmentRunId(),
      trigger: 'MANUAL',
      status: 'FAILED',
      failureReason: 'GleifEnricher: GLEIF did not answer',
      blockedWrites: [],
      enricherOutcomes: [
        { enricher: 'CtnNlReviewEnricher', outcome: 'FAILED', failureReason: 'gleif-timeout', failedStep: 'GleifEnricher' },
      ],
      ranAt: minutesAfter(startedAt, 2),
    }
    activity.unshift(assessmentEvent('source-unreachable', minutesAfter(startedAt, 2), 'GLEIF', null))
  }
  const sentAt = new Date(Date.now() - 2 * 86_400_000).toISOString()
  const answeredAt = new Date(Date.now() - 3 * 3_600_000).toISOString()
  if (infoRequested) {
    activity.unshift(assessmentEvent('information-requested', sentAt, story.question))
    if (answered) activity.unshift(assessmentEvent('information-received', answeredAt, story.answer.text, story.answer.by))
  }
  const running = scenario === 'running'
  if (running) activity.unshift(assessmentEvent('reassessment-interrupted', minutesAfter(startedAt, 3), undefined, null))
  const baseline = lastDecided(story.participantId)
  storeReassessment(
    {
      id: story.assessmentId,
      participantId: story.participantId,
      kind: 'Reassessment',
      state: running ? 'Interrupted' : infoRequested ? 'InfoRequested' : 'Open',
      startedAt,
      startedBy: MOCK_ADMIN_NAME,
      reviewId: row.id!,
      baseline: baseline ? { kind: baseline.kind, decidedAt: baseline.decidedAt ?? baseline.startedAt } : null,
      changes,
      overrides: overridesOf(story.participantId),
      progress: { done: running ? 5 : 0, total: 0 },
      infoRequest: infoRequested
        ? {
            message: story.question,
            sentAt,
            sentBy: MOCK_ADMIN_NAME,
            needsDocument: true,
            answer: answered
              ? { text: story.answer.text, at: answeredAt, by: story.answer.by, evidenceId: addAnswerDocument(row, storyDocument(story), story.answer.by, answeredAt) }
              : null,
          }
        : null,
    },
    row,
    outcomes,
    activity,
    run,
  )
  const stored = requireAssessment(story.assessmentId)
  if (finished) finishReassessment(stored, 'NoAction', incomplete ? 'Verhuizing telefonisch bevestigd.' : story.outcomeReason, new Date(Date.now() - 2 * 3_600_000).toISOString())
  return assessmentPath(stored)
}

/**
 * Three reassessments not decided yet, one per country and each at another point, for the lists that show which
 * participants wait: the participants list and the dashboard. Until the next {@link resetMockOnboardingData}.
 */
export function seedMockOpenReassessments(): void {
  seedDesignAssessments(false)
  const open = [
    { country: 'NL', state: 'Open', daysAgo: 4 },
    { country: 'BE', state: 'InfoRequested', daysAgo: 2 },
    { country: 'DE', state: 'Interrupted', daysAgo: 1 },
  ] as const
  for (const { country, state, daysAgo } of open) {
    const story = ASSESSMENT_STORY[country]
    const startedAt = new Date(Date.now() - daysAgo * 86_400_000).toISOString()
    const row = storyReview(story, story.reviewId, startedAt, true)
    const baseline = lastDecided(story.participantId)
    storeReassessment(
      {
        id: story.assessmentId,
        participantId: story.participantId,
        kind: 'Reassessment',
        state,
        startedAt,
        startedBy: MOCK_ADMIN_NAME,
        reviewId: row.id!,
        baseline: baseline ? { kind: baseline.kind, decidedAt: baseline.decidedAt ?? baseline.startedAt } : null,
        changes: storyChanges(story),
        overrides: overridesOf(story.participantId),
        progress: { done: state === 'Interrupted' ? 2 : 0, total: 0 },
        infoRequest: state === 'InfoRequested'
          ? { message: story.question, sentAt: startedAt, sentBy: MOCK_ADMIN_NAME, needsDocument: true, answer: null }
          : null,
      },
      row,
      {},
      [assessmentEvent('reassessment-started', startedAt)],
    )
  }
}

/** A story's document as the file the participant uploads, with a page to read. */
function storyDocument(story: AssessmentStory): { file: File; kind: string } {
  const { name, kind, title, lines } = story.answer.document
  return { file: new File([mockPdf(title, lines)], name, { type: 'application/pdf' }), kind }
}

/** The identifiers a run checks, each with the source that answers for it. */
const IDENTIFIER_SOURCES = [
  { checkId: 'identifier.euid.verified', scheme: 'urn:bdi:legal-id:euid', name: 'EUID' },
  { checkId: 'identifier.lei.verified', scheme: 'urn:iso6523:0199', name: 'GLEIF' },
  { checkId: 'identifier.vat-valid', scheme: 'urn:bdi:legal-id:vat', name: 'VIES' },
] as const

/** The sources a run still waits for, by name. */
function unansweredSources(assessment: ParticipantAssessment): string[] {
  const outcomes = assessmentOutcomes.get(assessment.reviewId) ?? {}
  const register = storyOf(assessment.participantId)?.register ?? 'KvK'
  return [
    ...(outcomes['register.active'] === 'MISSING' ? [register] : []),
    ...IDENTIFIER_SOURCES.filter(({ checkId }) => outcomes[checkId] === 'MISSING').map(({ name }) => name),
  ]
}

/**
 * Closes a reassessment, and puts what it brought on the participant: the registers' fresh data, and the document
 * the participant sent, which its own page then lists with the others.
 */
function finishReassessment(assessment: ParticipantAssessment, outcome: AssessmentOutcome, reason: string, at: string): void {
  const incompleteSources = unansweredSources(assessment)
  Object.assign(assessment, { state: 'Finished', outcome, outcomeReason: reason, decidedAt: at, decidedBy: MOCK_ADMIN_NAME, incompleteSources })
  activityLog.get(assessment.reviewId)?.unshift(assessmentEvent(CLOSED_EVENT[outcome === 'Admitted' ? 'NoAction' : outcome], at, reason))
  const summary = allParticipantSummaries.find((candidate) => candidate.participantId === assessment.participantId)
  if (summary) summary.lastAssessedAt = at
  const row = findRow(assessment.reviewId)
  const profile = participantProfiles[assessment.participantId]
  if (!row || !profile) return
  const fresh = extractOf(row)
  const kept = profileExtract(profile)
  const asks = participantDetailAsks[assessment.participantId]
  if (fresh?.source === 'Automatic' && kept) {
    Object.assign(kept, { details: clone(fresh.details), createdAt: assessment.startedAt, updatedAt: at })
    if (asks) asks.registerExtractRetrievedAt = assessment.startedAt
  }
  // Each identifier takes what its source answered; one whose source did not answer keeps what it had.
  const answers = new Map((withAssessmentRun(row, evaluationFor(row)).checks ?? []).map((check) => [check.checkId, check.outcome]))
  for (const identifier of profile.identifiers ?? []) {
    const source = IDENTIFIER_SOURCES.find(({ scheme }) => identifier.identifierUri?.startsWith(`${scheme}:`))
    const answer = source && answers.get(source.checkId)
    if (answer === 'SATISFIED') identifier.validationStatus = 'Verified'
    if (answer === 'FAILED') identifier.validationStatus = 'Rejected'
  }
  const evidenceId = assessment.infoRequest?.answer?.evidenceId
  const sent = (row.identifiers ?? []).flatMap((identifier) => identifier.evidences ?? []).find((evidence) => evidence.id === evidenceId)
  const identifier = profile.identifiers?.[0]
  if (evidenceId && sent && identifier) {
    sent.validationStatus = 'Approved'
    identifier.evidence = [...(identifier.evidence ?? []), clone(sent)]
  }
}

/** A termination ends the participant's open reassessment too, with its own reason; nothing it found is kept. */
function closeForTermination({ participantId, reason, decidedBy }: ParticipantTermination): void {
  const open = assessments.find((assessment) => assessment.participantId === participantId && assessment.state !== 'Finished')
  if (!open) return
  const at = new Date().toISOString()
  Object.assign(open, { state: 'Finished', outcome: 'Terminated', outcomeReason: reason, decidedAt: at, decidedBy })
  activityLog.get(open.reviewId)?.unshift(assessmentEvent(CLOSED_EVENT.Terminated, at, reason))
}

/** Files the document the participant sent with its answer on the review record, and returns its evidence id. */
function addAnswerDocument(row: MockQueueRow, { file, kind }: { file: File; kind: string }, by: string, at: string): string {
  const documentId = crypto.randomUUID()
  uploadedDocumentBytes.set(documentId, file)
  const evidence = evidenceRow({
    id: mintEvidenceId(),
    type: 'Document',
    validationStatus: 'Pending',
    source: 'ByParticipant',
    details: { documentId, fileName: file.name, documentKind: kind },
    createdAt: at,
    createdBy: { id: MOCK_ADMIN_USER_ID, name: by, resolution: 'Known' },
  })
  const identifier = row.identifiers?.[0]
  if (identifier) identifier.evidences = [...(identifier.evidences ?? []), evidence]
  row.updatedAt = at
  return evidence.id!
}

/** The participant's own side of it: the admin asked for information, and nobody answered yet. */
export function seedMockInformationRequest(country: AssessmentCountry = 'NL'): void {
  const story = ASSESSMENT_STORY[country]
  if (country !== 'NL') {
    installCountryParticipant(country)
    setMockParticipantSummaries([countryParticipantSummary(country)])
  }
  const startedAt = new Date(Date.now() - 2 * 86_400_000).toISOString()
  const row = storyReview(story, story.reviewId, startedAt, true)
  storeReassessment(
    {
      id: story.assessmentId,
      participantId: story.participantId,
      kind: 'Reassessment',
      state: 'InfoRequested',
      startedAt,
      startedBy: MOCK_ADMIN_NAME,
      reviewId: row.id!,
      baseline: null,
      changes: [],
      progress: { done: 0, total: 0 },
      infoRequest: { message: story.question, sentAt: startedAt, sentBy: MOCK_ADMIN_NAME, needsDocument: true, answer: null },
    },
    row,
    {},
    [],
  )
}

/** The participant's reassessment that waits for its answer. */
const awaitingAnswer = (participantId: string) =>
  assessments.find((assessment) => assessment.participantId === participantId && assessment.state === 'InfoRequested' && !assessment.infoRequest?.answer)

/** "5 apr. 2011" as the register's Dutch line writes it. */
function formatDutchDate(day: string): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' })
}

/** Which reassessment moment the toolbar seeded; undefined when none. */
export function mockAssessmentScenario(): AssessmentScenario | undefined {
  return assessmentScenario
}

/** The admission, read from the participant: when it was admitted and the request it came through. */
function admissionOf(participantId: string): ParticipantAssessment | undefined {
  const profile = participantProfiles[participantId]
  const admittedAt = profile?.admittedAt ?? profile?.createdAt
  if (!profile || !admittedAt) return undefined
  return {
    id: participantId === DESIGN_PARTICIPANT_ID ? DESIGN_ASSESSMENT.admission : `admission-${participantId}`,
    participantId,
    kind: 'Admission',
    state: 'Finished',
    startedAt: admittedAt,
    startedBy: ASSESSOR_NAME,
    decidedAt: admittedAt,
    decidedBy: participantId === DESIGN_PARTICIPANT_ID ? ASSESSOR_NAME : null,
    outcome: 'Admitted',
    reviewId: participantDetailAsks[participantId]?.onboardingRequestId ?? '',
    baseline: null,
    changes: [],
    progress: { done: 0, total: 0 },
  }
}

/** The last decided assessment of a participant: what a new reassessment compares with. */
function lastDecided(participantId: string): ParticipantAssessment | undefined {
  const decided = assessments
    .filter((assessment) => assessment.participantId === participantId && assessment.state === 'Finished')
    .sort((a, b) => (b.decidedAt ?? '').localeCompare(a.decidedAt ?? ''))[0]
  return decided ?? admissionOf(participantId)
}

/** A reassessment's changes, each with what its check says now. */
function changesWithOutcome(assessment: ParticipantAssessment): AssessmentChange[] {
  const row = findRow(assessment.reviewId)
  if (!row) return assessment.changes
  const outcomes = new Map((withAssessmentRun(row, evaluationFor(row)).checks ?? []).map((check) => [check.checkId, check.outcome]))
  return assessment.changes.map((change) => ({ ...change, afterOutcome: outcomes.get(change.checkId) ?? null }))
}

/** What the last decided reassessment left failing, without an override: the next one finds the same. */
function stillFailing(participantId: string) {
  const last = lastDecided(participantId)
  const outcomes = (last && assessmentOutcomes.get(last.reviewId)) ?? {}
  const overridden = new Set(overridesOf(participantId).map((override) => override.checkId))
  if (!Object.entries(outcomes).some(([checkId, outcome]) => outcome === 'FAILED' && !overridden.has(checkId))) return undefined
  const row = last && findRow(last.reviewId)
  return { outcomes: { ...outcomes }, extract: (row && extractOf(row)?.details) ?? {} }
}

/** Moves a running reassessment on by one check, as the service's run would between two reads. */
function advanceRun(assessment: ParticipantAssessment): void {
  if (assessment.state !== 'Running' || import.meta.env.MODE === 'test') return
  assessment.progress.done = Math.min(assessment.progress.total, assessment.progress.done + 1)
  const row = findRow(assessment.reviewId)
  if (row) row.updatedAt = new Date().toISOString()
  if (assessment.progress.done >= assessment.progress.total) assessment.state = 'Open'
}

function requireAssessment(assessmentId: string): ParticipantAssessment {
  const found = assessments.find((assessment) => assessment.id === assessmentId)
  if (!found) throw new Error(`No assessment ${assessmentId}`)
  return found
}

const OPEN_ASSESSMENT_STATES: readonly ParticipantAssessment['state'][] = ['Running', 'Interrupted', 'Open', 'InfoRequested']


export const mockRequestQueue = {
  /** The stored request, live: a change to it is what the next read returns. Throws for an unknown id. */
  require(requestId: string): MockQueueRow {
    return requireRequest(requestId)
  },
  /** Stores a new request under a freshly minted id; resolves to the applicant's copy of it. */
  add(request: Omit<Parameters<typeof adminOnboardingRequest>[0], 'id'>): OnboardingRequest {
    const created: MockQueueRow = adminOnboardingRequest({ ...request, id: mintRequestId() })
    queue.push(created)
    return toApplicantView(clone(created))
  },
}


export const mockOnboardingDataSource: OnboardingDataSource = {
  listOnboardingRequests(): Promise<AdminOnboardingRequest[]> {
    return Promise.resolve(queue.map(toAdminListView))
  },

  // The byId read is the one enriched with each evidence's `details` — the admin
  // request-details screen reads evidence documents from here, never from the list.
  getOnboardingRequest(requestId: string): Promise<AdminOnboardingRequest | undefined> {
    const match = findRow(requestId)
    return Promise.resolve(match ? { ...withDerivedRollup(toAdminView(match)), judgements: judgementRows(requestId) } : undefined)
  },

  // The mock has no logged-in identity, so owner-scope is a no-op: the seeded
  // queue stands in for "the caller's own requests". The real owner-scoping is
  // enforced server-side and proven by the browser e2e, not the mock.
  //
  // The read promotes Created to InProgress in place, mirroring the service's
  // activation seam (COMP-410) so a mock-backed portal reaches the same states.
  listMyOnboardingRequests(): Promise<OnboardingRequest[]> {
    queue.forEach((request) => {
      if (request.status === 'Created' && !request.awaitingHolderConfirmation) {
        request.status = 'InProgress'
      }
    })
    return Promise.resolve(queue.map((request) => toApplicantView(clone(request))))
  },

  getMyOnboardingRequest(requestId: string): Promise<OnboardingRequest | undefined> {
    const match = queue.find((request) => request.id === requestId)
    return Promise.resolve(match ? toApplicantView(clone(match)) : undefined)
  },

  // The provider descriptor endpoints are country-static in the mock: every
  // registrable country maps to the SPA's own routes, exactly as the three association
  // providers declare them server-side. The real per-country dispatch is proven
  // by OnboardingUrlResourceTest against asr-service, not the mock.
  lookupIntakeEntry(country: IntakeCountry): Promise<string> {
    return Promise.resolve(`/register/${country.toLowerCase()}`)
  },

  lookupIntakeDescriptor(country: IntakeCountry): Promise<IntakeDescriptor> {
    const fieldOptions: Readonly<Record<string, readonly FieldOption[]>> =
      country === 'DE' ? { registerCourt: MOCK_REGISTER_COURTS } : {}
    return Promise.resolve({
      entryUrl: `/register/${country.toLowerCase()}`,
      fieldOptions,
    })
  },

  lookupEditRoute(): Promise<string> {
    return Promise.resolve('/my-requests/apply')
  },

  submitMyOnboardingRequest(requestId: string): Promise<void> {
    return unlessSubmitsFail(() => {
      // The contract allows submit from Created or InProgress (the admin's
      // former startReview claim step is folded into this act), stamping
      // submittedAt as the request leaves the applicant's hands and lands
      // directly in NeedsReview — no separate admin claim step.
      const request = requireRequest(requestId)
      if (request.status !== 'Created' && request.status !== 'InProgress') {
        return Promise.reject(
          new Error(`Illegal transition: ${request.status} → NeedsReview (requires Created or InProgress)`),
        )
      }
      request.status = 'NeedsReview'
      request.submittedAt = new Date().toISOString()
      request.updatedAt = request.submittedAt
      return Promise.resolve()
    })
  },

  resubmitMyOnboardingRequest(requestId: string): Promise<void> {
    return unlessSubmitsFail(() => transition(requestId, ['SentBack'], 'NeedsReview'))
  },

  cancelMyOnboardingRequest(requestId: string): Promise<void> {
    return transition(
      requestId,
      ['Created', 'InProgress', 'SentBack', 'NeedsReview'],
      'Cancelled',
    )
  },

  confirmHolderOnboardingRequest(requestId: string): Promise<void> {
    return answerAwaitingHolder(requestId, 'InProgress')
  },

  declineHolderOnboardingRequest(requestId: string): Promise<void> {
    return answerAwaitingHolder(requestId, 'Cancelled')
  },

  uploadEvidenceDocument(
    requestId: string,
    identifierId: string,
    file: File,
    kind?: EvidenceUploadKind,
  ): Promise<Evidence> {
    const request = requireRequest(requestId)
    // Mirror the contract's editable-state guard: a document may be added only
    // while the request is still the owner's to change — Created/InProgress
    // included, since the wizard's own upload step runs pre-submission
    // (COMP-329, COMP-410).
    if (
      request.status !== 'Created' &&
      request.status !== 'InProgress' &&
      request.status !== 'SentBack'
    ) {
      return Promise.reject(
        new Error(`Illegal upload: a request in status ${request.status} can no longer be changed`),
      )
    }
    const identifier = (request.identifiers ?? []).find((candidate) => candidate.id === identifierId)
    if (!identifier) {
      return Promise.reject(new Error(`No identifier ${identifierId} on request ${requestId}`))
    }
    // Mirror the contract's catalogue check: only a BE request's KBO number
    // admits a register extract; anywhere else the backend answers 400.
    const registerExtract = kind === 'register-extract'
    if (registerExtract && registerExtractIdentifierId(request) !== identifierId) {
      return Promise.reject(
        new ValidationError('A register extract is not admitted on this identifier'),
      )
    }
    const uploadedDocumentId = crypto.randomUUID()
    uploadedDocumentBytes.set(uploadedDocumentId, file)
    const evidence: Evidence = evidenceRow({
      id: mintEvidenceId(),
      // Typed exactly as the backend records an upload: a mandate unless the
      // kind names a register extract. The automatic register/check evidences on
      // the same identifier are neither (COMP-329).
      type: registerExtract ? REGISTER_EXTRACT_DOCUMENT : MANDATE_EVIDENCE_TYPE,
      validationStatus: 'Pending',
      source: 'ByParticipant',
      // Keep the file for inline previews during this mock session.
      details: { documentId: uploadedDocumentId, fileName: file.name },
      reason: file.name,
      createdAt: new Date().toISOString(),
      // The backend names the uploader from their sub; the mock's uploader is the applicant.
      createdBy: { id: request.applicantUserId ?? crypto.randomUUID(), name: request.applicantName, resolution: 'Known' },
    })
    // Mirror the backend's Replace behaviour: an upload supersedes the newest
    // Rejected or Expired evidence of its own type on the identifier, never one
    // of another type, so an upload cannot erase an automatic register fact.
    const predecessor = (identifier.evidences ?? [])
      .filter(
        (candidate) =>
          candidate.type === evidence.type &&
          (candidate.validationStatus === 'Rejected' || candidate.validationStatus === 'Expired') &&
          !candidate.supersededAt,
      )
      .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))[0]
    if (predecessor) {
      predecessor.supersededAt = evidence.createdAt
      predecessor.supersededByEvidenceId = evidence.id
    }
    identifier.evidences = [...(identifier.evidences ?? []), evidence]
    request.updatedAt = new Date().toISOString()
    return Promise.resolve(clone(evidence))
  },

  getEvaluation(requestId: string): Promise<Evaluation | undefined> {
    const match = findRow(requestId)
    // The `loading` review state: the evaluation never arrives, so the screen stays on its loading placeholder.
    if (reviewScenarios.get(requestId) === 'loading') return new Promise(() => {})
    return Promise.resolve(match ? withAssessmentRun(match, evaluationFor(match)) : undefined)
  },

  getCurrentTerms(locale?: string): Promise<TermsAndConditions> {
    const lang = (locale ?? 'en').split('-')[0]
    const match =
      terms.find((tc) => tc.isCurrent && tc.locale === lang) ??
      terms.find((tc) => tc.isCurrent) ??
      terms[0]
    return Promise.resolve(clone(match))
  },

  getCurrentTermsDocument(locale?: string): Promise<Blob> {
    const lang = (locale ?? 'en').split('-')[0]
    return Promise.resolve(
      new Blob([`mock-terms-and-conditions-${lang}`], { type: 'application/pdf' }),
    )
  },

  downloadDocument(documentId: string): Promise<Blob> {
    const participantDocuments: Record<string, () => Blob> = {
      'eeee3333-0000-4000-8000-00000000000f': () => mockPdf('KBO-uittreksel Harbourside NV', [
        'Kruispuntbank van Ondernemingen', 'Example document for the application preview.', 'Synthetic sample — no personal data.',
      ]),
      '00000000-0000-4000-8000-000000000101': () => mockPdf('Machtiging - voorbeeld', [
        'Synthetisch demonstratiedocument.',
        'Organisatie: North Sea Logistics B.V.',
        'Voorbeeld van een machtiging voor een identificatie.',
      ]),
      '00000000-0000-4000-8000-000000000102': () => mockPdf('Statuten North Sea Logistics B.V.', [
        'Synthetisch demonstratiedocument.',
        'Artikel 1. Naam en zetel: North Sea Logistics B.V., Rotterdam.',
        'Artikel 14. Vertegenwoordiging.',
      ]),
      '66666666-0000-4000-8000-000000000002': () => mockPdf('Toetredingsvoorwaarden - voorbeeld', [
        'Synthetisch demonstratiedocument.',
        'Organisatie: North Sea Logistics B.V.',
        'Voorbeeld van ondertekende toetredingsvoorwaarden.',
      ]),
    }
    return Promise.resolve(uploadedDocumentBytes.get(documentId) ?? reviewDocument(documentId) ?? participantDocuments[documentId]?.() ?? countryParticipantDocument(documentId) ?? new Blob(['mock-document'], { type: 'application/pdf' }))
  },

  listTermsAndConditions(): Promise<TermsAndConditions[]> {
    return Promise.resolve(clone(terms))
  },

  createTermsAndConditions(version: string, locale: string, file: File): Promise<TermsAndConditions> {
    const created: TermsAndConditions = {
      id: crypto.randomUUID(),
      version,
      locale,
      isCurrent: false,
      documentId: crypto.randomUUID(),
      fileName: file.name,
      createdAt: new Date().toISOString(),
    }
    terms.push(created)
    return Promise.resolve(clone(created))
  },

  updateTermsAndConditions(id: string, version: string): Promise<TermsAndConditions> {
    const match = terms.find((t) => t.id === id)
    if (!match) throw new Error(`No T&C ${id}`)
    match.version = version
    return Promise.resolve(clone(match))
  },

  setCurrentTermsAndConditions(id: string): Promise<void> {
    const match = terms.find((t) => t.id === id)
    if (!match) throw new Error(`No T&C ${id}`)
    terms.filter((t) => t.locale === match.locale).forEach((t) => (t.isCurrent = false))
    match.isCurrent = true
    return Promise.resolve()
  },

  importOnboardingRequests(file: File): Promise<ImportAccepted> {
    if (!file.name.toLowerCase().endsWith('.xlsx')) {
      return Promise.reject(new ImportFileError('Not an .xlsx spreadsheet', 'Not an .xlsx spreadsheet'))
    }
    // Mock convention: a filename containing 'invalid' exercises the
    // all-or-nothing row-error path the contract specifies (400, nothing
    // persisted); anything else is accepted as a Background Task that imports
    // three NL rows with one duplicate-open-request warning.
    if (file.name.toLowerCase().includes('invalid')) {
      return Promise.reject(
        new ImportValidationError([
          { row: 4, column: 'KVK', message: 'Missing company identifier (KvK number).', key: 'import.row.noIdentifier' },
          {
            row: 7,
            column: 'Contact e-mail',
            message: 'Contact email address is not valid.',
            key: 'onboarding.validation.applicantEmail.email',
          },
        ]),
      )
    }
    const task: BackgroundTask = {
      id: crypto.randomUUID(),
      kind: 'BULK_IMPORT',
      label: file.name,
      total: MOCK_IMPORT_ROWS.length,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      state: 'RUNNING',
      outcome: null,
    }
    backgroundTasks.unshift({ task, readsWhileRunning: 0 })
    return Promise.resolve({ taskId: task.id, total: task.total })
  },

  listBackgroundTasks(): Promise<BackgroundTask[]> {
    for (const entry of backgroundTasks) {
      if (entry.task.state !== 'RUNNING') continue
      // Running on the first read after the upload, finished on the next: long enough to see the pill run.
      if (entry.readsWhileRunning++ > 0) entry.task = finishMockImport(entry.task)
    }
    return Promise.resolve(clone(backgroundTasks.map((entry) => entry.task)))
  },

  downloadImportTemplate(): Promise<Blob> {
    return Promise.resolve(
      new Blob(['mock-import-template'], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
    )
  },

  async approve(
    requestId: string,
    reason: string,
    overrides: CheckOverride[] = [],
  ): Promise<AdmissionSummary> {
    const request = requireRequest(requestId)
    // The service's approve, step by step (OnboardingTransitionsImpl#approve):
    // an illegal transition is refused before any check speaks.
    if (request.status !== 'NeedsReview') {
      return Promise.reject(new Error(`Illegal transition: ${request.status} → Approved (requires NeedsReview)`))
    }
    const evaluation = evaluationFor(request)
    const checks = evaluation.checks ?? []
    const overridden = new Set(overrides.map((override) => override.checkId))
    // rejectInvalidOverrides: an override must name a check that is not good (400).
    const notGoodIds = new Set(checks.filter(isNotGood).map((check) => check.checkId))
    const invalid = [...overridden].filter((checkId) => !notGoodIds.has(checkId)).sort()
    if (invalid.length > 0) {
      return Promise.reject(
        new ValidationError(
          `Onboarding request ${requestId} cannot be approved: overrides do not name a not-good check: ${invalid.join(', ')}`,
        ),
      )
    }
    // guardApprovable: every standing block above ADVISORY must be cleared by an
    // override, and only an overridable one can be (409). Without this the stub
    // would accept an approve the real service refuses, and tier 2 could not
    // tell the two apart.
    const waivable = new Set(overridableApprovalBlocks(checks).map((check) => check.checkId))
    const standing = approvalBlocks(checks).filter(
      (check) => !(waivable.has(check.checkId) && overridden.has(check.checkId)),
    )
    if (standing.length > 0) {
      return Promise.reject(
        new ConflictError(
          `Approve is blocked by failing onboarding checks that no override clears: ${standing
            .map((check) => `${check.checkId}: ${check.defaultMessage}`)
            .join(', ')}`,
          standing.map((check) => ({
            checkId: check.checkId ?? '',
            messageKey: check.messageKey,
            message: check.defaultMessage ?? '',
          })),
        ),
      )
    }
    // guardPromotable, under CtnPromotionPolicy: every acceptance decision and
    // the primary identifier are promoted, and VERIFY_ON_PROMOTION refuses a
    // Rejected one (409). The service also promotes identifiers attested
    // DERIVED; the mock records no such attestation, so it promotes none.
    const requirements = evaluation.attributeRequirements ?? []
    const primaryScheme = PRIMARY_SCHEME_BY_COUNTRY[request.intakeCountry ?? 'NL']
    const refused = [
      ...(request.identifiers ?? [])
        .filter((identifier) => identifier.identifierUri?.scheme?.value === primaryScheme)
        .filter((identifier) => identifier.validationStatus === 'Rejected')
        .map((identifier) => `Legal entity identifier ${identifier.label ?? identifier.id}`),
      ...requirements
        .filter((requirement) => requirement.validationStatus === 'Rejected')
        .map((requirement) => `Acceptance decision ${requirement.id}`),
    ]
    if (refused.length > 0) {
      return Promise.reject(
        new ConflictError(`Approve is blocked by attributes it would promote: ${refused.join(', ')} is Rejected`),
      )
    }
    // DecisionAdvice#requireApproveReasonFor: the reason is optional, unless
    // approving answers an unanswered decision Yes against a non-GREEN advice (400).
    const againstAdvice = requirements
      .filter((requirement) => requirement.validationStatus === 'Pending')
      .filter((requirement) => requirement.suggestedRollup !== undefined && requirement.suggestedRollup !== 'GREEN')
      .map((requirement) => requirement.id)
    if (!reason?.trim() && againstAdvice.length > 0) {
      return Promise.reject(
        new ValidationError(
          `Approving answers acceptance decisions ${againstAdvice.join(', ')} with Yes against their advice and needs a reason`,
        ),
      )
    }
    const identifiers = (request.identifiers ?? []).map((i) => i.label ?? '')
    // A rival is any other open request naming one of the same identifiers —
    // the rule asr-service sweeps by.
    const rivals = queue
      .filter((other) => other.id !== requestId)
      .filter((other) => isPendingDecision(other))
      .filter((other) => (other.identifiers ?? []).some((i) => identifiers.includes(i.label ?? '')))
    await transition(requestId, ['NeedsReview'], 'Approved', reason?.trim() || undefined)
    for (const rival of rivals) {
      rival.status = 'Declined'
      rival.lastDecisionNote = `Business register identifier ${identifiers[0]} was admitted to another participant`
    }
    return {
      participantId: MOCK_PARTICIPANT_ID,
      identifiers,
      superseded: rivals.map((rival) => ({
        requestId: rival.id ?? '',
        legalName: rival.legalName ?? '',
        identifiers: (rival.identifiers ?? []).map((i) => i.label ?? ''),
      })),
    }
  },

  reject(requestId: string, note: string): Promise<void> {
    return transition(requestId, ['NeedsReview'], 'Declined', note)
  },

  // Like the service, a send back without a note clears the previous round's ask.
  sendBack(requestId: string, note?: string): Promise<void> {
    const trimmed = note?.trim() || undefined
    return transition(requestId, ['NeedsReview'], 'SentBack', trimmed).then(() => {
      requireRequest(requestId).lastDecisionNote = trimmed ?? null
    })
  },

  // COMP-572: the admin's soft reject is a real transition now, so it runs the
  // same `transition` spine as reject/sendBack beside it — which is also what
  // makes a second archive refuse, there being no edge out of Archived.
  // COMP-775: the legal from-states come from the same backend-derived edge
  // table `lib/onboardingLifecycle.ts` exposes to the views, so this guard
  // can no longer ratify a rule the real backend has moved past.
  archive(requestId: string): Promise<void> {
    return transition(requestId, [...statesAllowing('archive')], 'Archived')
  },

  flag(requestId: string, reason: string): Promise<void> {
    const request = requireRequest(requestId)
    if (!reason || !reason.trim()) {
      return Promise.reject(new Error('reason must not be blank'))
    }
    if (request.flaggedAt) {
      return Promise.reject(
        new ConflictError('This request is already flagged.', [], 'marker-already-applied'),
      )
    }
    request.flaggedAt = new Date().toISOString()
    request.flaggedBy = MOCK_ADMIN_USER_ID
    request.flaggedReason = reason
    recordActivity(requestId, 'flagged', reason)
    return Promise.resolve()
  },

  unflag(requestId: string): Promise<void> {
    const request = requireRequest(requestId)
    if (!request.flaggedAt) {
      return Promise.reject(
        new ConflictError('This request is already unflagged.', [], 'marker-already-applied'),
      )
    }
    const reason = request.flaggedReason
    request.flaggedAt = null
    request.flaggedBy = null
    request.flaggedReason = null
    recordActivity(requestId, 'unflagged', reason ?? undefined)
    return Promise.resolve()
  },

  verifyIdentifier(requestId: string, identifierId: string, reason: string): Promise<void> {
    const request = requireRequest(requestId)
    if (!reason.trim()) return Promise.reject(reasonRequired())
    const identifier = (request.identifiers ?? []).find((candidate) => candidate.id === identifierId)
    if (!identifier) {
      return Promise.reject(new Error(`No identifier ${identifierId} on request ${requestId}`))
    }
    // AttributeLifecycle's legal manual edges move only Pending -> Verified/Rejected
    // (asr-service/.../attribute/AttributeLifecycle.java) — mirrored here so the
    // mock refuses exactly like the real 409 instead of silently overwriting
    // an already-decided identifier.
    if (identifier.validationStatus !== 'Pending') {
      return Promise.reject(
        new ConflictError(
          `Identifier ${identifierId} is ${identifier.validationStatus}, not Pending; verify only moves a Pending identifier.`,
        ),
      )
    }
    identifier.validationStatus = 'Verified'
    recordActivity(requestId, 'identifier-verified', identifier.label, { verdictReason: reason.trim() })
    return Promise.resolve()
  },

  rejectIdentifier(requestId: string, identifierId: string, reason: string): Promise<void> {
    const request = requireRequest(requestId)
    if (!reason.trim()) return Promise.reject(reasonRequired())
    const identifier = (request.identifiers ?? []).find((candidate) => candidate.id === identifierId)
    if (!identifier) {
      return Promise.reject(new Error(`No identifier ${identifierId} on request ${requestId}`))
    }
    if (identifier.validationStatus !== 'Pending') {
      return Promise.reject(
        new ConflictError(
          `Identifier ${identifierId} is ${identifier.validationStatus}, not Pending; reject only moves a Pending identifier.`,
        ),
      )
    }
    identifier.validationStatus = 'Rejected'
    recordActivity(requestId, 'identifier-rejected', identifier.label, { verdictReason: reason.trim() })
    return Promise.resolve()
  },

  verifyDecision(requestId: string, decisionId: string, reason: string): Promise<void> {
    return answerDecision(requestId, decisionId, 'Verified', reason)
  },

  rejectDecision(requestId: string, decisionId: string, reason: string): Promise<void> {
    return answerDecision(requestId, decisionId, 'Rejected', reason)
  },

  reopenDecision(requestId: string, decisionId: string): Promise<void> {
    const request = requireRequest(requestId)
    const decision = evaluationFor(request).attributeRequirements?.find((candidate) => candidate.id === decisionId)
    if (!decision) {
      return Promise.reject(new Error(`Request ${requestId} declares no acceptance decision ${decisionId}`))
    }
    if (TERMINAL_STATUSES.includes(request.status!)) {
      return Promise.reject(
        new ConflictError(`Request ${requestId} is ${request.status} and no longer open for review.`),
      )
    }
    decisionAnswers.get(requestId)?.delete(decisionId)
    const judgements = judgementsByRequest.get(requestId)
    for (const check of decision.checks ?? []) judgements?.delete(check.checkId ?? '')
    recordActivity(requestId, 'decision-reopened', decisionId)
    return Promise.resolve()
  },

  approveEvidence(requestId: string, evidenceId: string, reason: string): Promise<void> {
    const request = requireRequest(requestId)
    if (!reason.trim()) return Promise.reject(reasonRequired())
    const evidence = findEvidence(request, evidenceId)
    if (!evidence) {
      return Promise.reject(new Error(`No evidence ${evidenceId} on request ${requestId}`))
    }
    if (evidence.validationStatus !== 'Pending') {
      return Promise.reject(
        new ConflictError(
          `Evidence ${evidenceId} is ${evidence.validationStatus}, not Pending; approve only moves a Pending evidence.`,
        ),
      )
    }
    evidence.validationStatus = 'Approved'
    syncControlEvidenceSummary(request, evidence)
    recordActivity(requestId, 'evidence-approved', undefined, { verdictReason: reason.trim() })
    return Promise.resolve()
  },

  rejectEvidence(requestId: string, evidenceId: string, reason: string): Promise<void> {
    const request = requireRequest(requestId)
    if (!reason.trim()) return Promise.reject(reasonRequired())
    const evidence = findEvidence(request, evidenceId)
    if (!evidence) {
      return Promise.reject(new Error(`No evidence ${evidenceId} on request ${requestId}`))
    }
    if (evidence.validationStatus !== 'Pending') {
      return Promise.reject(
        new ConflictError(
          `Evidence ${evidenceId} is ${evidence.validationStatus}, not Pending; reject only moves a Pending evidence.`,
        ),
      )
    }
    evidence.validationStatus = 'Rejected'
    syncControlEvidenceSummary(request, evidence)
    recordActivity(requestId, 'evidence-rejected', undefined, { verdictReason: reason.trim() })
    return Promise.resolve()
  },

  expireEvidence(requestId: string, evidenceId: string, reason: string): Promise<void> {
    const request = requireRequest(requestId)
    if (!reason.trim()) return Promise.reject(reasonRequired())
    const evidence = findEvidence(request, evidenceId)
    if (!evidence) {
      return Promise.reject(new Error(`No evidence ${evidenceId} on request ${requestId}`))
    }
    if (evidence.validationStatus !== 'Approved') {
      return Promise.reject(
        new ConflictError(
          `Evidence ${evidenceId} is ${evidence.validationStatus}, not Approved; expire only moves an Approved evidence.`,
        ),
      )
    }
    evidence.validationStatus = 'Expired'
    syncControlEvidenceSummary(request, evidence)
    recordActivity(requestId, 'evidence-expired', undefined, { verdictReason: reason.trim() })
    return Promise.resolve()
  },

  recordJudgement(
    requestId: string,
    checkId: string,
    verdict: JudgementVerdict,
    rationale: string,
    examinedEvidenceId?: string,
  ): Promise<Judgement> {
    requireRequest(requestId)
    if (!rationale.trim()) {
      return Promise.reject(new ValidationError('A judgement requires a rationale.'))
    }
    const forRequest = judgementsByRequest.get(requestId) ?? new Map<string, Judgement>()
    if (forRequest.has(checkId)) {
      return Promise.reject(
        new ConflictError(`A live judgement already stands for check ${checkId} on request ${requestId}.`),
      )
    }
    const judgement: Judgement = {
      checkId,
      evidenceId: crypto.randomUUID(),
      verdict,
      rationale,
      examinedEvidenceId: examinedEvidenceId ?? null,
      judgedBy: MOCK_JUDGE.id,
      judgedAt: new Date().toISOString(),
    }
    forRequest.set(checkId, judgement)
    judgementsByRequest.set(requestId, forRequest)
    recordActivity(requestId, 'judgement-recorded', `${checkId}: ${verdict}`)
    return Promise.resolve(judgement)
  },

  uploadAdminDocument(requestId: string, file: File): Promise<Evidence> {
    const request = requireRequest(requestId)
    const identifier = request.identifiers?.[0]
    if (!identifier) return Promise.reject(new Error(`Request ${requestId} has no identifier to file a document on`))
    // Keep the file, so its page (a PDF, or a screenshot of a call) shows in the Documents column this session.
    const documentId = crypto.randomUUID()
    uploadedDocumentBytes.set(documentId, file)
    const evidence = evidenceRow({
      id: mintEvidenceId(),
      type: 'Document',
      validationStatus: 'Pending',
      source: 'ByAdmin',
      details: { documentId, fileName: file.name },
      createdAt: new Date().toISOString(),
      createdBy: MOCK_JUDGE,
    })
    identifier.evidences = [...(identifier.evidences ?? []), evidence]
    request.updatedAt = evidence.createdAt
    recordActivity(requestId, 'evidence-uploaded', file.name)
    return Promise.resolve(clone(evidence))
  },

  listReviewDocumentLinks(requestId: string): Promise<Record<string, string[]>> {
    requireRequest(requestId)
    return Promise.resolve(Object.fromEntries(clone([...(reviewDocumentLinks.get(requestId) ?? new Map()).entries()])))
  },

  linkReviewDocuments(requestId: string, subject: string, evidenceIds: readonly string[]): Promise<void> {
    requireRequest(requestId)
    const forRequest = reviewDocumentLinks.get(requestId) ?? new Map<string, string[]>()
    forRequest.set(subject, [...evidenceIds])
    reviewDocumentLinks.set(requestId, forRequest)
    return Promise.resolve()
  },

  expireJudgement(requestId: string, checkId: string, reason: string): Promise<void> {
    requireRequest(requestId)
    if (!reason.trim()) return Promise.reject(reasonRequired())
    const forRequest = judgementsByRequest.get(requestId)
    if (!forRequest?.has(checkId)) {
      return Promise.reject(new Error(`No live judgement for check ${checkId} on request ${requestId}`))
    }
    forRequest.delete(checkId)
    recordActivity(requestId, 'evidence-expired', undefined, { verdictReason: reason.trim() })
    return Promise.resolve()
  },

  async enrichNow(requestId: string): Promise<void> {
    // An unknown request throws at once, as before; the run itself may take a moment (see enrichRun).
    requireRequest(requestId)
    // A reassessment fetches its sources again: they answer now, so what was missing comes in.
    const reassessed = assessmentOutcomes.get(requestId)
    if (reassessed) {
      if (import.meta.env.MODE !== 'test') await new Promise((resolve) => setTimeout(resolve, 1200))
      const answered = Object.keys(reassessed).filter((checkId) => reassessed[checkId] === 'MISSING')
      for (const checkId of answered) delete reassessed[checkId]
      // What a source says now is compared with the baseline too.
      const assessment = assessments.find((candidate) => candidate.reviewId === requestId)
      const story = assessment && storyOf(assessment.participantId)
      if (assessment && story) {
        assessment.changes.push(...storyChanges(story).filter(
          (change) => answered.includes(change.checkId) && !assessment.changes.some(({ field }) => field === change.field),
        ))
      }
      recordActivity(requestId, 'reassessment-refetched')
      enrichmentRuns.set(requestId, {
        id: mintEnrichmentRunId(),
        trigger: 'MANUAL',
        status: 'SUCCEEDED',
        failureReason: null,
        blockedWrites: [],
        enricherOutcomes: [],
        ranAt: new Date().toISOString(),
      })
      const row = findRow(requestId)
      if (row) row.updatedAt = new Date().toISOString()
      return
    }
    if (reviewEverywhere || reviewScenarios.has(requestId) || reviewOutcomes.has(requestId)) return enrichRun(requestId)
    // The stuck request has no register lookup configured, so a run settles nothing there.
    if (requestId !== STUCK_ENRICHMENT_REQUEST_ID) {
      lookupExtracts.set(requestId, evidenceRow({
        id: mintEvidenceId(),
        type: 'RegisterExtract',
        validationStatus: 'Approved',
        source: 'Automatic',
        createdAt: new Date().toISOString(),
      }))
    }
    if (requestId === FAILED_ENRICHMENT_REQUEST_ID) {
      enrichmentRuns.set(requestId, failedEnrichmentRunFixture())
      return Promise.resolve()
    }
    enrichmentRuns.set(requestId, {
      id: mintEnrichmentRunId(),
      trigger: 'MANUAL',
      status: 'SUCCEEDED',
      failureReason: null,
      blockedWrites: [],
      enricherOutcomes: [],
      ranAt: new Date().toISOString(),
    })
    return Promise.resolve()
  },

  getLatestEnrichmentRun(requestId: string): Promise<EnrichmentRun | undefined> {
    return Promise.resolve(clone(enrichmentRuns.get(requestId)))
  },

  listNotes(requestId: string): Promise<OnboardingNote[]> {
    requireRequest(requestId)
    return Promise.resolve(clone(notesByRequestId.get(requestId) ?? []))
  },

  addNote(requestId: string, text: string): Promise<OnboardingNote> {
    requireRequest(requestId)
    if (!text.trim()) {
      return Promise.reject(new Error('note text must not be blank'))
    }
    const note: OnboardingNote = {
      id: mintNoteId(),
      authorSub: MOCK_ADMIN_USER_ID,
      authorName: MOCK_ADMIN_NAME,
      authorResolution: 'Known',
      text,
      createdAt: new Date().toISOString(),
    }
    // Newest first, matching the real listByRequestNewestFirst ordering.
    notesByRequestId.set(requestId, [note, ...(notesByRequestId.get(requestId) ?? [])])
    recordActivity(requestId, 'note-added', text)
    return Promise.resolve(clone(note))
  },

  listActivity(requestId: string): Promise<OnboardingActivity[]> {
    const request = requireRequest(requestId)
    if (!activityLog.has(requestId)) {
      activityLog.set(requestId, [
        onboardingActivity({ kind: 'created', occurredAt: request.createdAt, ...seededRequestor(request) }),
      ])
      const decision = seededDecisionEvent(request)
      if (decision) activityLog.get(requestId)?.unshift(decision)
    }
    return Promise.resolve(clone(activityLog.get(requestId) ?? []))
  },

  /**
   * The dashboard's cross-request recent-activity feed (COMP-431): every
   * event any lifecycle/marker verb has recorded via {@link recordActivity}
   * so far, across every request — genuinely recorded events, never values
   * re-derived from a request's current status. Unlike {@link listActivity},
   * this never seeds a baseline `created` entry for a request nothing has
   * touched: an untouched request simply contributes nothing, matching the
   * real seam's audit-trail-only read.
   */
  listRecentActivity(limit: number): Promise<RecentActivity[]> {
    const events: RecentActivity[] = []
    for (const [requestId, log] of activityLog) {
      const request = queue.find((r) => r.id === requestId)
      if (!request) continue
      for (const event of log) {
        // Field by field: a dashboard entry is not the request feed's entry plus a name.
        events.push(
          recentActivity({
            requestId,
            legalName: request.legalName ?? '',
            kind: event.kind,
            actor: event.actor,
            actorName: event.actorName,
            actorResolution: event.actorResolution,
            occurredAt: event.occurredAt,
            reason: event.reason,
          }),
        )
      }
    }
    events.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
    return Promise.resolve(clone(events.slice(0, limit)))
  },

  sendReminder(requestId: string): Promise<void> {
    const request = requireRequest(requestId)
    if (!isReminderEligible(request)) {
      return Promise.reject(new Error('Illegal transition: request is not live'))
    }
    request.lastReminderAt = new Date().toISOString()
    request.lastReminderBy = MOCK_ADMIN_USER_ID
    // COMP-649: today only the "activate your account" reminder is supported.
    recordActivity(requestId, 'reminder-sent', 'activate-account')
    return Promise.resolve()
  },

  deleteRequest(requestId: string): Promise<void> {
    const request = requireRequest(requestId)
    if (request.status !== 'Archived') {
      return Promise.reject(
        new ConflictError(
          `An onboarding request may only be permanently deleted once it has been archived, not while ${request.status}.`,
          [],
          'marker-not-applicable',
        ),
      )
    }
    queue = queue.filter((candidate) => candidate.id !== requestId)
    return Promise.resolve()
  },

  listMyParticipants(): Promise<ParticipantSummary[]> {
    return Promise.resolve(clone(participantSummaries))
  },

  listAllParticipants(): Promise<ParticipantListItem[]> {
    const terminated = settleDueTerminations()
    const openOf = (participantId: string): ParticipantListItem['openAssessment'] => {
      const open = assessments.find((assessment) => assessment.participantId === participantId && assessment.state !== 'Finished')
      if (!open || open.state === 'Finished' || terminated.has(participantId)) return null
      return { id: open.id, state: open.state, startedAt: open.startedAt, answered: !!open.infoRequest?.answer }
    }
    return Promise.resolve(clone(allParticipantSummaries).map((summary) => ({ ...summary, openAssessment: openOf(summary.participantId) })))
  },

  getParticipantProfile(participantId: string): Promise<ParticipantProfile | undefined> {
    // Mirrors OwnParticipantGuard: only a participant among the caller's own
    // summaries resolves, even though the fixture map may hold more profiles
    // than that (the multi-holding scenario adds the second summary too).
    const held = participantSummaries.some((summary) => summary.participantId === participantId)
    if (!held) return Promise.resolve(undefined)
    const profile = participantProfiles[participantId]
    return Promise.resolve(profile ? clone(profile) : undefined)
  },

  getParticipantProfileForAdmin(participantId: string): Promise<ParticipantProfile | undefined> {
    if (participantReadFails) return Promise.reject(new ApiError(503, 'The register did not answer'))
    // Unlike getParticipantProfile, not scoped to the caller's own
    // participantSummaries: an association-admin reaches any participant on
    // the register, mirroring suspendParticipant/reactivateParticipant below.
    const profile = participantProfiles[participantId]
    return Promise.resolve(profile ? clone(profile) : undefined)
  },

  suspendParticipant(participantId: string, reason: string): Promise<void> {
    if (reason.trim() === '') throw new Error('reason is required')
    if (participantActionsFail) return Promise.reject(new ApiError(502, 'The register did not answer'))
    const profile = participantProfiles[participantId]
    if (!profile) throw new Error(`No participant ${participantId}`)
    profile.status = 'Suspended'
    // Like the backend, suspending the participant suspends its active systems with it.
    for (const system of profile.linkedSystems?.m2mClients ?? []) {
      if (system.status !== 'ACTIVE') continue
      Object.assign(system, { status: 'SUSPENDED', suspended: true, suspendedByAssociation: true })
      recordSystemAudit(system.id!, 'Suspended', 'Participant suspended.')
      recordParticipantActivity(participantId, 'system-suspended', 'Participant suspended.')
      const newest = participantActivityLog.get(participantId)?.[0]
      if (newest) Object.assign(newest, { systemName: system.name })
    }
    for (const summary of [...participantSummaries, ...allParticipantSummaries]) {
      if (summary.participantId === participantId) summary.status = 'Suspended'
    }
    recordParticipantActivity(participantId, 'suspended', reason)
    return Promise.resolve()
  },

  reactivateParticipant(participantId: string, reason: string, motivation: string): Promise<void> {
    if (reason.trim() === '' || motivation.trim() === '') throw new Error('reason and motivation are required')
    if (participantActionsFail) return Promise.reject(new ApiError(502, 'The register did not answer'))
    const profile = participantProfiles[participantId]
    if (!profile) throw new Error(`No participant ${participantId}`)
    profile.status = 'Active'
    // Like the backend, a reactivation is a re-admission: active since now.
    profile.admittedAt = new Date().toISOString()
    for (const summary of [...participantSummaries, ...allParticipantSummaries]) {
      if (summary.participantId === participantId) summary.status = 'Active'
    }
    recordParticipantActivity(participantId, 'reactivated', reason, motivation)
    return Promise.resolve()
  },

  /** An Active or Suspended participant can be terminated; "now" is final at once. */
  terminateParticipant(participantId: string, reason: string, effectiveAt: string | null): Promise<void> {
    if (reason.trim() === '') throw new Error('reason is required')
    if (participantActionsFail) return Promise.reject(new ApiError(502, 'The register did not answer'))
    const profile = participantProfiles[participantId]
    if (!profile) throw new Error(`No participant ${participantId}`)
    if (profile.status !== 'Active' && profile.status !== 'Suspended') return Promise.reject(new ApiError(409, 'Only an active or suspended participant can be terminated'))
    participantTerminations.set(participantId, {
      participantId,
      reason: reason.trim(),
      effectiveAt: effectiveAt ?? new Date().toISOString(),
      state: effectiveAt ? 'scheduled' : 'terminated',
      decidedBy: MOCK_ADMIN_NAME,
    })
    // Running it records "terminated" (now, or when its date passes); planning it records the plan, with its date.
    if (!effectiveAt) {
      recordParticipantActivity(participantId, 'terminated', reason.trim())
      closeForTermination(participantTerminations.get(participantId)!)
    } else {
      recordParticipantActivity(participantId, 'termination-scheduled', reason.trim())
      const newest = participantActivityLog.get(participantId)?.[0]
      if (newest) Object.assign(newest, { effectiveAt })
    }
    return Promise.resolve()
  },

  cancelParticipantTermination(participantId: string): Promise<void> {
    if (participantActionsFail) return Promise.reject(new ApiError(502, 'The register did not answer'))
    if (participantTerminations.get(participantId)?.state !== 'scheduled') {
      return Promise.reject(new ApiError(409, 'Only a scheduled termination can be cancelled'))
    }
    participantTerminations.delete(participantId)
    recordParticipantActivity(participantId, 'termination-cancelled')
    return Promise.resolve()
  },

  /** A scheduled termination whose date has passed reads as final, as the scheduler would have run it. */
  listParticipantTerminations(): Promise<ParticipantTermination[]> {
    settleDueTerminations()
    return Promise.resolve(clone([...participantTerminations.values()]))
  },

  /**
   * A participant's activity feed, newest first (COMP-977): drives the
   * Suspended-banner facts card (COMP-978), which reads this feed's newest
   * `suspended` entry for its reason/effective date/actor. `[]` when nothing
   * has touched this participant's status yet.
   */
  listParticipantActivity(participantId: string): Promise<ParticipantActivity[]> {
    return Promise.resolve(clone(participantActivityLog.get(participantId) ?? []))
  },

  /** Withholds the client secret while the owning participant is suspended, as the real read does for a member. */
  getMySystemDetails(systemId: string): Promise<SystemDetails | undefined> {
    const owner = Object.values(participantProfiles).find((p) =>
      (p.linkedSystems?.m2mClients ?? []).some((s) => s.id === systemId),
    )
    const system = owner?.linkedSystems?.m2mClients?.find((s) => s.id === systemId)
    if (!owner || !system) return Promise.resolve(undefined)
    // Field by field: the detail body is its own shape, not the list item plus a secret.
    return Promise.resolve({
      id: system.id,
      participantId: system.participantId,
      name: system.name,
      clientId: `system-${systemId}`,
      clientSecret: owner.status === 'Suspended' ? null : 'mock-secret-1234567890',
      keycloakClientId: system.keycloakClientId,
      archived: system.archived,
      suspended: system.suspended,
      suspendedByAssociation: system.suspendedByAssociation,
      createdAt: systemCreatedAt[systemId],
      note: system.note,
    })
  },

  updateMySystem(systemId: string, name: string, note?: string): Promise<System> {
    const system = Object.values(participantProfiles)
      .flatMap((p) => p.linkedSystems?.m2mClients ?? [])
      .find((s) => s.id === systemId)
    if (!system) throw new Error(`No system ${systemId}`)
    system.name = name
    system.note = note ?? null
    return Promise.resolve(clone(system))
  },

  archiveMySystem(systemId: string, reason: string): Promise<void> {
    const system = Object.values(participantProfiles)
      .flatMap((p) => p.linkedSystems?.m2mClients ?? [])
      .find((s) => s.id === systemId)
    if (!system) return Promise.reject(new ApiError(404, `System not found: ${systemId}`))
    // Like the real API, the refusal keys on the archive record, not the archived flag: a second archive is refused
    // (409 system-archived) and writes nothing, while a system shown archived without a record is archived now, which
    // writes the missing record.
    if (systemAuditLog.some((entry) => entry.entityKey === systemId && entry.action === 'Deleted')) {
      return Promise.reject(
        new ConflictError(`System ${systemId} is archived and cannot be changed`, [], 'system-archived'),
      )
    }
    recordSystemAudit(systemId, 'Deleted', reason)
    system.archived = true
    system.status = 'ARCHIVED'
    system.validUntil ??= new Date().toISOString()
    return Promise.resolve()
  },

  unsuspendMySystem(systemId: string, reason: string): Promise<void> {
    recordSystemAudit(systemId, 'Unsuspended', reason)
    const system = Object.values(participantProfiles)
      .flatMap((p) => p.linkedSystems?.m2mClients ?? [])
      .find((s) => s.id === systemId)
    if (!system) throw new Error(`No system ${systemId}`)
    system.suspended = false
    system.suspendedByAssociation = false
    if (!system.archived) system.status = 'ACTIVE'
    return Promise.resolve()
  },

  suspendMySystem(systemId: string, reason: string): Promise<void> {
    recordSystemAudit(systemId, 'Suspended', reason)
    const system = Object.values(participantProfiles)
      .flatMap((p) => p.linkedSystems?.m2mClients ?? [])
      .find((s) => s.id === systemId)
    if (!system) throw new Error(`No system ${systemId}`)
    system.suspended = true
    // The member's own suspension, which the member may lift again.
    system.suspendedByAssociation = false
    if (!system.archived) system.status = 'SUSPENDED'
    return Promise.resolve()
  },

  listMySystems(participantId: string): Promise<System[] | undefined> {
    // Same ownership check as getParticipantProfile: only a participant among
    // the caller's own summaries resolves.
    const held = participantSummaries.some((summary) => summary.participantId === participantId)
    if (!held) return Promise.resolve(undefined)
    const profile = participantProfiles[participantId]
    return Promise.resolve(clone(profile?.linkedSystems?.m2mClients ?? []))
  },

  listAllSystems(): Promise<SystemListItem[]> {
    if (noSystemsAnywhere) return Promise.resolve([])
    const all: SystemListItem[] = Object.values(participantProfiles).flatMap((profile) =>
      (profile.linkedSystems?.m2mClients ?? []).map((system) => ({
        ...system,
        participantName: system.participantName ?? profile.legalEntity?.primaryLegalName,
        // Backend asks (SystemListAsks): only the mock sends them.
        operatedByAssociation: system.participantId === ASSOCIATION_PARTICIPANT_ID,
        kind: mockSystemKind(system),
        lastActivityAt: systemLastActivity[system.id!] ?? null,
      })),
    )
    return Promise.resolve(clone(all))
  },

  listAllUsers(): Promise<UserListItem[] | undefined> {
    if (noUsersAnywhere) return Promise.resolve([])
    // A termination deletes the participant's Keycloak organisation: its users lose that membership, and a user of only
    // that participant has no account left, so drops off the list. Shared users keep their other participants.
    const terminated = settleDueTerminations()
    const users = buildUsers(allParticipantSummaries)
      .map((user) => ({
        ...user,
        lastSignInAt: dashboardSignIns.get(user.id) ?? user.lastSignInAt,
        ...userChanges.get(user.id),
        ...userAsks.get(user.id),
        memberships: user.memberships.filter(
          (m) => !revokedMemberships.has(`${user.id}|${m.participantId}`) && !terminated.has(m.participantId),
        ),
      }))
      .filter((user) => user.memberships.length > 0)
      .map((user) => (user.status === 'INVITED' && invitationRanOut(user) ? { ...user, status: 'EXPIRED' as const } : user))
    return Promise.resolve(clone(users))
  },

  async revokeUserAccess(userId: string, participantId: string, reason: string): Promise<void> {
    if (reason.trim() === '') throw new Error('reason is required')
    await mockUser(userId)
    revokedMemberships.add(`${userId}|${participantId}`)
  },

  async resendUserInvitation(userId: string): Promise<void> {
    const user = await mockUser(userId)
    if (user.status !== 'INVITED' && user.status !== 'EXPIRED') throw new ConflictError('Only an invited user gets a new invitation', [])
    const now = Date.now()
    userAsks.set(userId, {
      invitedAt: new Date(now).toISOString(),
      invitedByName: MOCK_ADMIN_NAME,
      invitationExpiresAt: invitationExpiry(now),
    })
  },

  async refetchParticipantRegister(participantId: string): Promise<void> {
    // The register takes a moment, so the busy pill is seen.
    await new Promise((resolve) => setTimeout(resolve, 900))
    if (registerRefetchFails) throw new ApiError(502, 'The register did not answer')
    const now = new Date().toISOString()
    const extract = (participantProfiles[participantId]?.identifiers ?? [])
      .flatMap((identifier) => identifier.evidence ?? [])
      .find((evidence) => evidence.type === 'RegisterExtract')
    if (extract) Object.assign(extract, { createdAt: now, updatedAt: now })
    const asks = participantDetailAsks[participantId]
    if (asks) asks.registerExtractRetrievedAt = now
  },

  listParticipantAssessments(participantId: string): Promise<ParticipantAssessment[]> {
    // The service runs a reassessment whether or not its page is open: a read of the list moves it on too.
    assessments.filter((assessment) => assessment.participantId === participantId && assessment.state === 'Running').forEach(advanceRun)
    const own = assessments
      .filter((assessment) => assessment.participantId === participantId)
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
      .map((assessment) => ({ ...assessment, changes: changesWithOutcome(assessment) }))
    const admission = admissionOf(participantId)
    return Promise.resolve(clone(admission ? [...own, admission] : own))
  },

  getParticipantAssessment(assessmentId: string): Promise<ParticipantAssessment | undefined> {
    const found = assessments.find((assessment) => assessment.id === assessmentId)
    if (found) advanceRun(found)
    return Promise.resolve(found && clone(found))
  },

  startReassessment(participantId: string): Promise<ParticipantAssessment> {
    const profile = participantProfiles[participantId]
    if (!profile || (profile.status !== 'Active' && profile.status !== 'Suspended') || participantTerminations.get(participantId)?.state === 'terminated') {
      return Promise.reject(new ConflictError('Only an Active or Suspended participant can be reassessed', []))
    }
    if (assessments.some((assessment) => assessment.participantId === participantId && OPEN_ASSESSMENT_STATES.includes(assessment.state))) {
      return Promise.reject(new ConflictError('An assessment of this participant is still open', []))
    }
    const startedAt = new Date().toISOString()
    const id = crypto.randomUUID()
    const reviewId = crypto.randomUUID()
    // The company moved since its last assessment, in every country's story.
    const story = storyOf(participantId)
    const failing = story && stillFailing(participantId)
    const row = story ? storyReview(story, reviewId, startedAt, !failing) : profileAssessmentReview(reviewId, profile, startedAt)
    if (failing) Object.assign(extractOf(row)?.details ?? {}, clone(failing.extract))
    // Its page already shows the move once a reassessment that found it is closed: then nothing is new.
    const keptAddress = (profileExtract(profile)?.details as { address?: string } | undefined)?.address
    const known = !!story && keptAddress === story.movedAddress
    const baseline = lastDecided(participantId)
    const assessment: ParticipantAssessment = {
      id,
      participantId,
      kind: 'Reassessment',
      state: 'Running',
      startedAt,
      startedBy: MOCK_ADMIN_NAME,
      reviewId,
      baseline: baseline ? { kind: baseline.kind, decidedAt: baseline.decidedAt ?? baseline.startedAt } : null,
      changes: story && !known && !failing ? storyChanges(story) : [],
      overrides: known ? [] : overridesOf(participantId),
      progress: { done: 0, total: 0 },
    }
    storeReassessment(assessment, row, failing?.outcomes ?? {}, [assessmentEvent('reassessment-started', startedAt)])
    return Promise.resolve(clone(assessment))
  },

  resumeReassessment(assessmentId: string): Promise<void> {
    const assessment = requireAssessment(assessmentId)
    if (assessment.state !== 'Interrupted') return Promise.reject(new ConflictError('Only an interrupted assessment resumes', []))
    assessment.state = 'Running'
    recordActivity(assessment.reviewId, 'reassessment-resumed')
    return Promise.resolve()
  },

  requestAssessmentInformation(assessmentId: string, message: string, needsDocument: boolean): Promise<void> {
    const assessment = requireAssessment(assessmentId)
    if (!message.trim()) return Promise.reject(reasonRequired())
    assessment.state = 'InfoRequested'
    assessment.infoRequest = { message: message.trim(), sentAt: new Date().toISOString(), sentBy: MOCK_ADMIN_NAME, needsDocument, answer: null }
    recordActivity(assessment.reviewId, 'information-requested', message.trim())
    return Promise.resolve()
  },

  getMyInformationRequest(participantId: string): Promise<AssessmentInfoRequest | undefined> {
    const request = awaitingAnswer(participantId)?.infoRequest
    return Promise.resolve(request ? clone(request) : undefined)
  },

  answerMyInformationRequest(participantId: string, text: string, document?: { file: File; kind: string }): Promise<void> {
    const assessment = awaitingAnswer(participantId)
    const row = assessment && findRow(assessment.reviewId)
    if (!assessment?.infoRequest || !row) return Promise.reject(new ConflictError('Nothing was asked, or it is answered already', []))
    const at = new Date().toISOString()
    const by = storyOf(participantId)?.answer.by ?? ''
    assessment.infoRequest.answer = {
      text: text.trim(),
      at,
      by,
      evidenceId: document ? addAnswerDocument(row, document, by, at) : null,
    }
    activityLog.get(row.id!)?.unshift(assessmentEvent('information-received', at, text.trim(), by))
    return Promise.resolve()
  },

  closeReassessment(assessmentId: string, outcome: AssessmentOutcome, reason: string): Promise<void> {
    const assessment = requireAssessment(assessmentId)
    if (!reason.trim()) return Promise.reject(reasonRequired())
    finishReassessment(assessment, outcome, reason.trim(), new Date().toISOString())
    return Promise.resolve()
  },

  getParticipantDetailAsks(participantId: string): Promise<ParticipantDetailAsks | undefined> {
    return Promise.resolve(clone(participantDetailAsks[participantId] ?? {}))
  },

  async listParticipantUserActivity(participantId: string, userId: string): Promise<ParticipantUserEvent[]> {
    if (participantId !== DESIGN_PARTICIPANT_ID || !participantDetailScenario || participantDetailScenario === 'no-activity') return []
    const listed = await mockOnboardingDataSource.listAllUsers()
    const user = listed?.find((candidate) => candidate.id === userId)
    return user ? designParticipantUserActivity(user) : []
  },

  listMyParticipantUsers(participantId: string): Promise<ParticipantUsers | undefined> {
    const listed = listParticipantUsers(participantId)
    return Promise.resolve(listed && clone(listed))
  },

  async inviteParticipantUser(participantId: string, invite: ParticipantInvite): Promise<void> {
    if (!participantSummaries.some((summary) => summary.participantId === participantId)) {
      throw new Error(`No participant ${participantId}`)
    }
    if (invite.roles.length !== 1) throw new Error('Choose one role')
    // Every state but a revoked invitation counts: a deactivated user is reactivated, never invited again (backend ask).
    const address = invite.email.trim().toLowerCase()
    const known = listParticipantUsers(participantId)?.users.find((user) => user.email.toLowerCase() === address)
    // The person's revoked invitation opens again, so they never get a second row.
    if (known?.status === 'REVOKED') return mockOnboardingDataSource.changeParticipantUser(participantId, known.id, { kind: 'resendInvitation', invite })
    if (known) throw new ConflictError('Email already belongs to a user or an invitation of this participant', [])
    const now = Date.now()
    sentInvites.push({
      id: `pu-invite-${sentInvites.length + 1}`,
      fullName: invite.fullName,
      email: invite.email,
      status: 'INVITED',
      roles: [...invite.roles],
      joinedAt: null,
      invitedAt: new Date(now).toISOString(),
      deactivatedAt: null,
      deactivationReason: null,
      invitedBy: VIEWER_NAME,
      invitationExpiresAt: invitationExpiry(now),
    })
  },

  async changeParticipantUser(participantId: string, userId: string, change: ParticipantUserChange): Promise<void> {
    const listed = listParticipantUsers(participantId)
    const row = listed?.users.find((user) => user.id === userId)
    if (!row || !listed) throw new Error(`No user ${userId}`)
    const activeAdmins = listed.users.filter((user) => user.status === 'ACTIVE' && user.roles.includes('PARTICIPANT_ADMIN'))
    const viewer = listed.users.find((user) => user.id === listed.viewerId)
    if (viewer?.status !== 'ACTIVE' || !hasParticipantAdminRights(viewer.roles)) throw new Error('Participant admin rights required')
    const removesAdmin = change.kind === 'changeRole' && !change.roles.includes('PARTICIPANT_ADMIN')
    if (activeAdmins.length === 1 && activeAdmins[0]?.id === userId && (removesAdmin || change.kind === 'deactivate')) {
      throw new Error('Last active participant admin')
    }
    const now = Date.now()
    const at = new Date(now).toISOString()
    const next = { ...row }
    if (change.kind === 'passwordReset') {
      if (userActionsFail) throw new ApiError(502, 'The identity provider did not answer')
      if ((row.status !== 'ACTIVE' && row.status !== 'INACTIVE') || row.deactivatedByAssociation || row.externalLogin || userId === listed.viewerId) throw new Error('No password to reset here')
      Object.assign(next, { passwordResetAt: at })
    }
    if (change.kind === 'revokeInvitation') {
      if (row.status !== 'INVITED') throw new Error('No open invitation to revoke')
      Object.assign(next, { status: 'REVOKED', revokedAt: at, revokedBy: VIEWER_NAME })
    }
    if (change.kind === 'changeRole') {
      if (!change.roles.length) throw new Error('Choose at least one role')
      next.roles = [...change.roles]
    }
    if (change.kind === 'resendInvitation') {
      const { fullName, email, roles } = change.invite
      if (row.status !== 'INVITED' && row.status !== 'EXPIRED' && row.status !== 'REVOKED') throw new Error('No invitation')
      if (roles.length !== 1) throw new Error('Choose one role')
      const sameAddress = listed.users.find((user) => user.id !== userId && user.email.toLowerCase() === email.toLowerCase())
      if (sameAddress) throw new Error('Email already in use')
      Object.assign(next, {
        fullName,
        email,
        roles: [...roles],
        status: 'INVITED',
        invitedAt: at,
        invitedBy: VIEWER_NAME,
        invitationExpiresAt: invitationExpiry(now),
        revokedAt: null,
        revokedBy: null,
      })
    }
    // Only the last change shows, so each clears the other's who and when. The actor is the signed-in participant admin.
    if (change.kind === 'deactivate') {
      const reason = change.reason.trim()
      if (row.status !== 'ACTIVE') throw new Error('Only an active user can be deactivated')
      if (!reason) throw new Error('A reason is required')
      if (reason.length > DEACTIVATION_REASON_MAX_LENGTH) throw new Error(`A reason has at most ${DEACTIVATION_REASON_MAX_LENGTH} characters`)
      Object.assign(next, {
        status: 'INACTIVE',
        deactivatedAt: at,
        deactivatedBy: VIEWER_NAME,
        deactivationReason: reason,
        reactivatedAt: null,
        reactivatedBy: null,
        reactivationReason: null,
      })
    }
    if (change.kind === 'reactivate') {
      const reason = change.reason?.trim() ?? ''
      if (row.status !== 'INACTIVE') throw new Error('Only an inactive user can be reactivated')
      if (row.deactivatedByAssociation) throw new Error('Only the association can reactivate this user')
      if (reason.length > DEACTIVATION_REASON_MAX_LENGTH) throw new Error(`A reason has at most ${DEACTIVATION_REASON_MAX_LENGTH} characters`)
      Object.assign(next, {
        status: 'ACTIVE',
        deactivatedAt: null,
        deactivatedBy: null,
        deactivationReason: null,
        reactivatedAt: at,
        reactivatedBy: VIEWER_NAME,
        reactivationReason: reason || null,
      })
    }
    participantUserEdits.set(userId, next)
  },

  async forceUserPasswordReset(userId: string): Promise<void> {
    const user = await mockUser(userId)
    userChanges.set(userId, { credentials: user.credentials, passwordResetPending: true })
  },

  async resetUserCredentials(userId: string, credentials: readonly UserCredential[]): Promise<void> {
    if (credentials.length === 0) throw new Error('choose at least one sign-in method')
    const user = await mockUser(userId)
    userChanges.set(userId, {
      credentials: user.credentials.filter((credential) => !credentials.includes(credential)),
      passwordResetPending: user.passwordResetPending,
    })
  },

  createMySystem(participantId: string, name: string, note?: string): Promise<System> {
    if (systemCreateFails) return Promise.reject(new ApiError(503, 'Mock system creation unavailable'))
    const profile = participantProfiles[participantId]
    if (!profile) throw new Error(`No participant ${participantId}`)
    const id = crypto.randomUUID()
    const now = new Date().toISOString()
    systemCreatedAt[id] = now
    const system: System = {
      id,
      participantId,
      name,
      clientId: `system-${id}`,
      keycloakClientId: crypto.randomUUID(),
      archived: false,
      suspended: false,
      suspendedByAssociation: false,
      status: 'ACTIVE',
      participantName: profile.legalEntity.primaryLegalName,
      relationshipType: 'OWN',
      validFrom: now,
      note: note ?? null,
      validUntil: null,
    }
    if (!profile.linkedSystems) profile.linkedSystems = { endpoints: [], m2mClients: [] }
    if (!profile.linkedSystems.m2mClients) profile.linkedSystems.m2mClients = []
    profile.linkedSystems.m2mClients.push(system)
    return Promise.resolve(clone(system))
  },

  getSystemAuditTrail(systemId: string): Promise<SystemAuditEntry[]> {
    const recorded = clone(systemAuditLog.filter((record) => record.entityKey === systemId))
    const trail = [...recorded, ...clone(designSystemAudits.get(systemId) ?? [])]
    if (mockAuditCaller() === 'admin') return Promise.resolve(trail)
    return Promise.resolve(
      trail.map((entry) => ({ ...entry, performedBy: null, performedByName: null, performedByResolution: null })),
    )
  },

  // The fixture value mirrors application.properties' defaults
  // (onboarding.lifecycle.overdue-threshold-days(-by-status)=7); the real API
  // reads the backend's own config instead (COMP-580, COMP-527).
  getOnboardingSettings(): Promise<OnboardingSettings> {
    return Promise.resolve({
      overdueThresholdDays: 7,
      overdueThresholdDaysByStatus: {
        Created: 7,
        InProgress: 7,
        SentBack: 7,
        NeedsReview: 7,
      },
    })
  },
}
export type { ReviewScenario } from './reviewScenarios'
export { setMockAuditCaller } from './auditCaller'
