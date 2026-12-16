import type {
  AdminOnboardingRequest,
  AttributeRequirement,
  CheckResult,
  Evidence,
  Identifier,
  LinkedSystems,
  OnboardingActivity,
  OnboardingRequest,
  ParticipantActivity,
  ParticipantContact,
  ParticipantIdentifier,
  ParticipantProfile,
  ParticipantSummary,
  RecentActivity,
  System,
  SystemAuditEntry,
  SystemDetails,
} from '../types'

/**
 * Whole API payloads from the few fields that say what a payload is. The contract makes every
 * field the API always writes required, nullable ones included, so a hand-written object misses
 * a dozen of them; these builders fill each with what the API sends when it has nothing to say
 * (`null`, `[]`, `false` where the backend defaults to it), never an invented value. The mock
 * fixtures and the specs of both portals build their payloads here.
 */

/** The fields `K` that identify a payload, plus any others the caller wants to set. */
type Given<T, K extends keyof T> = Pick<T, K> & Partial<T>

/** The applicant-facing request fields both request views share, as an unfinished request sends them. */
function requestDefaults() {
  return {
    submittedAt: null,
    updatedAt: null,
    lastDecidedAt: null,
    legalName: null,
    identifiers: [],
    applicantName: null,
    applicantEmail: null,
    street: null,
    houseNumber: null,
    addition: null,
    postalCode: null,
    city: null,
    countryCode: null,
    intakeCountry: null,
    participantId: null,
    applicantUserId: null,
    lastDecisionNote: null,
    warning: null,
    termsAndConditionsSigned: null,
    evidenceDetails: null,
    rollup: null,
    representativeRole: null,
    representativePhone: null,
    website: null,
  } satisfies Partial<OnboardingRequest>
}

/** An onboarding request as its applicant reads it (`OnboardingReqResp`). */
export function onboardingRequest(given: Given<OnboardingRequest, 'id' | 'status' | 'createdAt'>): OnboardingRequest {
  return { ...requestDefaults(), ...given }
}

/** An onboarding request as an association admin reads it (`AdminOnboardingReqResp`): never flagged or reminded unless given. */
export function adminOnboardingRequest(
  given: Given<AdminOnboardingRequest, 'id' | 'status' | 'createdAt'>,
): AdminOnboardingRequest {
  return {
    ...requestDefaults(),
    flaggedAt: null,
    flaggedBy: null,
    flaggedReason: null,
    lastReminderAt: null,
    lastReminderBy: null,
    judgements: [],
    ...given,
  }
}

/** One identifier of a request; not the primary one unless given. */
export function identifier(given: Given<Identifier, 'id' | 'identifierUri' | 'label' | 'validationStatus'>): Identifier {
  return { evidences: [], primary: false, ...given }
}

/**
 * One evidence row, as a list read sends it: `details` is `{}` there, the byId read fills it.
 * Never edited, superseded or named after its recorder unless given.
 */
export function evidence(
  given: Given<Evidence, 'id' | 'type' | 'validationStatus' | 'source' | 'createdAt'>,
): Evidence {
  return {
    reason: null,
    reasonCode: null,
    details: {},
    createdBy: null,
    updatedAt: null,
    supersededAt: null,
    supersededByEvidenceId: null,
    ...given,
  }
}

/**
 * One check of an evaluation. Its severities are the country's to give, so they are never
 * defaulted. Unless given: the check SPI's own `messageKey` (`onboarding.evaluation.<checkId>`),
 * not overridable at approval, not restatable (the SPI's default), reads no attestations
 * (`evidence: null`) and waits on no step.
 */
export function checkResult(
  given: Given<CheckResult, 'checkId' | 'outcome' | 'submitObs' | 'acceptObs' | 'defaultMessage'>,
): CheckResult {
  return {
    messageKey: `onboarding.evaluation.${given.checkId}`,
    overridableAtApproval: false,
    evidence: null,
    restatableByAdmin: false,
    awaitingStep: null,
    awaitingStepOutcome: null,
    awaitingStepFailureReason: null,
    ...given,
  }
}

/** One attribute requirement of an evaluation, with no suggestion and no derived status unless given. */
export function attributeRequirement(
  given: Given<AttributeRequirement, 'id' | 'labelKey' | 'defaultLabel'>,
): AttributeRequirement {
  return { suggestedRollup: null, checks: [], validationStatus: null, ...given }
}

