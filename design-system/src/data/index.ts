import type {
  AdminOnboardingRequest,
  AdmissionSummary,
  CheckOverride,
  EnrichmentRun,
  Evaluation,
  Evidence,
  EvidenceUploadKind,
  BackgroundTask,
  ImportAccepted,
  Judgement,
  JudgementVerdict,
  OnboardingActivity,
  OnboardingNote,
  OnboardingRequest,
  OnboardingSettings,
  ParticipantActivityItem,
  ParticipantTermination,
  ParticipantDetailAsks,
  ParticipantAssessment,
  AssessmentInfoRequest,
  AssessmentOutcome,
  ParticipantProfile,
  ParticipantSummary,
  ParticipantListItem,
  RecentActivity,
  TermsAndConditions,
  System,
  SystemListItem,
  SystemDetails,
  SystemAuditEntry,
  UserCredential,
  UserListItem,
  ParticipantUsers,
  ParticipantInvite,
  ParticipantUserChange,
  ParticipantUserEvent,
} from './types'
import { mockOnboardingDataSource } from './mock'
import { createApiOnboardingDataSource, type ApiDataSourceOptions } from './api'
import { reauthenticateOnce } from '../auth/sessionRecovery'
import { dataSourceKind } from './dataSource'

export { dataSourceKind, isMockBuild, type DataSourceKind } from './dataSource'

/**
 * The single data-access seam (TDR-CORE-0010): every screen obtains API data through
 * this interface and nowhere else. Phase 1 binds the mock implementation;
 * Phase 3 swaps in an openapi-fetch client against the BFF /api/* proxy without
 * touching any screen. Operations and shapes are typed purely from the
 * generated OpenAPI contract.
 */

/** The countries with an intake provider; an association's own endpoints carry the per-country bodies. */
export type IntakeCountry = 'NL' | 'BE' | 'DE'

/** The countries with an intake provider, in display order. */
export const INTAKE_COUNTRIES: readonly IntakeCountry[] = ['NL', 'BE', 'DE']

/**
 * One choice of a closed-set intake field (COMP-809/810): `label` is what the
 * applicant reads, `value` is the bare string the intake body accepts back.
 * The two differ for DE's register courts (`{"value": "München", "label":
 * "Amtsgericht München"}`) — posting the label back is a defect, not a variant.
 * `code` is how the value is written inside a minted identifier, when it is:
 * the court's BRIS code in a German EUID (`D2601V` in `DED2601V.HRB12345`).
 */
export interface FieldOption {
  readonly value: string
  readonly label: string
  readonly code?: string
}

/**
 * The provider descriptor {@link lookupIntakeDescriptor} answers with: the
 * intake entry route plus the fixed option sets of that provider's intake
 * fields, keyed by the field's payload property name. A field with no fixed
 * option set (free text, or a country that offers none) is simply absent from
 * `fieldOptions`.
 */
export interface IntakeDescriptor {
  readonly entryUrl: string
  readonly fieldOptions: Readonly<Record<string, readonly FieldOption[]>>
}

export { ImportFileError, ImportValidationError, type ImportRowError } from './importErrors'

