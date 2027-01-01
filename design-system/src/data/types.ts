import type { components, paths } from './api-types.gen'

/**
 * Contract-typed aliases re-exported from the generated OpenAPI types
 * (TDR-CORE-0010). The whole UI names domain shapes through this module, so a
 * backend contract change (a renamed field, a dropped status) surfaces as a
 * TypeScript error at the seam rather than as runtime drift. Never hand-author
 * these shapes — they are the backend's by construction (ADR-00004).
 */
export type OnboardingRequest = components['schemas']['OnboardingReqResp']

/**
 * The association back office's view of an onboarding request: every
 * {@link OnboardingRequest} field plus the flag trio and the reminder
 * pair, staff's own record about an applicant. Read from the admin queue
 * (`GET /v1/onboarding-requests`) and from byId when the caller is an
 * association admin — never from `mine` or intake, which always carry the
 * applicant shape.
 */
export type AdminOnboardingRequest = components['schemas']['AdminOnboardingReqResp']

export type OnboardingStatus = components['schemas']['OnboardingRequestStatus']

export type Identifier = components['schemas']['IdentifierResp']

export type Evidence = components['schemas']['EvidenceResp']

/**
 * What an applicant's uploaded document is (the upload's optional `kind`
 * part): a mandate, or a register extract where the request's country admits
 * one on the identifier (the KBO number of a Belgian request).
 */
export type EvidenceUploadKind = NonNullable<
  paths['/v1/onboarding-requests/{requestId}/identifiers/{identifierId}/evidence']['post']['requestBody']['content']['multipart/form-data']['kind']
>

/** One created row a soft rule warned about: a translation key and the values its message names, never a sentence. */
export type RowWarning = components['schemas']['ImportRowWarningResp']

/** A Background Task the caller started, in its derived state (TDR-CORE-0085). */
export type BackgroundTask = components['schemas']['BackgroundTaskResp']

/** How a finished Background Task ended: one variant per outcome key, each carrying only the data its message needs. */
export type TaskOutcome = components['schemas']['TaskOutcomeResp']

/** A bulk import that created every row: the created request ids and the duplicate-open-request warnings. */
export type ImportSucceeded = components['schemas']['BulkImportSucceededResp']

/** The 202 of a bulk upload whose rows passed their checks: the Background Task that commits them, and their count. */
export type ImportAccepted = components['schemas']['ImportAcceptedResp']

export type Evaluation = components['schemas']['EvaluationResp']

export type CheckResult = components['schemas']['CheckResultResp']

/**
 * One attestation a check read to reach its outcome, with the support its
 * evidence gave it (TDR-CORE-0070). `evidenceId` names the evidence row the modal
 * resolves.
 */
export type AttestationRead = components['schemas']['AttestationRead']

/**
 * One per-check override the admin submits with Accept (COMP-913): the id of
 * the check to waive plus why. Honoured only for a check the evaluation reports
 * as `overridableAtApproval`; the service refuses an override naming an
 * unknown or already-good check, and the reason lands in the audit record.
 */
export type CheckOverride = components['schemas']['CheckOverrideReq']

/**
 * The latest Enrichment Run report for a request: whether it SUCCEEDED,
 * FAILED or ended at a guard CONFLICT, with its failureReason, when it ran,
 * and every identifier write the write-guard blocked. Undefined (not this type) is how
 * the seam represents "never enriched" — mirroring {@link Evaluation}'s own
 * 404-to-undefined convention.
 */
export type EnrichmentRun = components['schemas']['EnrichmentRunResp']

/** One check outcome an Enrichment Run moved (COMP-422): `{checkId, before, after}`. */
export type OutcomeChange = components['schemas']['OutcomeChange']

/**
 * A free-text admin note on a request (COMP-423) — distinct from
 * {@link OnboardingRequest.lastDecisionNote}, which a decision (reject/
 * sendBack) overwrites. Visible to every admin, not only its author; adding
 * one never changes the request's status.
 */
export type OnboardingNote = components['schemas']['OnboardingNoteResp']

/** How far the register could name an actor: named, a former user, or not answerable right now. */
export type NameResolution = components['schemas']['NameResolution']

