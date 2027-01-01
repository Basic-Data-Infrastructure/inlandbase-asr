import type { AdminOnboardingRequest, OnboardingStatus } from '../data'
import { presentationFor, type PresentationTone } from './presentationFor'
import { isOverdue } from './requestMarkers'

/**
 * Admin queue tab semantics, DELTA-2026086 §5: four saved views over the
 * statuses, and every request lands in exactly one — the tab counts must sum
 * to the whole register. This supersedes the old
 * OPEN_STATUSES/NEEDS_REVIEW_STATUSES/visibleInQueue (7-day approved-TTL)
 * shape and DESIGN-FEEDBACK.md §2's Open/Needs-review pair.
 */
export const TAB_KEYS = ['needsAction', 'open', 'recentlyClosed', 'archived'] as const
export type TabKey = (typeof TAB_KEYS)[number]

/**
 * Semantic tone for a status — never a Tailwind class. Re-exported from
 * {@link PresentationTone} (COMP-777): the tone vocabulary now lives in one
 * place, `lib/presentationFor.ts`, alongside every other status-keyed
 * presentation concern. Each consuming component (StatusChip,
 * …) still keeps its own tone-to-class map, so the same tone can render as
 * different classes in different places.
 */
export type StatusTone = PresentationTone

/**
 * The single source of truth for every status the admin queue UI's own DOMAIN
 * classification reads: the Status guide side panel and this file's own
 * TERMINAL_STATUSES/OPEN_TAB_STATUSES/PENDING_DECISION_STATUSES below.
 * Presentation (tone, banners, applicant copy) lives in `presentationFor.ts` —
 * this table keeps only what is actually lifecycle/queue classification, not
 * visual.
 *
 * `STATUS_META` is typed `Record<OnboardingStatus, ...>`, so it is
 * exhaustive by construction: a status added to or removed from the
 * backend's `Status` union fails this file's typecheck until `STATUS_META`
 * is updated. `STATUS_DISPLAY_ORDER` below is a plain array and cannot lean
 * on that same trick, so it carries its own compile-time exhaustiveness
 * check (`_STATUS_DISPLAY_ORDER_IS_EXHAUSTIVE`). `TERMINAL_STATUSES`,
 * `OPEN_TAB_STATUSES` and `PENDING_DECISION_STATUSES` derive from
 * `STATUS_META`'s own keys, not from `STATUS_DISPLAY_ORDER`/
 * `FILTERABLE_STATUSES`, so a domain predicate like `isTerminal` can never go
 * stale just because the presentation order was missed.
 */
interface StatusMeta {
  readonly terminal: boolean
  readonly openTab: boolean
  readonly pendingDecision: boolean
}

const STATUS_META: Record<OnboardingStatus, StatusMeta> = {
  Created: { terminal: false, openTab: true, pendingDecision: false },
  InProgress: { terminal: false, openTab: true, pendingDecision: false },
  SentBack: { terminal: false, openTab: true, pendingDecision: true },
  NeedsReview: { terminal: false, openTab: false, pendingDecision: true },
  Approved: { terminal: true, openTab: false, pendingDecision: false },
  Declined: { terminal: true, openTab: false, pendingDecision: false },
  Cancelled: { terminal: true, openTab: false, pendingDecision: false },
  Archived: { terminal: true, openTab: false, pendingDecision: false },
}

/** `status`'s semantic tone, for a component's own tone-to-class map. Reads `presentationFor`'s `adminQueue` row. */
export function toneFor(status: OnboardingStatus): StatusTone {
  return presentationFor(status, 'adminQueue').tone
}

/**
 * DELTA-2026086 §2/§7, ported from StatusGuidePanel's original note: no
 * persisted WAITING status exists yet — it names only the milestone-2
 * signatory wait. It is deliberately NOT a key of `STATUS_META`, so it
 * carries no terminal/openTab meaning and can never leak into a derived
 * predicate or the filter select; it is documentation-only, present here
 * purely so the guide panel can describe it ahead of the backend.
 */
const WAITING = 'WAITING' as const

/** The design's presentation order (DELTA-2026086 §2/§7): real statuses plus the documentation-only WAITING. */
const STATUS_DISPLAY_ORDER = [
  'Created',
  'InProgress',
  WAITING,
  'SentBack',
  'NeedsReview',
  'Approved',
  'Declined',
  'Archived',
  'Cancelled',
] as const satisfies readonly (OnboardingStatus | typeof WAITING)[]

