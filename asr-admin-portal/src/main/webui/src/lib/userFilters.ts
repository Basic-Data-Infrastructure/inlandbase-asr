import { USER_STATUSES, type UserListItem, type UserMembership, type UserRole, type UserStatus } from '@/data'
import { foldText } from '@/lib/searchText'

/**
 * The users page's search, filters and KPI cards: the request list's filter bar, with only the filters that help find
 * one user (participant, role, status, signals). Every user of every participant shows; no filter is on when the page opens.
 */

/** The KPI cards that are quick filters: the users with an access problem an admin can help with. */
export const USER_KPIS = ['invited', 'resetPending', 'noMfa'] as const
export type UserKpi = (typeof USER_KPIS)[number]

/**
 * The marks a row's Signals cell can show, and the Signals filter offers: an unfinished password reset, and a user of
 * more than one participant.
 *
 * @apiNote A user has no flag of its own yet; a Flagged signal waits for one in the API.
 */
export const USER_SIGNALS = ['resetPending', 'moreParticipants'] as const
export type UserSignal = (typeof USER_SIGNALS)[number]

/** What the admin has set in the users page's search and filter bar. */
export interface UserFilters {
  search: string
  /** Participant ids. */
  participant: Set<string>
  role: Set<UserRole>
  status: Set<UserStatus>
  /** A user passes when they show any of the ticked signals. */
  signals: Set<UserSignal>
}

/** The filters a chip or a menu's count can leave out; search is not one of them. */
export type UserFilterKey = 'participant' | 'role' | 'status' | 'signals'

export function emptyUserFilters(): UserFilters {
  return { search: '', participant: new Set(), role: new Set(), status: new Set(), signals: new Set() }
}

export function cloneUserFilters(filters: UserFilters): UserFilters {
  return {
    search: filters.search,
    participant: new Set(filters.participant),
    role: new Set(filters.role),
    status: new Set(filters.status),
    signals: new Set(filters.signals),
  }
}

/** How many options a filter button has on, for its badge. */
export function activeUserCount(filters: UserFilters, key: UserFilterKey): number {
  return filters[key].size
}

/** Whether the user has a second sign-in step: an authenticator app or a passkey. Recovery codes alone are not one. */
export function hasMfa(user: Pick<UserListItem, 'credentials'>): boolean {
  return user.credentials.includes('AUTHENTICATOR') || user.credentials.includes('PASSKEY')
}

/**
 * Whether a user matches the search: part of their name or email address, with case, accents and surrounding
 * spaces ignored. Blank matches every user.
 */
export function matchesUserSearch(user: UserListItem, search: string): boolean {
  const needle = foldText(search.trim())
  if (!needle) return true
  return [user.fullName, user.email].some((value) => !!value && foldText(value).includes(needle))
}

/**
 * Whether a user passes every filter, except `skip`: a menu's counts ignore that menu's own filter. Participant and
 * role hold for one membership together: "signatory at Acme" does not match a user who signs elsewhere.
 */
export function passesUserFilters(user: UserListItem, filters: UserFilters, skip?: UserFilterKey): boolean {
  const narrows = (skip !== 'participant' && filters.participant.size > 0) || (skip !== 'role' && filters.role.size > 0)
  if (narrows && !user.memberships.some((membership) => fitsMembership(membership, filters, skip))) return false
  if (skip !== 'status' && filters.status.size && !filters.status.has(user.status)) return false
  if (skip !== 'signals' && filters.signals.size && ![...filters.signals].some((signal) => userSignalMatches(user, signal))) return false
  return true
}

/** Whether a user shows a signal. An open reset counts only on an active account, as its KPI card does. */
export function userSignalMatches(user: UserListItem, signal: UserSignal): boolean {
  return signal === 'resetPending' ? KPI_SLICE.resetPending(user) : user.memberships.length > 1
}

/** Whether one membership fits the Participant and Role filters, except `skip`. */
function fitsMembership(membership: UserMembership, filters: UserFilters, skip?: UserFilterKey): boolean {
  if (skip !== 'participant' && filters.participant.size && !filters.participant.has(membership.participantId)) return false
  return skip === 'role' || !filters.role.size || membership.roles.some((role) => filters.role.has(role))
}

/** Which users each KPI card counts. An inactive user cannot sign in, so they count on no card. */
const KPI_SLICE: Record<UserKpi, (user: UserListItem) => boolean> = {
  invited: (user) => user.status === 'INVITED',
  resetPending: (user) => user.status === 'ACTIVE' && user.passwordResetPending,
  noMfa: (user) => user.status === 'ACTIVE' && !hasMfa(user),
}

/** The KPI cards as quick filters: each counts over the whole list, whatever else is on. */
export function userKpiMatches(user: UserListItem, key: UserKpi): boolean {
  return KPI_SLICE[key](user)
}

/**
 * The membership a row shows: the first that fits the Participant and Role filters, else the user's first membership.
 *
 * @apiNote so a row never shows a role the filter did not ask for.
 */
export function shownMembership(user: UserListItem, filters: UserFilters): UserMembership | undefined {
  return user.memberships.find((membership) => fitsMembership(membership, filters)) ?? user.memberships[0]
}

/** Where a status sorts: active first, then invited, then expired, then inactive, as the Status filter lists them. */
export const userStatusRank = (status: UserStatus) => USER_STATUSES.indexOf(status)