/**
 * One recorded event on a request's activity feed (COMP-424): a real status
 * transition, a marker/lifecycle act (flag/unflag/archive/unarchive/
 * delete), a reminder sent, or a note added — read from the audit trail and
 * the notes table, never derived from the request's current status.
 * `kind` is one of: `created`, `in-progress`, `needs-review`, `sent-back`,
 * `approved`, `declined`, `cancelled` (a real transition, its target status
 * lowercased/hyphenated), or `flagged`, `unflagged`, `archived`,
 * `unarchived`, `deleted`, `reminder-sent`, `note-added`, or a completed
 * eHerkenning step-up, `eherkenning-verified` or `eherkenning-mismatch`.
 */
export type OnboardingActivity = components['schemas']['OnboardingActivityResp']

/**
 * One event in the admin dashboard's cross-request recent-activity feed
 * (GET /v1/onboarding-requests/activity, @RolesAllowed(association-admin),
 * COMP-431): the same recorded-event vocabulary as {@link OnboardingActivity},
 * carrying the owning request's id and legal name so the dashboard can render
 * and link to it without a second read per row.
 */
export type RecentActivity = components['schemas']['RecentActivityResp']

/**
 * One acceptance decision a country requires, with the evidence behind it
 * (TDR-CORE-0016): the label, the decision's own checks in requirement order, and
 * the backend's `suggestedRollup` advisory light. The Decision panel renders
 * one row per entry — never one row per raw check, and never a light it
 * computed itself. A decision may carry no evidence at all, and a check
 * backing two decisions appears under both.
 */
export type AttributeRequirement = components['schemas']['AttributeRequirementResp']

export type Rollup = components['schemas']['Rollup']

/**
 * A recorded admin judgement on a check the register cannot decide itself
 * (e.g. `register.manual-judgement`, `terms.signatory-authorized`): the
 * verdict, its mandatory rationale, who judged it and when, and the evidence
 * examined to reach it where the admin named one. A judgement is not a
 * per-check outcome the service persists — the check's own outcome stays
 * derived from the request and its evidence; this is the audit record behind
 * an `AWAITING_JUDGEMENT` check moving off that outcome.
 */
export type Judgement = components['schemas']['JudgementResp']

/** The verdict a judgement records: `Approved` or `Rejected` — a two-state enum, distinct from an evidence row's own four-state `validationStatus`. */
export type JudgementVerdict = components['schemas']['Verdict']

/**
 * What an approve answers with: the participant the applicant was admitted
 * as, the identifiers that participant now holds, and the rival open requests
 * the admission rejected. No Keycloak organization id — promotion grants none.
 */
export type AdmissionSummary = components['schemas']['ApproveOnboardingResp']

export type SupersededRequest = components['schemas']['SupersededRequestResp']
export type TermsAndConditions = components['schemas']['TermsAndConditionsResp']

/**
 * The caller's own-organization profile (GET /v1/participants/{id}, COMP-397).
 * One aggregate per D4/COMP-385 Q7: legal entity, identifiers, T&C signature,
 * contacts and linked systems, read-only.
 */
export type ParticipantProfile = components['schemas']['ParticipantProfileResp']

/** One row of the caller's own participants (GET /v1/participants/mine) — enough to pick one for the profile read. */
export type ParticipantSummary = components['schemas']['ParticipantSummaryResp']

/**
 * The backend asks of the admin participants list: fields it is designed with that `GET /v1/participants` does not
 * send yet.
 * Without them the list says the identifier is not known, shows a dash for users, and search skips them.
 *
 * @implNote Only the mock fills them, and the mock contract test names them as mock-only, so they cannot pass for
 * contract fields. Hand-written on purpose, against TDR-CORE-0010's generated-types rule, until the contract carries the
 * fields: then this type goes and `ParticipantSummary` holds them.
 */
export interface ParticipantListAsks {
  /** The participant's primary register identifier as people write it, e.g. "KvK 49158372". */
  primaryIdentifier?: string | null
  /** The full names of the users linked to the participant, for the Users column and the search. */
  userNames?: readonly string[] | null
  /** When the participant was last assessed (decided); absent until a reassessment, when the admission counts. */
  lastAssessedAt?: string | null
  /**
   * The participant's reassessment not decided yet: a new one cannot start until it is. Absent for a terminated
   * participant, whose assessments are history only.
   */
  openAssessment?: {
    id: string
    state: Exclude<AssessmentState, 'Finished'>
    startedAt: string
    /** The participant answered the admin's question: it waits for the admin again. */
    answered?: boolean
  } | null
}

