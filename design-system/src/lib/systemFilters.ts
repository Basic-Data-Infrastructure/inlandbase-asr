import type { System, SystemKind, SystemListItem } from '@/data'
import { ANY_TIME, inPeriod, periodOn, type DatePeriod } from '@/lib/datePeriod'
import { foldText } from '@/lib/searchText'

/**
 * The systems list's search, filters and KPI cards: the request list's filter bar, with only the filters that matter
 * for systems. Every system of every participant shows, archived ones too; no filter is on when the list opens.
 */

/** Who operates a system: the association itself, or one of its participants. */
export const SYSTEM_OWNERS = ['association', 'participant'] as const
/** An owner a system can have: the association or a participant. */
export type SystemOwner = (typeof SYSTEM_OWNERS)[number]

/** The Status filter's options, in the order a system lives through them. */
export const SYSTEM_STATUSES = ['ACTIVE', 'SUSPENDED', 'ARCHIVED'] as const satisfies readonly System['status'][]
/** A status the Status filter offers. */
export type SystemStatusKey = (typeof SYSTEM_STATUSES)[number]

/** The KPI cards that are quick filters: the active systems, broken down by kind and by owner. */
export const SYSTEM_KPIS = ['client', 'general', 'association'] as const
/** A KPI card that works as a quick filter. */
export type SystemKpi = (typeof SYSTEM_KPIS)[number]

/** What the admin has set in the systems list's search and filter bar. */
export interface SystemFilters {
  search: string
  owner: Set<SystemOwner>
  /** Participant ids. */
  participant: Set<string>
  status: Set<SystemStatusKey>
  kind: Set<SystemKind>
  validFrom: DatePeriod
}

/** The filters a chip or a menu's count can leave out; search is not one of them. */
export type SystemFilterKey = 'owner' | 'participant' | 'status' | 'kind' | 'validFrom'

/** Returns filters with nothing set: every system shows. */
export function emptySystemFilters(): SystemFilters {
  return { search: '', owner: new Set(), participant: new Set(), status: new Set(), kind: new Set(), validFrom: { ...ANY_TIME } }
}

/** Returns a copy of `filters` that shares no set with them. */
export function cloneSystemFilters(filters: SystemFilters): SystemFilters {
  return {
    search: filters.search,
    owner: new Set(filters.owner),
    participant: new Set(filters.participant),
    status: new Set(filters.status),
    kind: new Set(filters.kind),
    validFrom: { ...filters.validFrom },
  }
}

/** Returns how many options a filter button has on, for its badge. */
export function activeSystemCount(filters: SystemFilters, key: SystemFilterKey): number {
  if (key === 'validFrom') return periodOn(filters.validFrom) ? 1 : 0
  return filters[key].size
}

/**
 * Returns who operates the system.
 *
 * @implNote until the backend sends `operatedByAssociation`, every system is a participant's.
 */
export function systemOwner(system: SystemListItem): SystemOwner {
  return system.operatedByAssociation ? 'association' : 'participant'
}

/**
 * Returns whether a system's name, system ID or participant name contains the search. A blank search matches every
 * system.
 *
 * @implNote case, accents and surrounding spaces are ignored. The system ID is the client ID a participant configures.
 */
export function matchesSystemSearch(system: SystemListItem, search: string): boolean {
  const needle = foldText(search.trim())
  if (!needle) return true
  return [system.name, system.clientId, system.participantName].some((value) => !!value && foldText(value).includes(needle))
}

/**
 * Returns whether a system passes every filter except `skip`.
 *
 * @apiNote a menu skips its own filter, so its counts show what each option would give.
 */
export function passesSystemFilters(system: SystemListItem, filters: SystemFilters, now: Date, skip?: SystemFilterKey): boolean {
  if (skip !== 'owner' && filters.owner.size && !filters.owner.has(systemOwner(system))) return false
  if (skip !== 'participant' && filters.participant.size && !filters.participant.has(system.participantId)) return false
  if (skip !== 'status' && filters.status.size && !filters.status.has(system.status)) return false
  if (skip !== 'kind' && filters.kind.size && !(system.kind && filters.kind.has(system.kind))) return false
  if (skip !== 'validFrom' && periodOn(filters.validFrom) && !inPeriod(system.validFrom, filters.validFrom, now)) return false
  return true
}

/** Which active systems each KPI card counts. */
const KPI_SLICE: Record<SystemKpi, (system: SystemListItem) => boolean> = {
  client: (system) => system.kind === 'CLIENT',
  general: (system) => system.kind === 'GENERAL',
  association: (system) => systemOwner(system) === 'association',
}

/** Returns whether a system counts for a KPI card: an active system in the card's slice of the whole register. */
export function systemKpiMatches(system: SystemListItem, key: SystemKpi): boolean {
  return system.status === 'ACTIVE' && KPI_SLICE[key](system)
}

/** Re-exports the Participant filter's options, shared with the users page so both lists offer participants alike. */
export { participantOptions } from '@/lib/listFilters'
