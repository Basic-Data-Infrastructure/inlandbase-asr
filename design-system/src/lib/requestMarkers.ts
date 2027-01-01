import type { AdminOnboardingRequest, OnboardingRequest, OnboardingStatus } from '../data'

import { canArchive } from './onboardingLifecycle'

/**
 * Whether each status is open or closed. DELTA-2026086 §3: Overdue is "only
 * on live requests — never on closed, cancelled or archived ones". Since
 * COMP-572 `Archived` is one of the closed statuses rather than a marker
 * beside them, so this map alone answers that question and no caller needs a
 * second archiving check of its own.
 *
 * Typed `Record<OnboardingStatus, ...>` rather than a plain closed-statuses
 * array (COMP-579): a status added to or removed from the backend's `Status`
 * union — and so from the generated `OnboardingStatus` — fails this file's
 * typecheck until this map is updated, naming the missing member in the
 * compiler error. A plain array would instead default a forgotten new status
 * to "open" in silence, exactly the FE/BE vocabulary drift this ticket makes
 * build-breaking. See `requestQueue.ts`'s `STATUS_META` for the same
 * treatment, applied first.
 */
const STATUS_OPENNESS: Record<OnboardingStatus, 'open' | 'closed'> = {
  Created: 'open',
  InProgress: 'open',
  SentBack: 'open',
  NeedsReview: 'open',
  Approved: 'closed',
  Declined: 'closed',
  Cancelled: 'closed',
  Archived: 'closed',
}

const CLOSED_STATUSES: readonly OnboardingStatus[] = (
  Object.entries(STATUS_OPENNESS) as [OnboardingStatus, 'open' | 'closed'][]
)
  .filter(([, openness]) => openness === 'closed')
  .map(([status]) => status)

/** Whether `request`'s status is still open — the precondition every marker predicate here checks first. */
export function isOpenStatus(request: OnboardingRequest): boolean {
  return request.status !== undefined && !CLOSED_STATUSES.includes(request.status)
}

const DAY_MS = 24 * 60 * 60 * 1000

/** The instant work started waiting, shared by the Overdue marker and dashboard ordering. */
export function requestWaitingSince(request: OnboardingRequest): string | undefined {
  return request.updatedAt ?? request.submittedAt ?? request.createdAt
}

/**
 * The GUI-computed Overdue marker (DELTA-2026086 §3, §6): a live request
 * whose last activity is older than a flat threshold for every status (the
 * M1 status guide's flat threshold wins over the proposal's per-status idea,
 * which is explicitly deferred). Nothing is persisted — this recomputes on
 * every read and clears itself the moment `updatedAt` moves.
 *
 * Ages against `updatedAt ?? submittedAt ?? createdAt`, in that order: a
 * request that has had any activity ages against that activity; a request
 * that was submitted but never touched since ages against the submission;
 * a `Created` request — never submitted, never touched — ages against its
 * own creation, which is exactly the case COMP-414 adds `createdAt` for.
 *
 * `thresholdDays` is no longer a frontend constant (COMP-580): it comes from
 * the backend-owned `GET /v1/onboarding/settings`, the single source of
 * truth also read by the (future) reminder-mail trigger, so the two never
 * disagree. Callers get it from {@link useSettingsStore}.
 */
export function isOverdue(request: OnboardingRequest, now: Date, thresholdDays: number): boolean {
  if (!isOpenStatus(request)) {
    return false
  }
  const last = requestWaitingSince(request)
  if (last === undefined) {
    return false
  }
  return now.getTime() - new Date(last).getTime() > thresholdDays * DAY_MS
}

/**
 * The GUI-computed New marker (COMP-526): a `Created` request nobody has
 * acted on yet — never touched (`updatedAt` unset), never flagged, never
 * reminded. Unlike {@link isOverdue}, flagging and sending a reminder do NOT
 * stamp `updatedAt` (see `OnboardingRequest#flag`/`#remind` on the backend),
 * so both are checked explicitly here rather than folded into the same
 * "any activity" reading `isOverdue` uses. Nothing is persisted: this
 * recomputes on every read and clears the moment any of those three fields
 * is set. Restricted to `Created` by construction — submitting a request
 * moves it off `Created`, so a non-`Created` status already means "acted on".
 */
export function isNew(request: AdminOnboardingRequest): boolean {
  return (
    request.status === 'Created' &&
    (request.updatedAt === undefined || request.updatedAt === null) &&
    !isFlagged(request) &&
    (request.lastReminderAt === undefined || request.lastReminderAt === null)
  )
}

/**
 * The persisted Flagged marker (COMP-413): an admin's own act, read straight
 * off `flaggedAt`. Unlike {@link isOverdue} this is not GUI-computed and
 * carries no liveness precondition — the backend allows flag/unflag on any
 * status (open or terminal), so the marker coexists with a closed request the
 * same way it coexists with Overdue on a live one.
 */
export function isFlagged(request: AdminOnboardingRequest): boolean {
  return request.flaggedAt !== undefined && request.flaggedAt !== null
}

/**
 * Whether a reminder is worth sending (COMP-415): an open status, nothing
 * more. Since COMP-572 archiving is a closed status rather than a marker, so
 * the second half this predicate used to carry — "and not archived" — is
 * already inside {@link isOpenStatus}.
 *
 * This is now the exact frontend twin of the backend's
 * `OnboardingRequest#isLive()`. Kept as its own name rather than folded into
 * `isOpenStatus` at the call sites, because the callers ask an eligibility
 * question and a later rule could narrow it again.
 */
export function isReminderEligible(request: OnboardingRequest): boolean {
  return isOpenStatus(request)
}

/**
 * COMP-417/COMP-572: the row-menu/bulk legality guards, mirroring the
 * backend's own — `OnboardingLifecycle.statesAllowing(sendBack)` and
 * `statesAllowing(archive)` are both exactly `NeedsReview`, and delete is
 * legal only once the status is `Archived`.
 */
export function isSendBackEligible(request: Pick<OnboardingRequest, 'status' | 'identifiers'>): boolean {
  return request.status === 'NeedsReview' && !hasRejectedIdentifier(request)
}

/**
 * Whether any of the request's identifiers is rejected. Such a request cannot be sent back: the applicant cannot edit
 * an identifier after submission (TDR-CORE-0071), so Decline is the path. The service refuses the send-back on the same
 * rule.
 */
export function hasRejectedIdentifier(request: Pick<OnboardingRequest, 'identifiers'>): boolean {
  return (request.identifiers ?? []).some((identifier) => identifier.validationStatus === 'Rejected')
}

/**
 * Whether `request`'s status legally allows Archive (COMP-572, widened by COMP-684 from `NeedsReview` alone to every
 * open state). Derived from {@link canArchive} — the single, backend-derived edge table (COMP-775) — rather than
 * hand-restated here, so this can never again fall out of step with what the backend actually allows.
 */
export function isArchivable(request: OnboardingRequest): boolean {
  return canArchive(request.status)
}

/**
 * Delete is legal only once the status is `Archived` (backend guard). Not
 * "any closed status": an Approved request admitted a Participant and a
 * Declined one is the record a later re-application's warning reads, so
 * neither may be erased in a single step.
 */
export function isDeletable(request: OnboardingRequest): boolean {
  return request.status === 'Archived'
}