/**
 * Backend asks: what the admin request detail is designed with that the onboarding request read does not send.
 *
 * @implNote only the mock fills them; the real read leaves them out, and the page shows a dash.
 */
export type OnboardingRequestAsks = {
  /** The name the applicant trades under, as typed in the wizard: optional, free text, never checked. */
  tradeName?: string | null
  /**
   * An earlier participant with the same register number that an admin terminated: the review warns about it and
   * links to it, but it blocks nothing. Null or absent when there is none.
   */
  earlierTermination?: EarlierTermination | null
}

/** Backend ask: the earlier, admin-terminated participant a new request shares its register number with. */
export interface EarlierTermination {
  participantId: string
  legalName: string
  /** When the termination took effect (ISO). */
  terminatedAt: string
}

/** One row of the register-wide admin listing, with the fields the list asks of the backend. */
export type ParticipantListItem = ParticipantSummary & ParticipantListAsks

/**
 * One event on a participant's activity feed (GET
 * /v1/participants/{participantId}/activities, COMP-977): a suspend/
 * reactivate of the participant itself, or a suspend/unsuspend of one of its
 * connected systems. `kind` is one of `suspended`, `reactivated`,
 * `system-suspended`, `system-unsuspended`. Used by the Suspended-banner
 * facts card (COMP-978) to show reason/effective date/actor for the most
 * recent `suspended` entry.
 */
export type ParticipantActivity = components['schemas']['ParticipantActivityResp']

/**
 * Backend asks: what the admin participant detail shows on a feed event that the feed does not send yet. The design
 * also reads more kinds than the four above: `admitted`, `terms-signed`, `invited`, `request-created`,
 * `system-created` and `system-archived`.
 */
export interface ParticipantActivityAsks {
  /** The system a `system-*` event is about. */
  systemName?: string | null
  /** The day a `termination-scheduled` event's termination takes effect. */
  effectiveAt?: string | null
  /** What a `profile-changed` event changed: each field with its value before and after. */
  changes?: readonly ProfileFieldChange[] | null
}
/** One field a participant admin changed on the organisation page; `null` is an empty value. */
export interface ProfileFieldChange {
  field: 'tradingName' | 'address' | 'website'
  from: string | null
  to: string | null
}
export type ParticipantActivityItem = ParticipantActivity & ParticipantActivityAsks

/** A participant detail a document proves; a key under `participantDetail.documents.proves`. */
export type ProvedDetail = 'registrationNumber' | 'signingAuthority' | 'terms'

/**
 * Backend asks: what the admin participant detail is designed with that the admin profile read does not send.
 *
 * @implNote only the mock answers; the real seam answers `undefined`, and the page leaves these rows out.
 */
export interface ParticipantDetailAsks {
  /** The name the company trades under, when it differs from its legal name. */
  tradeName?: string | null
  /** What kind of company it is in the network (carrier, shipper, ...). */
  businessKind?: string | null
  /** The onboarding request the participant came through; its document notes show here. */
  onboardingRequestId?: string | null
  /** When the register extract was last retrieved. */
  registerExtractRetrievedAt?: string | null
  /** Which detail each document proves, by evidence id. */
  proves?: Record<string, ProvedDetail>
}

/**
 * A participant identifier as it appears in {@link ParticipantProfile}. Its
 * `validationStatus` is `AttributeWithEvidence.Status` (Pending/Verified/
 * Rejected) — a DIFFERENT enum from {@link Evidence}'s own `validationStatus`
 * (Pending/Approved/Rejected/Expired). Never conflate the two.
 */
export type ParticipantIdentifier = NonNullable<ParticipantProfile['identifiers']>[number]

export type ParticipantTermsAndConditions = NonNullable<ParticipantProfile['termsAndConditions']>

export type ParticipantContact = NonNullable<ParticipantProfile['contacts']>[number]

export type LinkedSystems = NonNullable<ParticipantProfile['linkedSystems']>

/** `AttributeWithEvidence.Status` — the identifier/T&C validation verdict, distinct from an evidence row's own status. */
export type AttributeValidationStatus = NonNullable<ParticipantIdentifier['validationStatus']>
/** `Participant.Status` — active/suspended participation, distinct from the onboarding-request lifecycle. */
export type ParticipantStatus = NonNullable<ParticipantProfile['status']>

