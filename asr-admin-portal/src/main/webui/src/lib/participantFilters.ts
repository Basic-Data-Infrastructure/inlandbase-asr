import type { ParticipantListItem, ParticipantShownStatus, System } from '@/data'
import { ANY_TIME, inPeriod, periodOn, type DatePeriod } from '@/lib/datePeriod'
import { foldText, matchesRegisterNumber } from '@/lib/searchText'

/**
 * The participants list's search, filters and KPI cards. Every participant in the register shows here: an approved
 * request becomes one, and never shows in the request list again.
 */

/** The KPI cards that are quick filters, in the order they show. */
export const PARTICIPANT_KPIS = ['new', 'suspended', 'noSystems'] as const
/** A KPI card that is a quick filter. */
export type ParticipantKpi = (typeof PARTICIPANT_KPIS)[number]

/** The participant statuses the Status filter offers, in the order they show. */
export const PARTICIPANT_STATUSES: readonly ParticipantShownStatus[] = ['Active', 'Suspended', 'Terminated']

/**
 * The marks a row's Signals cell can show, and the Signals filter offers, in the order they show.
 *
 * @apiNote A participant has no flag of its own yet; a Flagged signal waits for one in the API.
 */
export const PARTICIPANT_SIGNALS = ['openAssessment', 'new', 'noSystems'] as const
/** A mark a row's Signals cell can show. */
export type ParticipantSignal = (typeof PARTICIPANT_SIGNALS)[number]

/** The participants list's search text and filter choices. */
export interface ParticipantFilters {
  search: string
  status: Set<ParticipantShownStatus>
  /** A participant passes when it shows any of the ticked signals. */
  signals: Set<ParticipantSignal>
  /** Country codes; `''` is a participant without one, offered as Unknown. */
  country: Set<string>
  registered: DatePeriod
}

/** The filters a chip or a menu's count can leave out; search is not one of them. */
export type ParticipantFilterKey = 'status' | 'signals' | 'country' | 'registered'

/** Returns the filters with nothing on. */
export function emptyParticipantFilters(): ParticipantFilters {
  return { search: '', status: new Set(), signals: new Set(), country: new Set(), registered: { ...ANY_TIME } }
}

/** Returns a copy of the filters whose Sets can change without touching the original. */
export function cloneParticipantFilters(filters: ParticipantFilters): ParticipantFilters {
  return {
    ...filters,
    status: new Set(filters.status),
    signals: new Set(filters.signals),
    country: new Set(filters.country),
    registered: { ...filters.registered },
  }
}

/** Returns how many options a filter button has on, for its badge. */
export function activeParticipantCount(filters: ParticipantFilters, key: ParticipantFilterKey): number {
  if (key === 'registered') return periodOn(filters.registered) ? 1 : 0
  return filters[key].size
}

/** Everything the filters and the row read about one participant, worked out once per list read. */
export interface ParticipantFacts {
  readonly participant: ParticipantListItem
  /** The participant's status, or Terminated once its termination is final. */
  readonly status: ParticipantShownStatus
  /** Connected systems, archived ones left out; null while the systems are not read, or could not be. */
  readonly systemCount: number | null
  readonly isNew: boolean
}

/** Returns each participant's connected systems, from one read of every system; an archived one does not count. */
export function systemCounts(systems: readonly System[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const system of systems) {
    if (system.archived || !system.participantId) continue
    counts.set(system.participantId, (counts.get(system.participantId) ?? 0) + 1)
  }
  return counts
}

/**
 * Returns whether a participant was admitted in the last 30 whole calendar days.
 *
 * @implNote It uses the Registered filter's "Last 30 days", so the New card and that filter count the same
 * participants. A participant is created on approval.
 */
export function isNewParticipant(participant: ParticipantListItem, now: Date): boolean {
  return inPeriod(participant.createdAt, { preset: 'last30', from: '', to: '' }, now)
}

/** Returns what the filters and the row read about one participant. */
export function participantFactsOf(
  participant: ParticipantListItem,
  counts: ReadonlyMap<string, number> | null,
  now: Date,
  status: ParticipantShownStatus = participant.status,
): ParticipantFacts {
  return {
    participant,
    status,
    systemCount: counts ? (counts.get(participant.participantId) ?? 0) : null,
    isNew: isNewParticipant(participant, now),
  }
}

/**
 * Returns whether a participant matches the search; a blank search matches everyone.
 *
 * @implNote It looks for part of the legal name, participant ID, primary identifier or a linked user's name. The
 * primary identifier is the KvK number for a Dutch participant. Case, accents and surrounding spaces are ignored, and so
 * are dots and spaces in the primary identifier. A participant matches once, however many of its users do.
 */
export function matchesParticipantSearch(participant: ParticipantListItem, search: string): boolean {
  const needle = foldText(search.trim())
  if (!needle) return true
  const haystack = [participant.legalName, participant.participantId, participant.primaryIdentifier, ...(participant.userNames ?? [])]
  if (haystack.some((value) => !!value && foldText(value).includes(needle))) return true
  return !!participant.primaryIdentifier && matchesRegisterNumber(participant.primaryIdentifier, search)
}

/** Returns whether a participant passes every filter except `skip`; a menu's counts ignore that menu's own filter. */
export function passesParticipantFilters(
  facts: ParticipantFacts,
  filters: ParticipantFilters,
  now: Date,
  skip?: ParticipantFilterKey,
): boolean {
  const { participant } = facts
  if (skip !== 'status' && filters.status.size && !filters.status.has(facts.status)) return false
  if (skip !== 'signals' && filters.signals.size && ![...filters.signals].some((signal) => participantSignalMatches(facts, signal)))
    return false
  if (skip !== 'country' && filters.country.size && !filters.country.has(participant.countryCode ?? '')) return false
  if (skip !== 'registered' && periodOn(filters.registered) && !inPeriod(participant.createdAt, filters.registered, now))
    return false
  return true
}

/** Returns whether a participant shows a signal; No system yet is unknown while the systems are not read. */
export function participantSignalMatches(facts: ParticipantFacts, signal: ParticipantSignal): boolean {
  if (signal === 'openAssessment') return !!facts.participant.openAssessment
  return signal === 'new' ? facts.isNew : facts.systemCount === 0
}

/** Returns whether a participant counts for a KPI card; a card counts over the whole register, whatever else is on. */
export function participantKpiMatches(facts: ParticipantFacts, key: ParticipantKpi): boolean {
  if (key === 'new') return facts.isNew
  if (key === 'suspended') return facts.status === 'Suspended'
  return facts.systemCount === 0
}

/** The months the register's growth bars show, oldest first, ending with the month `now` is in. */
export const GROWTH_MONTHS = 12

/** Returns how many participants were admitted in each of the last {@link GROWTH_MONTHS} months, oldest first. */
export function admittedPerMonth(participants: readonly ParticipantListItem[], now: Date): { month: Date; count: number }[] {
  const months = Array.from({ length: GROWTH_MONTHS }, (_, index) => new Date(now.getFullYear(), now.getMonth() - (GROWTH_MONTHS - 1 - index), 1))
  return months.map((month) => {
    const next = new Date(month.getFullYear(), month.getMonth() + 1, 1)
    const count = participants.filter((participant) => {
      const created = new Date(participant.createdAt)
      return created >= month && created < next
    }).length
    return { month, count }
  })
}