/**
 * Compile-time exhaustiveness check for `STATUS_DISPLAY_ORDER`: `satisfies`
 * on an array literal only checks that every element is assignable to the
 * union, never that every union member is present, so it would happily
 * typecheck a `STATUS_DISPLAY_ORDER` that is missing a real status. This
 * type computes the (hopefully empty) set of `OnboardingStatus` members
 * absent from `STATUS_DISPLAY_ORDER`; if it is ever non-`never`, the
 * `_STATUS_DISPLAY_ORDER_IS_EXHAUSTIVE` assignment below fails to compile,
 * naming the missing status in the error.
 */
type _MissingFromDisplayOrder = Exclude<OnboardingStatus, (typeof STATUS_DISPLAY_ORDER)[number]>
// eslint-disable-next-line @typescript-eslint/no-unused-vars
type _STATUS_DISPLAY_ORDER_IS_EXHAUSTIVE = _MissingFromDisplayOrder extends never
  ? true
  : ['missing from STATUS_DISPLAY_ORDER', _MissingFromDisplayOrder]

/**
 * Every key the Status guide side panel renders, in display order. Identical
 * to `STATUS_DISPLAY_ORDER` since COMP-572: Archived used to be appended here
 * as a derived-only entry, because the guide had to describe a marker the
 * status union knew nothing about. It is a real status now, so it arrives
 * through the display order like every other one.
 */
export const STATUS_GUIDE_KEYS = STATUS_DISPLAY_ORDER

/** Every real lifecycle status, in display order — WAITING excluded as documentation-only. */
export const FILTERABLE_STATUSES: readonly OnboardingStatus[] = STATUS_DISPLAY_ORDER.filter(
  (key): key is OnboardingStatus => key !== WAITING,
)

/**
 * The four terminal statuses (COMP-411, COMP-572): nothing transitions out of them.
 * Derived from `STATUS_META`'s own keys — not from `FILTERABLE_STATUSES` —
 * so `isTerminal` stays correct even if a status is ever missed in
 * `STATUS_DISPLAY_ORDER`.
 */
export const TERMINAL_STATUSES: readonly OnboardingStatus[] = (
  Object.entries(STATUS_META) as [OnboardingStatus, StatusMeta][]
)
  .filter(([, meta]) => meta.terminal)
  .map(([status]) => status)

/**
 * Live, non-terminal statuses that are not NeedsReview — the "Open" tab's
 * contents. Derived from `STATUS_META`'s own keys, for the same reason as
 * `TERMINAL_STATUSES` above.
 */
const OPEN_TAB_STATUSES: readonly OnboardingStatus[] = (
  Object.entries(STATUS_META) as [OnboardingStatus, StatusMeta][]
)
  .filter(([, meta]) => meta.openTab)
  .map(([status]) => status)

/**
 * Statuses awaiting a review decision (NeedsReview or SentBack); used only
 * to spot approval rivals. Derived from `STATUS_META`'s own keys, for the
 * same reason as `TERMINAL_STATUSES` and `OPEN_TAB_STATUSES` above.
 */
const PENDING_DECISION_STATUSES: readonly OnboardingStatus[] = (
  Object.entries(STATUS_META) as [OnboardingStatus, StatusMeta][]
)
  .filter(([, meta]) => meta.pendingDecision)
  .map(([status]) => status)

/** Takes either request view: only the status is read. */
export function isTerminal(request: Pick<AdminOnboardingRequest, 'status'>): boolean {
  return TERMINAL_STATUSES.includes(request.status)
}

/** Whether `request` is one of the statuses awaiting a review decision (rival-detection helper, not a tab predicate). */
export function isPendingDecision(request: Pick<AdminOnboardingRequest, 'status'>): boolean {
  return PENDING_DECISION_STATUSES.includes(request.status)
}

export function needsReview(request: AdminOnboardingRequest): boolean {
  return request.status === 'NeedsReview'
}

const ARCHIVE_LOOKBACK_DAYS = 14
const DAY_MS = 24 * 60 * 60 * 1000