/**
 * Backend ask: an admin's termination of a participant, now or on a date. `scheduled` until `effectiveAt`
 * passes, then `terminated`. The service has no Terminated status yet, so the portals show it from this record.
 */
export interface ParticipantTermination {
  participantId: string
  reason: string
  /** When the termination takes effect (ISO); for "now" the moment it was confirmed. */
  effectiveAt: string
  state: 'scheduled' | 'terminated'
  /** The admin who confirmed it; the banner names them, as it does for a suspension. */
  decidedBy: string
}

/** The status a participant shows: its own, or Terminated once a termination takes effect. */
export type ParticipantShownStatus = ParticipantStatus | 'Terminated'

/** Whether an assessment is the admission (the onboarding request's review) or a reassessment an admin started later. */
export type AssessmentKind = 'Admission' | 'Reassessment'

/**
 * Where a reassessment stands. `Running`: its checks are being run. `Interrupted`: they stopped before the last one
 * and can be resumed. `Open`: every check ran, the admin has not decided. `InfoRequested`: the admin asked the
 * participant for information. `Finished`: decided, read only.
 */
export type AssessmentState = 'Running' | 'Interrupted' | 'Open' | 'InfoRequested' | 'Finished'

/** What an assessment ended in: the admission, or the admin's one decision on a reassessment. */
export type AssessmentOutcome = 'Admitted' | 'NoAction' | 'Suspended' | 'Reactivated' | 'Terminated'

/**
 * One difference between a reassessment and its baseline: a fact a check rests on (`field`, e.g. `address` or `lei`),
 * or the check's own outcome (no `field`), or a document that expired or is missing (`evidence`). The baseline keeps its
 * value; this only says what it was. A check that no longer applies is in here too, so the page can leave it out.
 */
export interface AssessmentChange {
  checkId: string
  /** The fact that changed: a register-extract field or an identifier key. Absent when the check's outcome changed. */
  field?: string | null
  /** The fact's value in the baseline, as shown then. */
  before?: string | null
  /** The check's outcome in the baseline, when that changed. */
  beforeOutcome?: CheckResult['outcome'] | null
  /**
   * The check's outcome in this reassessment, null when it no longer applies: a list of assessments counts its changes
   * with it, as it does not read each evaluation.
   */
  afterOutcome?: CheckResult['outcome'] | null
  /** Where the baseline's value came from (KvK, GLEIF), and when it was fetched. */
  source: string
  fetchedAt: string
  /** The baseline did not have this check: it was added to the country's checks since. */
  added?: boolean
  /** A required document that expired since the baseline, or is not there. `type` as on {@link Evidence}. */
  evidence?: { type: string; state: 'Expired' | 'Missing' } | null
}

/** An admin's override that still stands on a check, whether or not the check changed since. */
export interface AssessmentOverride {
  checkId: string
  by: string
  at: string
  reason: string
}

/** The admin's request for information on a reassessment, and the participant's answer once it came. */
export interface AssessmentInfoRequest {
  message: string
  sentAt: string
  sentBy: string
  /** The answer needs a document; without it, a text answers the question. */
  needsDocument?: boolean
  /** `evidenceId`: the document sent with the answer, on the reassessment's own review record. */
  answer?: { text: string; at: string; by: string; evidenceId?: string | null } | null
}

/**
 * Backend ask: one assessment of a participant. The admission is the first; a reassessment compares the participant's
 * current data and fresh check results with the last decided assessment, its baseline, and never changes it.
 */
export interface ParticipantAssessment {
  id: string
  participantId: string
  kind: AssessmentKind
  state: AssessmentState
  startedAt: string
  startedBy: string
  decidedAt?: string | null
  decidedBy?: string | null
  outcome?: AssessmentOutcome | null
  /** The reason the admin gave with the outcome. */
  outcomeReason?: string | null
  /**
   * The review the review screen reads: the onboarding request for the admission, the reassessment's own record
   * (the participant's data with the fresh check results) for a reassessment.
   */
  reviewId: string
  /** What it is compared with: the last decided assessment; absent on the admission. */
  baseline?: { kind: AssessmentKind; decidedAt: string } | null
  changes: AssessmentChange[]
  /** The overrides of earlier assessments on the checks this one ran. */
  overrides?: AssessmentOverride[]
  /** The sources that had not answered when it was decided, by name (GLEIF); absent when every check ran. */
  incompleteSources?: string[]
  /** How many of its checks ran. */
  progress: { done: number; total: number }
  infoRequest?: AssessmentInfoRequest | null
}