/** One entry of a request's activity feed, with no actor or reason unless given. */
export function onboardingActivity(given: Given<OnboardingActivity, 'kind' | 'occurredAt'>): OnboardingActivity {
  return {
    actor: null,
    actorName: null,
    actorResolution: null,
    reason: null,
    overrideReason: null,
    overriddenCheckIds: null,
    fileName: null,
    readCount: null,
    verdictReason: null,
    ...given,
  }
}

/** One entry of the admin dashboard's recent activity, with no actor or reason unless given. */
export function recentActivity(
  given: Given<RecentActivity, 'requestId' | 'legalName' | 'kind' | 'occurredAt'>,
): RecentActivity {
  return { actor: null, actorName: null, actorResolution: null, reason: null, ...given }
}

/** One entry of a participant's activity feed, with no actor, reason or motivation unless given. */
export function participantActivity(given: Given<ParticipantActivity, 'kind' | 'occurredAt'>): ParticipantActivity {
  return { actor: null, actorName: null, actorResolution: null, reason: null, motivation: null, ...given }
}

/** A participant's legal entity, with no name or address unless given. */
export function legalEntity(given: Given<ParticipantProfile['legalEntity'], 'verified'>): ParticipantProfile['legalEntity'] {
  return {
    primaryLegalName: null,
    street: null,
    houseNumber: null,
    addition: null,
    postalCode: null,
    city: null,
    countryCode: null,
    website: null,
    ...given,
  }
}

/** One identifier of a participant; not the primary one unless given. */
export function participantIdentifier(
  given: Given<ParticipantIdentifier, 'id' | 'identifierUri' | 'validationStatus'>,
): ParticipantIdentifier {
  return { evidence: [], primary: false, ...given }
}

/** One contact of a participant, with no details unless given. */
export function contact(given: Given<ParticipantContact, 'contactType'>): ParticipantContact {
  return { fullName: null, email: null, phone: null, otherContact: null, ...given }
}

/** No endpoints (the contract allows none) and no systems. */
export function noLinkedSystems(): LinkedSystems {
  return { endpoints: [], m2mClients: [] }
}

/** A participant's profile: not admitted, no identifiers, terms, contacts or systems unless given. */
export function participantProfile(
  given: Given<ParticipantProfile, 'participantId' | 'status' | 'createdAt' | 'legalEntity'>,
): ParticipantProfile {
  return {
    admittedAt: null,
    identifiers: [],
    termsAndConditions: null,
    contacts: [],
    linkedSystems: noLinkedSystems(),
    ...given,
  }
}

/** One row of a participant listing, with no name or place unless given. */
export function participantSummary(
  given: Given<ParticipantSummary, 'participantId' | 'status' | 'createdAt'>,
): ParticipantSummary {
  return { legalName: null, city: null, countryCode: null, ...given }
}

/**
 * One system as a list reads it (`SystemResp`). `archived` and `suspended` follow `status`
 * unless given; no name, client, note or end of validity unless given.
 */
export function system(
  given: Given<System, 'id' | 'participantId' | 'status' | 'relationshipType' | 'validFrom'>,
): System {
  return {
    participantName: null,
    name: null,
    clientId: null,
    keycloakClientId: null,
    archived: given.status === 'ARCHIVED',
    suspended: given.status === 'SUSPENDED',
    suspendedByAssociation: false,
    note: null,
    validUntil: null,
    ...given,
  }
}

/** One system as its detail read sends it (`SystemDetailsResp`); no secret unless given. */
export function systemDetails(given: Given<SystemDetails, 'id' | 'participantId' | 'createdAt'>): SystemDetails {
  return {
    name: null,
    clientId: null,
    clientSecret: null,
    keycloakClientId: null,
    archived: false,
    suspended: false,
    suspendedByAssociation: false,
    note: null,
    ...given,
  }
}

/** One record of a system's audit trail, naming no actor and carrying no reason or payload unless given. */
export function systemAuditEntry(
  given: Given<SystemAuditEntry, 'id' | 'createdAt' | 'entityKey' | 'action' | 'performedByAdmin'>,
): SystemAuditEntry {
  return {
    entityType: 'System',
    performedBy: null,
    performedByName: null,
    performedByResolution: null,
    reason: null,
    payload: null,
    ...given,
  }
}