export interface OnboardingDataSource {
  listOnboardingRequests(): Promise<AdminOnboardingRequest[]>
  getOnboardingRequest(requestId: string): Promise<AdminOnboardingRequest | undefined>
  /**
   * The caller's OWN onboarding requests, owner-scoped through the token proxy
   * (GET /v1/onboarding-requests/mine, @RolesAllowed(requestor)). This is the
   * applicant surface — never the admin listing, which spans every requestor.
   */
  listMyOnboardingRequests(): Promise<OnboardingRequest[]>
  /**
   * One of the caller's own requests by id, owner-scoped through the token
   * proxy (GET /v1/onboarding-requests/{id}); undefined when unknown or not the
   * caller's (the backend refuses another owner's request with 404/403).
   */
  getMyOnboardingRequest(requestId: string): Promise<OnboardingRequest | undefined>
  /**
   * The intake entry route for a country, from the provider descriptor (D1/
   * COMP-285): GET /v1/onboarding/intake?country=<cc> (@PermitAll — anonymous,
   * the applicant has no account yet) → the provider's own frontend route (e.g.
   * `/register/nl`). Consumed as an opaque href; the caller never parses it.
   */
  lookupIntakeEntry(country: IntakeCountry): Promise<string>
  /**
   * The full provider descriptor for a country (D1/COMP-285, COMP-809/810): the
   * same GET /v1/onboarding/intake?country=<cc> as {@link lookupIntakeEntry},
   * but keeping `fieldOptions` — the closed option sets some of that provider's
   * intake fields resolve from at runtime instead of client-side (DE's 116
   * register courts), keyed by the field's payload property name. An option's
   * `label` may be decorated (`"Amtsgericht München"`); its `value` is the bare
   * string the intake body accepts back (`"München"`) — post the value, never
   * the label. A field absent from the map has no fixed option set at all.
   */
  lookupIntakeDescriptor(country: IntakeCountry): Promise<IntakeDescriptor>
  /**
   * The applicant edit route for a country, from the provider descriptor (D1/
   * COMP-285): GET /v1/onboarding/edit?country=<cc> (@RolesAllowed(requestor))
   * → the provider's own frontend edit route (e.g. `/my-requests/apply`).
   * Consumed as an opaque href; the caller attaches the request id as a query
   * and never reconstructs the path.
   */
  lookupEditRoute(country: IntakeCountry): Promise<string>
  /**
   * Applicant submit of the caller's own request (POST
   * /v1/onboarding-requests/{id}/submit, @RolesAllowed(requestor)); allowed ONLY
   * from Draft, moving it Draft->Submitted so it enters the review queue
   * (COMP-252). Any other state rejects (409). asr-service runs the submission
   * enrichment and the submitObs=BLOCKS gate here, so a request that is not yet
   * submittable is refused rather than queued.
   */
  submitMyOnboardingRequest(requestId: string): Promise<void>
  /**
   * Applicant resubmit of the caller's own request (POST
   * /v1/onboarding-requests/{id}/resubmit, @RolesAllowed(requestor)); allowed
   * ONLY from ChangesRequested, moving it back to UnderReview. Any other state
   * rejects (409) — from Submitted there is nothing to resubmit.
   */
  resubmitMyOnboardingRequest(requestId: string): Promise<void>
  /**
   * Applicant withdrawal of the caller's own request (POST
   * /v1/onboarding-requests/{id}/cancel, @RolesAllowed(requestor)); allowed
   * from Created, InProgress, SentBack or NeedsReview, moving it to the
   * terminal Cancelled state (COMP-411). Any other state rejects (409). The
   * admin is notified through the same audit trail every other transition
   * writes; a fresh application for the same identifier succeeds afterwards.
   */
  cancelMyOnboardingRequest(requestId: string): Promise<void>
  /**
   * The owner of an already-claimed account accepts a request filed against
   * their email (POST /v1/onboarding-requests/{id}/confirm-holder,
   * @RolesAllowed(requestor)): a request awaiting holder confirmation moves to
   * InProgress and the marker clears. A request that is not awaiting rejects
   * (409).
   */
  confirmHolderOnboardingRequest(requestId: string): Promise<void>
  /**
   * The owner of an already-claimed account refuses a request filed against
   * their email (POST /v1/onboarding-requests/{id}/decline-holder,
   * @RolesAllowed(requestor)): a request awaiting holder confirmation becomes
   * Cancelled, recorded as declined by the holder, and stays in the owner's
   * list. A request that is not awaiting rejects (409).
   */
  declineHolderOnboardingRequest(requestId: string): Promise<void>
  /**
   * Applicant upload of a verification document as evidence on one of the
   * caller's own identifiers (POST
   * /v1/onboarding-requests/{id}/identifiers/{identifierId}/evidence,
   * @RolesAllowed(requestor)); allowed only while the request is still editable
   * (Submitted | ChangesRequested). The volmacht/manual-review branch of the
   * wizard Step-2 verification (COMP-262). Returns the recorded evidence.
   * `kind` names what the document is; absent records a mandate. A register
   * extract is accepted only where the request's country admits one on that
   * identifier (the KBO number of a BE request), otherwise the upload is a 400.
   */
  uploadEvidenceDocument(
    requestId: string,
    identifierId: string,
    file: File,
    kind?: EvidenceUploadKind,
  ): Promise<Evidence>
  /**
   * The full text of the current Terms & Conditions version as a PDF blob
   * (COMP-314). Resolves the active version (GET /v1/terms-and-conditions/current)
   * to its backing document id, then downloads that PDF (GET /v1/documents/{id});
   * both are readable by any authenticated user. The applicant reads it before
   * ticking accept in the wizard. Throws when no version is current or the
   * download fails, so the caller can say so rather than open a blank tab.
   */
  getCurrentTermsDocument(locale?: string): Promise<Blob>
  /**
   * The current Terms & Conditions version's own metadata (COMP-429) — chiefly
   * its version string, for display alongside the PDF body in the wizard's
   * terms modal. Same GET /v1/terms-and-conditions/current as
   * {@link getCurrentTermsDocument} uses internally; call this instead when
   * only the metadata (not the PDF bytes) is needed.
   */
  getCurrentTerms(locale?: string): Promise<TermsAndConditions>
  /**
   * Downloads a document by id (COMP-314). Readable by any authenticated
   * user. The returned blob's `type` reflects the document's real, stored
   * content type — it is not forced to `application/pdf` — so callers such
   * as the preview modal (COMP-428) can tell a previewable PDF from
   * anything else that must degrade to a plain download.
   */
  downloadDocument(id: string): Promise<Blob>
  /** Admin T&C management (COMP-314). */
  listTermsAndConditions(): Promise<TermsAndConditions[]>
  createTermsAndConditions(version: string, locale: string, file: File): Promise<TermsAndConditions>
  updateTermsAndConditions(id: string, version: string): Promise<TermsAndConditions>
  setCurrentTermsAndConditions(id: string): Promise<void>
  /** Live evaluation checklist + rollup for the request (admin read). */
  getEvaluation(requestId: string): Promise<Evaluation | undefined>
  /**
   * Admin verification of a legal entity identifier (POST
   * /v1/onboarding-requests/{requestId}/identifiers/{identifierId}/verify,
   * @RolesAllowed(association-admin), COMP-420); writes the identifier's
   * validationStatus to Verified, attributed to the acting admin. This is the
   * write the Decision panel's identifier-criterion Yes answer fires — the
   * only GUI path that can satisfy the `identifier.verified` check, since
   * there is no applicant-side equivalent.
   */
  verifyIdentifier(requestId: string, identifierId: string, reason: string): Promise<void>
  /**
   * Admin rejection of a legal entity identifier (POST
   * /v1/onboarding-requests/{requestId}/identifiers/{identifierId}/reject,
   * @RolesAllowed(association-admin), COMP-420); writes the identifier's
   * validationStatus to Rejected. Fired by the Decision panel's
   * identifier-criterion No answer, and by reverting an earlier Yes back to
   * unanswered — either way the identifier stays unvalidated.
   */
  rejectIdentifier(requestId: string, identifierId: string, reason: string): Promise<void>
  /**
   * The admin's Yes answer to one acceptance decision (POST
   * /v1/onboarding-requests/{requestId}/decisions/{decisionId}/verify,
   * @RolesAllowed(association-admin), COMP-896); writes the decision
   * attribute's validationStatus to Verified. Revisable: answering again
   * overwrites the answer standing, and re-affirming it changes nothing, so
   * the panel may fire this for a decision it has already answered Yes.
   * Every answer needs a non-blank `reason`, or is refused with a
   * ValidationError. A Yes against the decision's advice (its
   * `suggestedRollup` is not GREEN) is an override, and a Yes over a check
   * the country's override ceiling does not admit is refused with a
   * ConflictError, reason or not.
   */
  verifyDecision(requestId: string, decisionId: string, reason: string): Promise<void>
  /**
   * The No counterpart to {@link verifyDecision} (COMP-896); equally
   * revisable and equally needing a non-blank `reason`. A No against a GREEN
   * advice is an override; the ceiling does not bound a No.
   */
  rejectDecision(requestId: string, decisionId: string, reason: string): Promise<void>
  /**
   * Takes a standing Yes back, so the decision is Pending again, with the judgements on its checks: the administrator
   * clicked Accept again on a done step to change her answer. No endpoint yet (backend ask: reopen a decision); the
   * service says it is not available.
   */
  reopenDecision(requestId: string, decisionId: string): Promise<void>
  /**
   * Admin verdict on a single evidence item (POST
   * /v1/onboarding-requests/{requestId}/evidence/{evidenceId}/approve,
   * @RolesAllowed(association-admin), COMP-524); legal only from Pending,
   * moving that one row to Approved. Distinct from {@link verifyIdentifier}:
   * this judges one piece of evidence, not the identifier attribute as a
   * whole (see COMP-419's Yes/No criteria, which stay a separate concept).
   */
  approveEvidence(requestId: string, evidenceId: string, reason: string): Promise<void>
  /** The evidence-item counterpart to {@link rejectIdentifier} (COMP-524); legal only from Pending. */
  rejectEvidence(requestId: string, evidenceId: string, reason: string): Promise<void>
  /**
   * Admin verdict that a once-approved evidence item no longer holds (COMP-524); legal only from Approved, moving
   * that row to Expired. No lifecycle edge leaves Expired — a superseding upload is COMP-528's concern, not this
   * one's.
   */
  expireEvidence(requestId: string, evidenceId: string, reason: string): Promise<void>
  /**
   * Records an admin judgement on a check the register cannot decide itself
   * (POST /v1/onboarding-requests/{requestId}/checks/{checkId}/judgement,
   * @RolesAllowed(association-admin)); a mandatory rationale, an optional
   * `examinedEvidenceId`, and the resulting outcome moves off
   * `AWAITING_JUDGEMENT`. Refuses with a `ConflictError` while a live
   * judgement already stands for that check on this request — call
   * {@link expireJudgement} first.
   */
  recordJudgement(
    requestId: string,
    checkId: string,
    verdict: JudgementVerdict,
    rationale: string,
    examinedEvidenceId?: string,
  ): Promise<Judgement>
  /**
   * Expires the standing live judgement on a check (COMP-1150's
   * expire-then-record rule), clearing the way for {@link recordJudgement}
   * to record a new one.
   */
  expireJudgement(requestId: string, checkId: string, reason: string): Promise<void>
  /**
   * An administrator's own upload to the request's file. No endpoint yet: the mock records it as a
   * `ByAdmin` document on the request's first identifier; the service answers that it is not available.
   */
  uploadAdminDocument(requestId: string, file: File): Promise<Evidence>
  /**
   * The documents an administrator linked as evidence to a review answer, by the answer's subject (a check id, or
   * `step-<n>`). No endpoint yet: the mock keeps them; the service has none and reads back nothing.
   */
  listReviewDocumentLinks(requestId: string): Promise<Record<string, string[]>>
  /** Links documents to a review answer's subject; see {@link listReviewDocumentLinks}. Mock only for now. */
  linkReviewDocuments(requestId: string, subject: string, evidenceIds: readonly string[]): Promise<void>
  /**
   * Runs a fresh Enrichment Run against the request now (POST
   * /v1/onboarding-requests/{requestId}/enrich, @RolesAllowed(association-admin),
   * COMP-422); synchronous — resolves once the run (and every enricher in it)
   * has finished. The request-detail screen fires this once on mount so the
   * stoplights reflect current register data rather than the stale
   * submit-time result, then re-reads the evaluation. No status guard: legal
   * on a request in any status.
   */
  enrichNow(requestId: string): Promise<void>
  /**
   * The latest Enrichment Run report for the request (GET
   * /v1/onboarding-requests/{requestId}/enrichment-run,
   * @RolesAllowed(association-admin)): SUCCEEDED, FAILED or CONFLICT with its
   * failureReason, every blocked identifier write, and when it ran.
   * Undefined while the request has never been enriched (404).
   */
  getLatestEnrichmentRun(requestId: string): Promise<EnrichmentRun | undefined>
  /**
   * A request's free-text admin notes, newest first (GET
   * /v1/onboarding-requests/{requestId}/notes,
   * @RolesAllowed(association-admin), COMP-423). `[]` when none.
   */
  listNotes(requestId: string): Promise<OnboardingNote[]>
  /**
   * Records a new free-text admin note on the request (POST
   * /v1/onboarding-requests/{requestId}/notes,
   * @RolesAllowed(association-admin), COMP-423), attributed to the acting
   * admin. Distinct from {@link approve}/{@link reject}/{@link sendBack}'s
   * own reason: adding a note never changes status.
   */
  addNote(requestId: string, text: string): Promise<OnboardingNote>
  /**
   * A request's activity feed, newest first (GET
   * /v1/onboarding-requests/{requestId}/activity,
   * @RolesAllowed(association-admin), COMP-424): every recorded event —
   * status transitions, flag/unflag, a reminder sent, and notes added — read
   * from the audit trail and the notes table, never derived from the
   * request's current status. `[]` when only the intake record exists.
   */
  listActivity(requestId: string): Promise<OnboardingActivity[]>
  /**
   * The admin dashboard's cross-request recent-activity feed, newest first
   * (GET /v1/onboarding-requests/activity, @RolesAllowed(association-admin),
   * COMP-431): the same recorded-event vocabulary as {@link listActivity},
   * never values derived from a request's current status. `[]` when the
   * register is empty.
   */
  listRecentActivity(limit: number): Promise<RecentActivity[]>
  /**
   * Bulk .xlsx upload (POST /v1/onboarding-requests/import). Rows that fail their checks reject at once
   * (throws Import*Error, nothing persisted); rows that pass are committed all-or-nothing by a Background
   * Task (TDR-CORE-0085), which this resolves with as soon as it is accepted. Follow it with
   * {@link listBackgroundTasks}.
   */
  importOnboardingRequests(file: File): Promise<ImportAccepted>
  /**
   * The Background Tasks the caller started, newest first (GET /v1/background-tasks,
   * @RolesAllowed(association-admin)). A task's outcome key selects its translated message.
   */
  listBackgroundTasks(): Promise<BackgroundTask[]>
  /**
   * The bulk-import template workbook (GET /v1/onboarding-requests/import/template,
   * @RolesAllowed(admin)). asr-service generates it from the same column
   * definition its parser reads, so the file can never drift
   * from what an upload must contain. Returns the raw .xlsx bytes for the caller
   * to save.
   */
  downloadImportTemplate(): Promise<Blob>
  /**
   * Lifecycle transitions (admin); each rejects on an illegal transition. Approving admits the
   * applicant; the summary names the participant and every superseded rival. Approve and reject
   * demand a non-empty reason; send-back takes an optional note.
   *
   * `overrides` carries the admin's per-check waivers (COMP-913). Approval is refused while any
   * standing block goes un-overridden, so the panel must supply one entry per check the
   * evaluation reports as `overridableAtApproval` — omitting them is what a 409 names.
   */
  approve(requestId: string, reason: string, overrides?: CheckOverride[]): Promise<AdmissionSummary>
  reject(requestId: string, note: string): Promise<void>
  sendBack(requestId: string, note?: string): Promise<void>
  /**
   * The admin's soft reject (POST /v1/onboarding-requests/{id}/archive,
   * @RolesAllowed(association-admin), COMP-572): NeedsReview -> Archived, and
   * refused (409) from any other status, exactly like {@link reject} beside it.
   * `Archived` says this applicant will not onboard now but may re-apply;
   * `Declined` says they are not acceptable. It is an end-state, so there is no
   * unarchive verb. The applicant has no equivalent — their own withdrawal verb
   * is cancel (COMP-411).
   */
  archive(requestId: string): Promise<void>
  /**
   * Permanent admin delete of an archived request (DELETE
   * /v1/onboarding-requests/{id}, @RolesAllowed(association-admin), COMP-412);
   * the only irreversible verb. Refused (409) on anything but a request whose
   * status is `Archived`; every later read of that id 404s.
   */
  deleteRequest(requestId: string): Promise<void>
  /**
   * Admin flag of a request for attention (POST
   * /v1/onboarding-requests/{id}/flag, @RolesAllowed(association-admin),
   * COMP-413); legal on any status and never touches it. The reason is
   * mandatory and shown in every admin's tooltip; refused (409) when the
   * request is already flagged. Visible to every admin, alongside the Overdue
   * marker.
   */
  flag(requestId: string, reason: string): Promise<void>
  /**
   * Admin unflag of a request (POST /v1/onboarding-requests/{id}/unflag,
   * @RolesAllowed(association-admin), COMP-413); clears the flagged marker.
   * Refused (409) when the request is not currently flagged.
   */
  unflag(requestId: string): Promise<void>
  /**
   * Admin reminder mail about a stalled request (POST
   * /v1/onboarding-requests/{id}/remind, @RolesAllowed(association-admin),
   * COMP-415); legal only while the request is still live (not terminal, not
   * archived) and refused (409) otherwise. Stamps lastReminderAt/
   * lastReminderBy without touching status. Offered from both the row action
   * menu and a bulk selection; a bulk send calls this once per selected row and
   * the caller aggregates the per-row outcome.
   */
  sendReminder(requestId: string): Promise<void>
  /**
   * The caller's own participants (GET /v1/participants/mine, COMP-397/COMP-600); enough to
   * pick one for {@link getParticipantProfile}. A caller holding exactly one
   * auto-selects it (the participant store) — the selector never renders for
   * that caller.
   */
  listMyParticipants(): Promise<ParticipantSummary[]>
  /**
   * Every non-deleted participant across the register, oldest `createdAt`
   * first (GET /v1/participants, @RolesAllowed(association-admin), COMP-598).
   * Unbounded — no paging, no query params. This is the ADMIN back-office
   * listing and is deliberately NOT {@link listMyParticipants}: that stays
   * pointed at the caller's own participants (`/v1/participants/mine`) for
   * the nav bypass and the participant-space router guard.
   */
  listAllParticipants(): Promise<ParticipantListItem[]>
  /**
   * One of the caller's own-organization profiles by id (GET
   * /v1/participants/{participantId}, COMP-397); undefined when the id is
   * unknown OR belongs to a participant the caller does not hold —
   * OwnParticipantGuard answers both 404 and 403 the same way, so both surface
   * as undefined rather than leaking existence (same convention as
   * getMyOnboardingRequest).
   */
  getParticipantProfile(participantId: string): Promise<ParticipantProfile | undefined>
  /**
   * ANY participant's profile by id, for the admin detail screen (GET
   * /v1/participants/{participantId}, COMP-939) — the same endpoint as
   * {@link getParticipantProfile}, whose OpenAPI description names both the
   * participant's owner and an association administrator as authorised
   * readers. Deliberately a separate method rather than a reused call:
   * {@link getParticipantProfile}'s contract is "the caller's OWN profile",
   * and collapsing the two here would make an admin's reach silently ride on
   * a doc comment that says the opposite. Undefined when the id is unknown;
   * an unauthorised caller never reaches the admin screen that calls this
   * (guarded by `admin-participants`'s association-admin check upstream).
   */
  getParticipantProfileForAdmin(participantId: string): Promise<ParticipantProfile | undefined>
  /**
   * Admin suspension of a participant (POST
   * /v1/participants/{participantId}/suspend, @RolesAllowed(association-admin),
   * COMP-937); legal only from Active. Cascades to the participant's connected
   * systems — the consequence the confirmation modal must name before this
   * fires. `reason` is required (COMP-975) and is written to the audit record.
   */
  suspendParticipant(participantId: string, reason: string): Promise<void>
  /**
   * Admin reactivation of a suspended participant (POST
   * /v1/participants/{participantId}/reactivate,
   * @RolesAllowed(association-admin), COMP-938); legal only from Suspended.
   * Unlike {@link suspendParticipant}, this does NOT reactivate connected
   * systems — those stay however the suspend cascade left them. `reason` and
   * `motivation` are both required (COMP-975) and are written to the audit
   * record.
   */
  reactivateParticipant(participantId: string, reason: string, motivation: string): Promise<void>
  /**
   * Backend ask: an admin terminates an Active or Suspended participant, now (`effectiveAt` null) or on a date
   * up to one year ahead.
   * `reason` is required. No endpoint yet: the API source rejects it.
   */
  terminateParticipant(participantId: string, reason: string, effectiveAt: string | null): Promise<void>
  /** Backend ask: cancels a scheduled termination before it takes effect. */
  cancelParticipantTermination(participantId: string): Promise<void>
  /** Backend ask: every scheduled or final termination. The API source has none yet: `[]`. */
  listParticipantTerminations(): Promise<ParticipantTermination[]>
  /**
   * A participant's activity feed, newest first (GET
   * /v1/participants/{participantId}/activities,
   * @RolesAllowed(association-admin), COMP-977): every recorded
   * suspend/reactivate of the participant itself and suspend/unsuspend of a
   * connected system, read from the audit trail. Drives the Suspended-banner
   * facts card (COMP-978), which reads the newest `suspended` entry for its
   * reason/effective date/actor.
   */
  listParticipantActivity(participantId: string): Promise<ParticipantActivityItem[]>
  /**
   * One of the caller's own systems by id, including credentials (GET
   * /v1/systems/{id}); undefined when the id is unknown OR belongs to a
   * participant the caller does not hold (404/403).
   */
  getMySystemDetails(systemId: string): Promise<SystemDetails | undefined>
  /**
   * Updates the name and note of one of the caller's own systems (PUT
   * /v1/systems/{id}). `note` (COMP-986) is optional; omit or pass undefined
   * to clear it.
   */
  updateMySystem(systemId: string, name: string, note?: string): Promise<System>
  /**
   * Archives one of the caller's own systems (DELETE /v1/systems/{id}). The
   * required `reason` is sent as the request body and recorded in the audit
   * trail; the audit record's createdAt is the effective date.
   */
  archiveMySystem(systemId: string, reason: string): Promise<void>
  /**
   * Suspends (disables) one of the caller's own systems (POST
   * /v1/systems/{id}/suspend). The required `reason` is sent as the request
   * body and recorded in the audit trail; the audit record's createdAt is the
   * effective date.
   */
  suspendMySystem(systemId: string, reason: string): Promise<void>
  /**
   * Unsuspends (enables) one of the caller's own systems (POST
   * /v1/systems/{id}/unsuspend). The required `reason` is sent as the request
   * body and recorded on the audit record.
   */
  unsuspendMySystem(systemId: string, reason: string): Promise<void>
  /**
   * Creates a new system for one of the caller's own participants (POST
   * /v1/systems). `note` (COMP-986) is optional.
   */
  createMySystem(participantId: string, name: string, note?: string): Promise<System>
  /**
   * Every system operated by one of the caller's own participants (GET
   * /v1/systems?participantId={id}, COMP-481), without credentials — the
   * dedicated collection read the systems list screen now uses instead of
   * fetching the whole participant profile just to reach
   * `linkedSystems.m2mClients`. Undefined when the participant id is unknown
   * OR belongs to a participant the caller does not hold (404/403), same
   * convention as {@link getParticipantProfile}.
   */
  listMySystems(participantId: string): Promise<System[] | undefined>
  /**
   * Every system of every participant, without credentials (GET /v1/systems
   * with no participantId, association-admin only). Each carries its
   * relationship type and validity; the ADMIN back-office listing, never
   * scoped to the caller.
   */
  listAllSystems(): Promise<SystemListItem[]>
  /**
   * One of the caller's own systems' audit trail by id (GET
   * /v1/systems/{id}/audit-trail); empty when unknown OR belongs to a
   * participant the caller does not hold (404/403).
   */
  getSystemAuditTrail(systemId: string): Promise<SystemAuditEntry[]>
  /**
   * Every user of every participant, for the admin users page. A backend ask: no endpoint sends users yet, so the
   * real seam answers `undefined` without a request, and only the mock lists users.
   */
  listAllUsers(): Promise<UserListItem[] | undefined>
  /**
   * The users of one of the caller's own organisations, for the participant users page: active users for everyone,
   * plus inactive users and open invitations for a participant admin. A backend ask: the real seam answers `undefined`
   * without a request, and only the mock lists them.
   */
  listMyParticipantUsers(participantId: string): Promise<ParticipantUsers | undefined>
  /**
   * Invites someone to one of the caller's own organisations, as a participant admin: an email goes out in the
   * sender's language, and the invitation shows on the users page until it is accepted. A backend ask; the real seam
   * refuses.
   */
  inviteParticipantUser(participantId: string, invite: ParticipantInvite): Promise<void>
  /**
   * Changes a user of the caller's organisation as a participant admin. The caller can change their own role,
   * and resending an invitation replaces its details. A backend ask; the real seam refuses.
   */
  changeParticipantUser(participantId: string, userId: string, change: ParticipantUserChange): Promise<void>
  /**
   * Forces a password reset on one user's account: their sessions end, and they cannot sign in until they
   * set a new password through the emailed link. A backend ask; the real seam refuses.
   */
  forceUserPasswordReset(userId: string): Promise<void>
  /**
   * Removes the chosen sign-in methods from one user's account; the user sets them up again at the next
   * sign-in. A backend ask; the real seam refuses.
   */
  resetUserCredentials(userId: string, credentials: readonly UserCredential[]): Promise<void>
  /**
   * Ends one user's access to one participant; other participants they belong to keep it. A backend ask; the real
   * seam refuses.
   */
  revokeUserAccess(userId: string, participantId: string, reason: string): Promise<void>
  /** Sends an invited user a new invitation; the old link stops working. A backend ask; the real seam refuses. */
  resendUserInvitation(userId: string): Promise<void>
  /**
   * What the admin participant detail shows that the profile read does not send (trade name, document context, the
   * last review). A backend ask: the real seam answers `undefined` without a request.
   */
  getParticipantDetailAsks(participantId: string): Promise<ParticipantDetailAsks | undefined>
  /** Activity for one account within the participant, newest first. The real seam returns empty until an endpoint exists. */
  listParticipantUserActivity(participantId: string, userId: string): Promise<ParticipantUserEvent[]>
  /**
   * Fetches the participant's register extract again, as the review's "Fetch again" does for a request. A backend
   * ask; the real seam refuses.
   */
  refetchParticipantRegister(participantId: string): Promise<void>
  /**
   * The participant's assessments, newest first: its reassessments, then its admission. A backend ask; the real seam
   * answers none.
   */
  listParticipantAssessments(participantId: string): Promise<ParticipantAssessment[]>
  /** One assessment; undefined when unknown. Reading a running one reports how far its checks got. A backend ask. */
  getParticipantAssessment(assessmentId: string): Promise<ParticipantAssessment | undefined>
  /**
   * Starts a reassessment of an Active or Suspended participant: fetches its external data again and reruns the
   * country's checks, without the admission-only ones. A backend ask; the real seam refuses.
   */
  startReassessment(participantId: string): Promise<ParticipantAssessment>
  /** Runs the checks an interrupted reassessment did not get to. A backend ask; the real seam refuses. */
  resumeReassessment(assessmentId: string): Promise<void>
  /** Asks the participant for information on a reassessment, with the admin's message, and a document if needed. A backend ask. */
  requestAssessmentInformation(assessmentId: string, message: string, needsDocument: boolean): Promise<void>
  /**
   * The information an admin asks of the caller's own participant and that is not answered yet; undefined when none.
   * A backend ask; the real seam answers none.
   */
  getMyInformationRequest(participantId: string): Promise<AssessmentInfoRequest | undefined>
  /** Answers it, with the document asked for and what kind of document it is. A backend ask; the real seam refuses. */
  answerMyInformationRequest(participantId: string, text: string, document?: { file: File; kind: string }): Promise<void>
  /**
   * Closes a reassessment with its outcome. Suspend, reactivate and terminate run through their own calls first;
   * this only records the outcome on the assessment. A backend ask; the real seam refuses.
   */
  closeReassessment(assessmentId: string, outcome: AssessmentOutcome, reason: string): Promise<void>
  /**
   * The onboarding lifecycle's backend-owned global settings (GET
   * /v1/onboarding/settings, @RolesAllowed(association-admin), COMP-580):
   * the single source of truth for policy thresholds such as the Overdue
   * marker's inactivity window. The admin queue GUI reads this instead of
   * hardcoding the threshold, so it always agrees with the (future,
   * COMP-415) reminder-mail trigger, which reads the same backend config.
   */
  getOnboardingSettings(): Promise<OnboardingSettings>
}