export type System = components['schemas']['SystemResp']

/**
 * Backend asks: the fields the admin systems list is designed with that `GET /v1/systems` does not send yet.
 *
 * @implNote only the mock fills them; the mock contract test names them as mock-only. Without them every system reads
 * as a participant's, the Type column falls back to the relationship type, and the kind cards count nothing.
 * @apiNote hand-written against TDR-CORE-0010's generated-types rule until the contract carries them; then `System` holds
 * them and this type goes.
 */
export interface SystemListAsks {
  /** Whether the association itself operates the system, rather than one of its participants. */
  operatedByAssociation?: boolean | null
  /** What the system is for in the network. The two kinds are the designer's working names, to be confirmed. */
  kind?: SystemKind | null
  /** When the system last fetched a token or changed; the participant detail's Activity column. */
  lastActivityAt?: string | null
}

export const SYSTEM_KINDS = ['CLIENT', 'GENERAL'] as const
/** A kind of system the systems list asks the backend for. */
export type SystemKind = (typeof SYSTEM_KINDS)[number]

/** One row of the register-wide admin systems listing, with the fields the list asks of the backend. */
export type SystemListItem = System & SystemListAsks
export type SystemDetails = components['schemas']['SystemDetailsResp']

/**
 * Backend asks: the admin users page lists every user of every participant, and no endpoint sends them yet. The
 * names follow the participant roles in the glossary and the account states the identity provider keeps.
 *
 * @implNote only the mock fills these types; the real seam answers the list read with `undefined` (no endpoint), and
 * the users page then keeps its "coming soon" card.
 * @apiNote hand-written against TDR-CORE-0010's generated-types rule until the contract carries a users read; then the
 * generated schema replaces them.
 */
export const USER_ROLES = ['PARTICIPANT_ADMIN', 'IT_RESPONSIBLE', 'SIGNATORY'] as const
export type UserRole = (typeof USER_ROLES)[number]

/**
 * Whether these roles give a participant admin's rights: the participant admin, and the signatory, who has the same
 * rights. Only the participant admin role counts for the last-admin rule.
 */
export function hasParticipantAdminRights(roles: readonly UserRole[]): boolean {
  return roles.includes('PARTICIPANT_ADMIN') || roles.includes('SIGNATORY')
}

/** An account's state: signs in, invited but never signed in, or switched off. */
export const USER_STATUSES = ['ACTIVE', 'INVITED', 'EXPIRED', 'INACTIVE'] as const
export type UserStatus = (typeof USER_STATUSES)[number]

/**
 * A row's state on the participant's own users page: an account's state, or an invitation that was revoked before it was
 * accepted. The admin portal's users list has no revoked invitations.
 */
export const PARTICIPANT_USER_STATUSES = ['ACTIVE', 'INVITED', 'EXPIRED', 'REVOKED', 'INACTIVE'] as const
export type ParticipantUserStatus = (typeof PARTICIPANT_USER_STATUSES)[number]

/** The sign-in methods besides the password that an admin can reset: authenticator app, passkeys, recovery codes. */
export const USER_CREDENTIALS = ['AUTHENTICATOR', 'PASSKEY', 'RECOVERY_CODES'] as const
export type UserCredential = (typeof USER_CREDENTIALS)[number]

/** One participant a user belongs to, and their roles there. */
export interface UserMembership {
  participantId: string
  participantName: string | null
  roles: UserRole[]
}

/** One row of the register-wide admin users listing (a backend ask, see {@link USER_ROLES}). */
export interface UserListItem {
  id: string
  /** Null while an invited user has not given a name yet. */
  fullName: string | null
  email: string
  status: UserStatus
  memberships: UserMembership[]
  lastSignInAt: string | null
  /** When the invitation went out, if they joined by invitation. */
  invitedAt: string | null
  /** The sign-in methods the user has set up besides a password. */
  credentials: UserCredential[]
  /** A forced password reset is waiting for the user to finish it. */
  passwordResetPending: boolean
  /** Signs in through an external identity provider, which manages the password. */
  externalLogin?: boolean
  /** Who sent the invitation, while the user is invited. */
  invitedByName?: string | null
  /** When the invitation link stops working, while the user is invited. */
  invitationExpiresAt?: string | null
}

