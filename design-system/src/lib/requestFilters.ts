import type { AdminOnboardingRequest, OnboardingStatus } from '@/data'
import { isFlagged, isNew, isOverdue, requestWaitingSince } from '@/lib/requestMarkers'
import { shortRef } from '@/lib/format'
import { lastActivity } from '@/lib/queueSort'
import { inPeriod, periodOn, type DatePeriod, type DatePreset } from '@/lib/datePeriod'

/**
 * The request list's filters: one list of onboarding requests, narrowed by filter buttons.
 *
 * Every request still in onboarding shows here; an Approved request is a participant and never does.
 */

const DAY_MS = 24 * 60 * 60 * 1000

/** Responsibility follows status alone; check results never rank requests for review. */
export const REQUEST_OWNERS = ['admin', 'applicant'] as const
export type RequestOwner = (typeof REQUEST_OWNERS)[number]

const STATUS_OWNER: Record<OnboardingStatus, RequestOwner | null> = {
  NeedsReview: 'admin',
  Created: 'applicant',
  InProgress: 'applicant',
  SentBack: 'applicant',
  Approved: null,
  Declined: null,
  Cancelled: null,
  Archived: null,
}

export function requestOwner(request: AdminOnboardingRequest): RequestOwner | null {
  return request.status ? STATUS_OWNER[request.status] : null
}

/** The four live stages, shown as status shortcuts above the request list. */
export const REQUEST_KPI_STATUSES = ['NeedsReview', 'Created', 'InProgress', 'SentBack'] as const

type StatusGroup = 'review' | 'open' | 'closed'

/**
 * Which group of the Status filter each status sits in. A Record, so a status the backend adds fails the build here
 * instead of silently missing from the filter. Approved is a participant and has no place in this list.
 */
const STATUS_GROUP: Record<Exclude<OnboardingStatus, 'Approved'>, StatusGroup> = {
  NeedsReview: 'review',
  Created: 'open',
  InProgress: 'open',
  SentBack: 'open',
  Declined: 'closed',
  Cancelled: 'closed',
  Archived: 'closed',
}

/** Every status a request in this list can have. */
export type ListStatus = keyof typeof STATUS_GROUP
export const LIST_STATUSES = Object.keys(STATUS_GROUP) as ListStatus[]
export const isListStatus = (status: string): status is ListStatus =>
  Object.prototype.hasOwnProperty.call(STATUS_GROUP, status)

/** Whether a status is closed: such a request waits on nobody, so the responsibility filter can never show it. */
export const isClosedStatus = (status: OnboardingStatus): boolean => isListStatus(status) && STATUS_GROUP[status] === 'closed'

/** Whether a request belongs in this list: anything still in onboarding. An Approved request is a participant. */
export function isInList(request: AdminOnboardingRequest): boolean {
  return !!request.status && isListStatus(request.status)
}

/** The statuses the Status filter offers, grouped, in the order of the Record above. */
export const STATUS_GROUPS: readonly (readonly [key: StatusGroup, statuses: readonly OnboardingStatus[]])[] = (
  ['review', 'open', 'closed'] as const
).map((group) => [
  group,
  LIST_STATUSES.filter((status) => STATUS_GROUP[status] === group),
])

/** The markers a row can carry, beside its status chip, with the key the status guide and the filter use for each. */
export const MARKERS = ['overdue', 'flagged', 'new'] as const
export type Marker = (typeof MARKERS)[number]

/** One choice at a time. "Ever sent" answers which requests got a reminder at all. */
export const REMINDER_CHOICES = ['sent', 'recent', 'older', 'never'] as const
export type ReminderChoice = (typeof REMINDER_CHOICES)[number]

export const DATE_FIELDS = ['submitted', 'updated'] as const
export type DateField = (typeof DATE_FIELDS)[number]
export { DATE_PRESETS, isDateRangePreset, isoDay, type DatePreset } from '@/lib/datePeriod'

/** Where the Reminder filter splits recent from older reminders, in days. */
export const REMINDER_RECENT_DAYS = 7

export interface RequestFilters {
  search: string
  owner: Set<RequestOwner>
  status: Set<OnboardingStatus>
  markers: Set<Marker>
  country: Set<string>
  reminder: ReminderChoice | null
  dateField: DateField
  datePreset: DatePreset
  /** `yyyy-mm-dd`, inclusive; empty when open-ended. */
  dateFrom: string
  dateTo: string
}

/** The filters a section can be switched off by; search is not one of them. */
export type FilterKey = 'owner' | 'status' | 'markers' | 'country' | 'reminder' | 'date'

/** No filter on. */
export function emptyFilters(): RequestFilters {
  return {
    search: '',
    owner: new Set(),
    status: new Set(),
    markers: new Set(),
    country: new Set(),
    reminder: null,
    dateField: 'submitted',
    datePreset: 'all',
    dateFrom: '',
    dateTo: '',
  }
}

/** The list opens unfiltered; Status is its main filter. */
export function startFilters(): RequestFilters {
  return emptyFilters()
}

export function cloneFilters(filters: RequestFilters): RequestFilters {
  return {
    ...filters,
    owner: new Set(filters.owner),
    status: new Set(filters.status),
    markers: new Set(filters.markers),
    country: new Set(filters.country),
  }
}

/** The Date filter's period, as the shared date helpers read it. */
export function datePeriodOf(filters: RequestFilters): DatePeriod {
  return { preset: filters.datePreset, from: filters.dateFrom, to: filters.dateTo }
}

