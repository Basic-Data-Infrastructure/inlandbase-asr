import { describe, expect, it } from 'vitest'

import type { ParticipantListItem } from '@/data'
import { participantSummary, system } from '@/data/mock/wire'
import {
  activeParticipantCount,
  admittedPerMonth,
  emptyParticipantFilters,
  matchesParticipantSearch,
  participantFactsOf,
  participantKpiMatches,
  passesParticipantFilters,
  systemCounts,
  type ParticipantFilters,
} from '@/lib/participantFilters'

const NOW = new Date(2026, 10, 15, 12, 0)
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString()

function participant(given: Partial<ParticipantListItem> & { participantId: string }): ParticipantListItem {
  return { ...participantSummary({ status: 'Active', createdAt: daysAgo(100), ...given }), ...given }
}

const northSea = participant({
  participantId: '00000000-0000-4000-8000-000000000f01',
  legalName: 'North Sea Logistics B.V.',
  countryCode: 'NL',
  primaryIdentifier: 'KvK 49158372',
  userNames: ['Arda Yilmaz', 'Sanne de Wit'],
})

const filters = (given: Partial<ParticipantFilters> = {}): ParticipantFilters => ({ ...emptyParticipantFilters(), ...given })
const facts = (item: ParticipantListItem, counts: Map<string, number> | null = new Map()) => participantFactsOf(item, counts, NOW)

describe('participant search', () => {
  it('finds a participant by part of its name, its ID, its KvK number or a linked user, ignoring case and spaces', () => {
    expect(matchesParticipantSearch(northSea, '  north SEA ')).toBe(true)
    expect(matchesParticipantSearch(northSea, '0f01')).toBe(true)
    expect(matchesParticipantSearch(northSea, '49158372')).toBe(true)
    expect(matchesParticipantSearch(northSea, 'de wit')).toBe(true)
    expect(matchesParticipantSearch(northSea, 'antwerp')).toBe(false)
  })

  it('matches everyone on a blank search, and skips the fields the backend does not send yet', () => {
    const bare = participant({ participantId: 'p2', legalName: 'Bare B.V.' })

    expect(matchesParticipantSearch(bare, '   ')).toBe(true)
    expect(matchesParticipantSearch(bare, 'kvk')).toBe(false)
  })
})

describe('participant filters', () => {
  const antwerp = participant({ participantId: 'p2', countryCode: 'BE', createdAt: daysAgo(5) })
  const unknown = participant({ participantId: 'p3', countryCode: null })

  it('keeps the ticked countries, with Unknown for a participant without one', () => {
    const on = filters({ country: new Set(['BE', '']) })

    expect(passesParticipantFilters(facts(antwerp), on, NOW)).toBe(true)
    expect(passesParticipantFilters(facts(unknown), on, NOW)).toBe(true)
    expect(passesParticipantFilters(facts(northSea), on, NOW)).toBe(false)
  })

  it('narrows to the registration period, in whole calendar days', () => {
    const last7 = filters({ registered: { preset: 'last7', from: '', to: '' } })
    const period = filters({ registered: { preset: 'custom', from: '2026-11-01', to: '2026-11-10' } })

    expect(passesParticipantFilters(facts(antwerp), last7, NOW)).toBe(true)
    expect(passesParticipantFilters(facts(northSea), last7, NOW)).toBe(false)
    expect(passesParticipantFilters(facts(antwerp), period, NOW)).toBe(true)
    expect(passesParticipantFilters(facts(northSea), period, NOW)).toBe(false)
  })

  it('leaves out the skipped filter, so a menu counts what its own options would show', () => {
    const on = filters({ country: new Set(['BE']) })

    expect(passesParticipantFilters(facts(northSea), on, NOW, 'country')).toBe(true)
  })

  it('counts one active option for a period and one per ticked country', () => {
    expect(activeParticipantCount(filters({ country: new Set(['NL', 'BE']) }), 'country')).toBe(2)
    expect(activeParticipantCount(filters({ registered: { preset: 'custom', from: '', to: '' } }), 'registered')).toBe(0)
    expect(activeParticipantCount(filters({ registered: { preset: 'last30', from: '', to: '' } }), 'registered')).toBe(1)
  })
})

describe('participant KPI cards', () => {
  it('calls a participant admitted in the last 30 days new', () => {
    expect(participantKpiMatches(facts(participant({ participantId: 'a', createdAt: daysAgo(30) })), 'new')).toBe(true)
    expect(participantKpiMatches(facts(participant({ participantId: 'b', createdAt: daysAgo(31) })), 'new')).toBe(false)
  })

  it('finds the suspended participants', () => {
    expect(participantKpiMatches(facts(participant({ participantId: 'a', status: 'Suspended' })), 'suspended')).toBe(true)
    expect(participantKpiMatches(facts(northSea), 'suspended')).toBe(false)
  })

  it('finds a participant without a connected system, but not while the systems are not read', () => {
    const counts = systemCounts([
      system({ id: 's1', participantId: northSea.participantId, status: 'ACTIVE', relationshipType: 'OWN', validFrom: daysAgo(3) }),
      system({ id: 's2', participantId: 'p2', status: 'ARCHIVED', relationshipType: 'OWN', validFrom: daysAgo(3) }),
    ])
    const archivedOnly = participant({ participantId: 'p2' })

    expect(participantKpiMatches(facts(northSea, counts), 'noSystems')).toBe(false)
    expect(participantKpiMatches(facts(archivedOnly, counts), 'noSystems')).toBe(true)
    expect(participantKpiMatches(facts(archivedOnly, null), 'noSystems')).toBe(false)
  })
})

describe('admitted per month', () => {
  it('counts the last twelve calendar months, oldest first, ending with this month', () => {
    const months = admittedPerMonth(
      [
        participant({ participantId: 'a', createdAt: new Date(2026, 10, 2).toISOString() }),
        participant({ participantId: 'b', createdAt: new Date(2026, 9, 31).toISOString() }),
        participant({ participantId: 'c', createdAt: new Date(2026, 5, 1).toISOString() }),
        participant({ participantId: 'd', createdAt: new Date(2026, 4, 31).toISOString() }),
      ],
      NOW,
    )

    expect(months.map(({ count }) => count)).toEqual([0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 1, 1])
    expect(months[0]!.month.getMonth()).toBe(11)
  })
})