/** A change to a user's account or membership in one participant. */
export interface ParticipantUserEvent {
  kind: 'ONBOARDED' | 'INVITED' | 'ACCEPTED' | 'ROLE_CHANGED' | 'INVITATION_RESENT' | 'DEACTIVATED' | 'REACTIVATED'
  at: string
  by: string | null
  role?: UserRole
  previousRole?: UserRole
}

/**
 * One person with access to the caller's own organisation, for the participant users page. A backend ask, like
 * {@link UserListItem}: no endpoint sends it yet. An invitation is a row too, with the invited name and role: open,
 * expired or revoked. An accepted one is simply the user.
 */
export interface ParticipantUser {
  id: string
  /** The name the user gave, or the name the invitation carried until they accept. */
  fullName: string
  email: string
  status: ParticipantUserStatus
  roles: UserRole[]
  /** When the user accepted the invitation; null while invited. */
  joinedAt: string | null
  /** When the invitation went out, if they joined by invitation. */
  invitedAt: string | null
  /**
   * When a participant admin switched the user's access to this participant off, and the reason they typed; set while
   * inactive. Only the last change shows: a reactivation clears them.
   */
  deactivatedAt: string | null
  deactivationReason: string | null
  /** Who deactivated the user, while inactive. */
  deactivatedBy?: string | null
  /**
   * The association deactivated the user, not a participant admin: they cannot be reactivated or get a password reset
   * here. The association's reason is never sent: `deactivationReason` is null then.
   */
  deactivatedByAssociation?: boolean
  /** When and by whom the user was last reactivated, while active again; a later deactivation clears them. */
  reactivatedAt?: string | null
  reactivatedBy?: string | null
  /** The reason the participant admin typed with that reactivation, if any: it is optional. */
  reactivationReason?: string | null
  invitedBy?: string
  /**
   * When a password reset was forced, while the user has not set a new password yet; null once they have. Not by whom:
   * that can be someone at another organisation, which a participant admin must not learn.
   */
  passwordResetAt?: string | null
  /** Signs in through an external identity provider, which manages the password. */
  externalLogin?: boolean
  /** When the invitation link stops working, or stopped, while the user has not accepted. */
  invitationExpiresAt?: string
  /** When and by whom the invitation was revoked, while revoked; inviting the person again clears them. */
  revokedAt?: string | null
  revokedBy?: string | null
}

/** The longest reason a participant admin can type when they deactivate or reactivate a user. */
export const DEACTIVATION_REASON_MAX_LENGTH = 200

/** What a participant admin can do from the Users page or their account menu. */
export type ParticipantUserChange =
  | { kind: 'changeRole'; roles: readonly UserRole[] }
  | { kind: 'deactivate'; reason: string }
  | { kind: 'reactivate'; reason?: string }
  | { kind: 'resendInvitation'; invite: ParticipantInvite }
  | { kind: 'revokeInvitation' }
  | { kind: 'passwordReset' }

/**
 * The users of one organisation as the caller may see them, and which of them is the caller. The server leaves out
 * inactive users and invitations for a caller who is not a participant admin.
 */
/** What a participant admin fills in to invite someone: their name, email address and one role. */
export interface ParticipantInvite {
  fullName: string
  email: string
  roles: readonly UserRole[]
}

export interface ParticipantUsers {
  viewerId: string
  users: ParticipantUser[]
}

export type AuditRecord = components['schemas']['AuditRecordResp']
/** One entry of a system's audit trail: an audit record plus the resolved name of whoever acted. */
export type SystemAuditEntry = components['schemas']['SystemAuditEntryResp']
export type AuditAction = components['schemas']['Action']

/**
 * The onboarding lifecycle's backend-owned global settings (GET
 * /v1/onboarding/settings, COMP-580): the single source of truth for policy
 * thresholds such as the Overdue marker's inactivity window, shared with the
 * (future) reminder-mail trigger so the two never disagree.
 */
export type OnboardingSettings = components['schemas']['OnboardingSettingsResp']