/** How every BFF call reacts to a lost session: one full-page re-login back to where the user was. */
export const bffSession: ApiDataSourceOptions = {
  onSessionExpired: () =>
    reauthenticateOnce(window.location.pathname + window.location.search + window.location.hash),
}

/** The active seam implementation, fixed at build time. */
export const onboardingDataSource: OnboardingDataSource =
  dataSourceKind(import.meta.env) === 'mock' ? mockOnboardingDataSource : createApiOnboardingDataSource(bffSession)

export {
  ApiError,
  ConflictError,
  ForbiddenError,
  NamedProblemError,
  SessionExpiredError,
  UpstreamTimeoutError,
  ValidationError,
  createBffClient,
  createProblemMapper,
} from './api'
export type { ApiDataSourceOptions, ProblemMapper, SubmitBlocker } from './api'

export type {
  NameResolution,
  OnboardingRequest,
  AdminOnboardingRequest,
  OnboardingStatus,
  Identifier,
  Evidence,
  EvidenceUploadKind,
  ImportAccepted,
  ImportSucceeded,
  BackgroundTask,
  TaskOutcome,
  RowWarning,
  Evaluation,
  EnrichmentRun,
  OutcomeChange,
  OnboardingNote,
  OnboardingActivity,
  RecentActivity,
  CheckResult,
  AttestationRead,
  CheckOverride,
  AttributeRequirement,
  Rollup,
  Judgement,
  JudgementVerdict,
  TermsAndConditions,
  AdmissionSummary,
  SupersededRequest,
  ParticipantProfile,
  ParticipantSummary,
  ParticipantListItem,
  ParticipantListAsks,
  ParticipantActivity,
  ParticipantActivityAsks,
  ParticipantActivityItem,
  ProfileFieldChange,
  ParticipantDetailAsks,
  OnboardingRequestAsks,
  EarlierTermination,
  ProvedDetail,
  ParticipantIdentifier,
  ParticipantTermsAndConditions,
  ParticipantContact,
  LinkedSystems,
  AttributeValidationStatus,
  ParticipantStatus,
  ParticipantTermination,
  ParticipantShownStatus,
  AssessmentKind,
  AssessmentState,
  AssessmentOutcome,
  AssessmentChange,
  AssessmentOverride,
  AssessmentInfoRequest,
  ParticipantAssessment,
  System,
  SystemListItem,
  SystemListAsks,
  SystemKind,
  SystemDetails,
  AuditRecord,
  SystemAuditEntry,
  OnboardingSettings,
  UserRole,
  ParticipantUserEvent,
  UserStatus,
  ParticipantUserStatus,
  UserCredential,
  UserMembership,
  UserListItem,
  ParticipantUser,
  ParticipantUsers,
  ParticipantInvite,
  ParticipantUserChange,
} from './types'
export { DEACTIVATION_REASON_MAX_LENGTH, hasParticipantAdminRights, PARTICIPANT_USER_STATUSES, SYSTEM_KINDS, USER_CREDENTIALS, USER_ROLES, USER_STATUSES } from './types'