/**
 * Archived per DELTA-2026086 §5/§6: the `Archived` status itself (COMP-572 —
 * the admin's soft reject, previously an `archivedAt` marker) OR a terminal
 * request closed more than the 14-day look-back ago, with no admin action
 * required. `updatedAt` stands in for "when it closed" — the terminal
 * transition is the last write to a terminal request.
 *
 * The two halves stay distinct on purpose: the first is an admin's recorded
 * decision, the second is an age-based display convenience that no column
 * carries. A soft-rejected request therefore reaches this tab at once rather
 * than after a fortnight.
 */
export function isArchived(request: AdminOnboardingRequest, now: Date): boolean {
  if (request.status === 'Archived') return true
  if (!isTerminal(request) || !request.updatedAt) return false
  return now.getTime() - new Date(request.updatedAt).getTime() > ARCHIVE_LOOKBACK_DAYS * DAY_MS
}

/** Terminal, not yet archived — the "Recently closed" tab. */
export function isRecentlyClosed(request: AdminOnboardingRequest, now: Date): boolean {
  return isTerminal(request) && !isArchived(request, now)
}

/**
 * Resolves the Overdue threshold, in days, for a request's status — the
 * frontend counterpart of `OnboardingLifecycleConfig` on asr-service
 * (COMP-580, COMP-527: each live status ages against its own threshold, read
 * through {@link useSettingsStore}'s `overdueThresholdDaysFor`).
 */
export type OverdueThresholdResolver = (status: OnboardingStatus | undefined) => number

/**
 * Live and not NeedsReview, and not promoted into Needs action by overdue —
 * the "Open" tab. `overdueThresholdDaysFor` resolves each request's own
 * threshold (COMP-527), not a single shared constant.
 */
export function isOpen(
  request: AdminOnboardingRequest,
  now: Date,
  overdueThresholdDaysFor: OverdueThresholdResolver,
): boolean {
  return (
    request.status !== undefined &&
    OPEN_TAB_STATUSES.includes(request.status) &&
    !isOverdue(request, now, overdueThresholdDaysFor(request.status))
  )
}

/**
 * NeedsReview, plus any live Open-tab request promoted out of Open because
 * it is overdue (DELTA-2026086 §5: "Overdue items are promoted out of here
 * into Needs action").
 *
 * The Flagged marker (COMP-413) deliberately does NOT promote. It annotates a
 * request without changing where it sits: the backend already leaves `status`
 * untouched, and the queue follows suit, so flagging has no effect on the
 * request's state anywhere in the stack. An earlier draft promoted it by
 * analogy with Overdue — but Overdue is a derived fact about the request
 * itself, while a flag is one admin's note, and a note that silently moves an
 * item between two other admins' saved views is a state change wearing a
 * marker's clothes.
 */
export function needsAction(
  request: AdminOnboardingRequest,
  now: Date,
  overdueThresholdDaysFor: OverdueThresholdResolver,
): boolean {
  if (needsReview(request)) return true
  return (
    request.status !== undefined &&
    OPEN_TAB_STATUSES.includes(request.status) &&
    isOverdue(request, now, overdueThresholdDaysFor(request.status))
  )
}

const TAB_PREDICATE: Record<
  TabKey,
  (request: AdminOnboardingRequest, now: Date, overdueThresholdDaysFor: OverdueThresholdResolver) => boolean
> = {
  needsAction,
  open: isOpen,
  recentlyClosed: (request, now) => isRecentlyClosed(request, now),
  archived: (request, now) => isArchived(request, now),
}

/** The single tab `request` belongs in, right now — every request has exactly one. */
export function tabFor(
  request: AdminOnboardingRequest,
  now: Date,
  overdueThresholdDaysFor: OverdueThresholdResolver,
): TabKey {
  for (const tab of TAB_KEYS) {
    if (TAB_PREDICATE[tab](request, now, overdueThresholdDaysFor)) return tab
  }
  // Unreached in practice: the four predicates partition every known status
  // (NeedsReview, the three Open-tab statuses, the three terminal statuses).
  // A request without a status yet (a fixture gap, never a real one) falls
  // back to Open rather than silently vanishing from every tab.
  return 'open'
}

export function requestsInTab(
  requests: readonly AdminOnboardingRequest[],
  tab: TabKey,
  now: Date,
  overdueThresholdDaysFor: OverdueThresholdResolver,
): AdminOnboardingRequest[] {
  return requests.filter((request) => tabFor(request, now, overdueThresholdDaysFor) === tab)
}
