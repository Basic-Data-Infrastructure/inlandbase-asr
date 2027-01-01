import { describe, expect, it } from 'vitest'

import type { SystemListItem } from '@/data'
import * as wire from '@/data/mock/wire'
import {
  activeSystemCount,
  cloneSystemFilters,
  emptySystemFilters,
  matchesSystemSearch,
  participantOptions,
  passesSystemFilters,
  systemKpiMatches,
  systemOwner,
} from '@/lib/systemFilters'

const NOW = new Date('2026-11-15T12:00:00Z')

function system(extra: Partial<SystemListItem> = {}): SystemListItem {
  const { kind, operatedByAssociation, ...rest } = extra
  return {
    ...wire.system({
      id: 's1',
      participantId: 'p1',
      participantName: 'North Sea Logistics B.V.',
      name: 'Logiflow',
      clientId: 'system-abc',
      status: 'ACTIVE',
      relationshipType: 'OWN',
      validFrom: '2026-11-01T10:00:00Z',
      ...rest,
    }),
    kind,
    operatedByAssociation,
  }
}

describe('systemOwner', () => {
  it("reads every system as a participant's until the backend says otherwise", () => {
    expect(systemOwner(system())).toBe('participant')
    expect(systemOwner(system({ operatedByAssociation: null }))).toBe('participant')
    expect(systemOwner(system({ operatedByAssociation: true }))).toBe('association')
  })
})

describe('matchesSystemSearch', () => {
  it.each(['logi', 'SYSTEM-ABC', 'north sea', '  flow  ', ''])('matches %j', (needle) => {
    expect(matchesSystemSearch(system(), needle)).toBe(true)
  })

  it('misses a system that holds none of it, internal id included', () => {
    expect(matchesSystemSearch(system(), 'antwerp')).toBe(false)
    expect(matchesSystemSearch(system({ id: 'internal-42' }), 'internal-42')).toBe(false)
  })
})

describe('passesSystemFilters', () => {
  it('lets every system through when nothing is on', () => {
    expect(passesSystemFilters(system({ status: 'ARCHIVED' }), emptySystemFilters(), NOW)).toBe(true)
  })

  it('needs every filter that is on, and one ticked option within each', () => {
    const filters = { ...emptySystemFilters(), status: new Set(['ACTIVE', 'SUSPENDED'] as const), participant: new Set(['p1']) }
    expect(passesSystemFilters(system(), filters, NOW)).toBe(true)
    expect(passesSystemFilters(system({ participantId: 'p2' }), filters, NOW)).toBe(false)
    expect(passesSystemFilters(system({ status: 'ARCHIVED' }), filters, NOW)).toBe(false)
  })

  it('leaves out a system without a kind once a type is ticked', () => {
    const filters = { ...emptySystemFilters(), kind: new Set(['CLIENT'] as const) }
    expect(passesSystemFilters(system({ kind: 'CLIENT' }), filters, NOW)).toBe(true)
    expect(passesSystemFilters(system(), filters, NOW)).toBe(false)
  })

  it('reads Valid from in whole calendar days', () => {
    const filters = { ...emptySystemFilters(), validFrom: { preset: 'last7' as const, from: '', to: '' } }
    expect(passesSystemFilters(system({ validFrom: '2026-11-10T00:30:00Z' }), filters, NOW)).toBe(true)
    expect(passesSystemFilters(system({ validFrom: '2026-10-01T10:00:00Z' }), filters, NOW)).toBe(false)
  })

  it('skips one filter, for that menu’s own counts', () => {
    const filters = { ...emptySystemFilters(), owner: new Set(['association'] as const) }
    expect(passesSystemFilters(system(), filters, NOW)).toBe(false)
    expect(passesSystemFilters(system(), filters, NOW, 'owner')).toBe(true)
  })
})

describe('systemKpiMatches', () => {
  it('counts active systems only, by kind or by owner', () => {
    expect(systemKpiMatches(system({ kind: 'CLIENT' }), 'client')).toBe(true)
    expect(systemKpiMatches(system({ kind: 'CLIENT', status: 'SUSPENDED' }), 'client')).toBe(false)
    expect(systemKpiMatches(system({ kind: 'GENERAL' }), 'client')).toBe(false)
    expect(systemKpiMatches(system({ kind: 'GENERAL' }), 'general')).toBe(true)
    expect(systemKpiMatches(system({ operatedByAssociation: true }), 'association')).toBe(true)
    expect(systemKpiMatches(system({ operatedByAssociation: true, status: 'ARCHIVED' }), 'association')).toBe(false)
  })
})

describe('activeSystemCount and cloneSystemFilters', () => {
  it('counts ticked options, and a period as one', () => {
    const filters = { ...emptySystemFilters(), status: new Set(['ACTIVE', 'ARCHIVED'] as const) }
    expect(activeSystemCount(filters, 'status')).toBe(2)
    expect(activeSystemCount(filters, 'validFrom')).toBe(0)
    expect(activeSystemCount({ ...filters, validFrom: { preset: 'last30', from: '', to: '' } }, 'validFrom')).toBe(1)
  })

  it('copies the sets, so changing the copy leaves the original', () => {
    const original = { ...emptySystemFilters(), owner: new Set(['association'] as const) }
    const copy = cloneSystemFilters(original)
    copy.owner.clear()
    expect(original.owner.size).toBe(1)
  })
})

describe('participantOptions', () => {
  it('lists each participant once, by name, and keeps a ticked one that no longer has a system', () => {
    const systems = [
      system({ id: 'a', participantId: 'p2', participantName: 'Antwerp Freight' }),
      system({ id: 'b', participantId: 'p1' }),
      system({ id: 'c', participantId: 'p1' }),
    ]
    expect(participantOptions(systems, new Set(['p9']), 'en-GB')).toEqual([
      { participantId: 'p2', name: 'Antwerp Freight' },
      { participantId: 'p1', name: 'North Sea Logistics B.V.' },
      { participantId: 'p9', name: 'p9' },
    ])
  })
})