export function dateFilterOn(filters: RequestFilters): boolean {
  return periodOn(datePeriodOf(filters))
}

/** How many options a filter button has on, for its badge. */
export function activeCount(filters: RequestFilters, key: FilterKey): number {
  if (key === 'reminder') return filters.reminder ? 1 : 0
  if (key === 'date') return dateFilterOn(filters) ? 1 : 0
  return filters[key].size
}

/** Everything a filter predicate reads about one request, worked out once per list read. */
export interface RequestFacts {
  readonly request: AdminOnboardingRequest
  readonly owner: RequestOwner | null
  readonly isNew: boolean
  readonly flagged: boolean
  readonly overdue: boolean
  /** Days since the last reminder, or null when none was ever sent. */
  readonly reminderDays: number | null
}

/**
 * `overdueDaysFor` is the backend-owned Overdue threshold for a status. Without it nothing is overdue, so a
 * caller that has no settings yet shows no false Overdue markers.
 */
export function factsOf(
  request: AdminOnboardingRequest,
  now: Date,
  overdueDaysFor?: (status: string | undefined) => number,
): RequestFacts {
  return {
    request,
    owner: requestOwner(request),
    isNew: isNew(request),
    flagged: isFlagged(request),
    overdue: !!overdueDaysFor && isOverdue(request, now, overdueDaysFor(request.status)),
    reminderDays: request.lastReminderAt ? Math.floor((now.getTime() - new Date(request.lastReminderAt).getTime()) / DAY_MS) : null,
  }
}

/** The statuses an admin can remind the applicant in: still filling the application in, or sent back to change it. */
const REMINDER_STATUSES: readonly OnboardingStatus[] = ['InProgress', 'SentBack']

/**
 * Whether a request is one an admin can remind: In progress or Sent back. The row's bell, the bulk action's count and
 * the Reminder filter follow this; whether a mail can actually go out is {@link isRemindable}.
 */
export function canGetReminder(request: AdminOnboardingRequest): boolean {
  return !!request.status && REMINDER_STATUSES.includes(request.status)
}

/**
 * Whether a reminder can be sent now: a request that can get one, with an applicant email to send it to. Without an
 * email nothing is sent; the list says so instead of using any older address.
 */
export function isRemindable(request: AdminOnboardingRequest): boolean {
  return canGetReminder(request) && !!request.applicantEmail
}

/** The dashboard and its queue links group overdue reminder work with the administrator's own tasks. */
export function requestWork(facts: RequestFacts): RequestOwner | null {
  if (facts.owner === 'applicant' && facts.overdue && canGetReminder(facts.request)) return 'admin'
  return facts.owner
}

/** The register identifier displayed below the organisation's name. */
export function primaryRequestIdentifier(request: AdminOnboardingRequest): string {
  const identifiers = request.identifiers ?? []
  return (identifiers.find((identifier) => identifier.primary) ?? identifiers[0])?.label ?? shortRef(request.id)
}

export function requestWaitingDays(request: AdminOnboardingRequest, now: Date): number | null {
  const since = requestWaitingSince(request)
  if (!since) return null
  return Math.max(0, Math.floor((now.getTime() - new Date(since).getTime()) / DAY_MS))
}

export function reminderMatches(facts: RequestFacts, choice: ReminderChoice): boolean {
  if (!canGetReminder(facts.request)) return false
  const days = facts.reminderDays
  if (choice === 'never') return days === null
  if (days === null) return false
  if (choice === 'recent') return days <= REMINDER_RECENT_DAYS
  if (choice === 'older') return days > REMINDER_RECENT_DAYS
  return true
}

export function markerMatches(facts: RequestFacts, marker: Marker): boolean {
  if (marker === 'overdue') return facts.overdue
  return marker === 'new' ? facts.isNew : facts.flagged
}

/**
 * The date a request is filtered on. "Submitted" falls back to when it was created: a request not submitted yet has no
 * submit date, and would otherwise drop out of every date filter.
 */
function filterDate(request: AdminOnboardingRequest, field: DateField): string | null {
  return field === 'submitted' ? (request.submittedAt ?? request.createdAt) : lastActivity(request)
}

function dateMatches(facts: RequestFacts, filters: RequestFilters, now: Date): boolean {
  const iso = filterDate(facts.request, filters.dateField)
  return !!iso && inPeriod(iso, datePeriodOf(filters), now)
}

/** Whether a request passes every filter, except `skip`: the facet counts in a menu ignore that menu's own filter. */
export function passes(facts: RequestFacts, filters: RequestFilters, now: Date, skip?: FilterKey): boolean {
  const { request } = facts
  if (skip !== 'owner' && filters.owner.size && !(facts.owner && filters.owner.has(facts.owner))) return false
  if (skip !== 'status' && filters.status.size && !(request.status && filters.status.has(request.status))) return false
  if (skip !== 'country' && filters.country.size && !filters.country.has(request.intakeCountry ?? '')) return false
  if (skip !== 'markers' && filters.markers.size && ![...filters.markers].some((marker) => markerMatches(facts, marker)))
    return false
  if (skip !== 'reminder' && filters.reminder && !reminderMatches(facts, filters.reminder)) return false
  if (skip !== 'date' && dateFilterOn(filters) && !dateMatches(facts, filters, now)) return false
  return true
}
