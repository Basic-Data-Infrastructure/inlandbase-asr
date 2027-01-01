import { describe, expect, it, vi } from 'vitest'

import type { AdminOnboardingRequest } from '@/data'
import * as wire from '@/data/mock/wire'
import {
  created,
  lastActivity,
  SORT_KEY_CONFIG,
  SORT_KEYS,
  sortRequests,
  type QueueSortLabels,
  type SortState,
} from '@basic-data-infrastructure/admin-portal/lib/queueSort.ts'
import deDE from '@/i18n/locales/de-DE.json'
import nlNL from '@/i18n/locales/nl-NL.json'

const request = (overrides: Partial<AdminOnboardingRequest> = {}): AdminOnboardingRequest =>
  wire.adminOnboardingRequest({
    id: '11111111-0000-0000-0000-000000000000',
    status: 'Created',
    legalName: 'Acme',
    intakeCountry: 'NL',
    createdAt: '2026-08-01T00:00:00Z',
    updatedAt: '2026-08-01T00:00:00Z',
    ...overrides,
  })

const namesOf = (rows: AdminOnboardingRequest[]) => rows.map((r) => r.legalName)

const STATUS_LABEL: Record<string, Record<string, string>> = {
  'nl-NL': nlNL.status,
  'de-DE': deDE.status,
}

/**
 * Country/status label resolvers matching what StatusChip/regionName render
 * for `locale`. Sourced from the real locale files rather than a hand-copied
 * map, so this spec can't silently drift from what the app actually renders.
 */
function labelsFor(locale: string): QueueSortLabels {
  return {
    locale,
    statusLabel: (status) => STATUS_LABEL[locale]?.[status] ?? status,
    countryLabel: (code) => new Intl.DisplayNames([locale], { type: 'region' }).of(code) ?? code,
  }
}

const NL_LABELS = labelsFor('nl-NL')
const DE_LABELS = labelsFor('de-DE')

describe('queueSort', () => {
  it('sorts by organisation name ascending, then descending', () => {
    const rows = [
      request({ id: 'a', legalName: 'Zed Transport' }),
      request({ id: 'b', legalName: 'Acme Logistics' }),
      request({ id: 'c', legalName: 'Middlefield BV' }),
    ]
    const asc: SortState = { key: 'organisation', direction: 'asc' }
    expect(namesOf(sortRequests(rows, asc, NL_LABELS))).toEqual(['Acme Logistics', 'Middlefield BV', 'Zed Transport'])

    const desc: SortState = { key: 'organisation', direction: 'desc' }
    expect(namesOf(sortRequests(rows, desc, NL_LABELS))).toEqual(['Zed Transport', 'Middlefield BV', 'Acme Logistics'])
  })

  it('orders organisation names locale-aware (case- and accent-insensitive)', () => {
    const rows = [
      request({ id: 'a', legalName: 'école Transport' }),
      request({ id: 'b', legalName: 'acme Logistics' }),
      request({ id: 'c', legalName: 'Zed BV' }),
    ]
    const asc: SortState = { key: 'organisation', direction: 'asc' }
    expect(namesOf(sortRequests(rows, asc, NL_LABELS))).toEqual(['acme Logistics', 'école Transport', 'Zed BV'])
  })

  it('sorts by country on the raw code when raw and label order agree', () => {
    const rows = [
      request({ id: 'a', intakeCountry: 'NL' }),
      request({ id: 'b', intakeCountry: 'BE' }),
      request({ id: 'c', intakeCountry: 'DE' }),
    ]
    const asc: SortState = { key: 'country', direction: 'asc' }
    expect(sortRequests(rows, asc, NL_LABELS).map((r) => r.intakeCountry)).toEqual(['BE', 'DE', 'NL'])
  })

  it('sorts by country on the localized label, not the raw ISO code, when they diverge (nl-NL)', () => {
    // Raw ISO order: CH < DE. Dutch region names: "Duitsland" (DE) < "Zwitserland" (CH) — inverted.
    const rows = [
      request({ id: 'de', intakeCountry: 'DE' }),
      request({ id: 'ch', intakeCountry: 'CH' }),
    ]
    expect(NL_LABELS.countryLabel('DE')).toBe('Duitsland')
    expect(NL_LABELS.countryLabel('CH')).toBe('Zwitserland')

    const asc: SortState = { key: 'country', direction: 'asc' }
    expect(sortRequests(rows, asc, NL_LABELS).map((r) => r.id)).toEqual(['de', 'ch'])

    const desc: SortState = { key: 'country', direction: 'desc' }
    expect(sortRequests(rows, desc, NL_LABELS).map((r) => r.id)).toEqual(['ch', 'de'])
  })

  it('sorts the same divergent rows differently under a different locale (de-DE)', () => {
    // GB vs CH genuinely reverses between locales:
    // nl-NL: "Verenigd Koninkrijk" (GB) < "Zwitserland" (CH) -> GB, CH.
    // de-DE: "Schweiz" (CH) < "Vereinigtes Königreich" (GB) -> CH, GB.
    expect(NL_LABELS.countryLabel('GB')).toBe('Verenigd Koninkrijk')
    expect(NL_LABELS.countryLabel('CH')).toBe('Zwitserland')
    expect(DE_LABELS.countryLabel('CH')).toBe('Schweiz')
    expect(DE_LABELS.countryLabel('GB')).toBe('Vereinigtes Königreich')

    const rows = [
      request({ id: 'ch', intakeCountry: 'CH' }),
      request({ id: 'gb', intakeCountry: 'GB' }),
    ]
    const asc: SortState = { key: 'country', direction: 'asc' }
    expect(sortRequests(rows, asc, NL_LABELS).map((r) => r.id)).toEqual(['gb', 'ch'])
    expect(sortRequests(rows, asc, DE_LABELS).map((r) => r.id)).toEqual(['ch', 'gb'])
  })

  it('sorts by reference (id)', () => {
    const rows = [request({ id: 'ccccc' }), request({ id: 'aaaaa' }), request({ id: 'bbbbb' })]
    const asc: SortState = { key: 'reference', direction: 'asc' }
    expect(sortRequests(rows, asc, NL_LABELS).map((r) => r.id)).toEqual(['aaaaa', 'bbbbb', 'ccccc'])
  })

  it('sorts by status on the localized label when raw enum and label order happen to agree', () => {
    // Both raw enum order and Dutch label order put these three the same way:
    // Declined < NeedsReview < SentBack; "Afgewezen" < "In beoordeling" < "Teruggestuurd".
    const rows = [
      request({ id: 'review', status: 'NeedsReview' }),
      request({ id: 'declined', status: 'Declined' }),
      request({ id: 'sentBack', status: 'SentBack' }),
    ]
    const asc: SortState = { key: 'status', direction: 'asc' }
    expect(sortRequests(rows, asc, NL_LABELS).map((r) => r.id)).toEqual(['declined', 'review', 'sentBack'])
  })

  it('sorts by status on the localized label, not the raw enum, when they diverge (nl-NL)', () => {
    // Raw enum order: Approved < Created < NeedsReview.
    // Dutch labels: "Aangemaakt" (Created) < "Goedgekeurd" (Approved) < "In beoordeling" (NeedsReview) — inverted.
    const rows = [
      request({ id: 'approved', status: 'Approved' }),
      request({ id: 'created', status: 'Created' }),
      request({ id: 'review', status: 'NeedsReview' }),
    ]
    const asc: SortState = { key: 'status', direction: 'asc' }
    expect(sortRequests(rows, asc, NL_LABELS).map((r) => r.id)).toEqual(['created', 'approved', 'review'])
  })

  it('sorts by status on the localized label, not the raw enum, when they diverge (de-DE)', () => {
    // Raw enum order: Cancelled < Declined < InProgress.
    // German labels: "Abgelehnt" (Declined) < "Storniert" (Cancelled) <
    // "Wird ausgefüllt" (InProgress) — Cancelled and Declined swap.
    expect(DE_LABELS.statusLabel('Cancelled')).toBe('Storniert')
    expect(DE_LABELS.statusLabel('Declined')).toBe('Abgelehnt')
    expect(DE_LABELS.statusLabel('InProgress')).toBe('Wird ausgefüllt')

    const rows = [
      request({ id: 'cancelled', status: 'Cancelled' }),
      request({ id: 'declined', status: 'Declined' }),
      request({ id: 'inProgress', status: 'InProgress' }),
    ]
    const asc: SortState = { key: 'status', direction: 'asc' }
    expect(sortRequests(rows, asc, DE_LABELS).map((r) => r.id)).toEqual(['declined', 'cancelled', 'inProgress'])
  })

  it('sorts by last activity, falling back to submittedAt when updatedAt is absent', () => {
    const rows = [
      request({ id: 'a', updatedAt: '2026-08-05T00:00:00Z', submittedAt: null }),
      request({ id: 'b', updatedAt: null, submittedAt: '2026-08-01T00:00:00Z' }),
      request({ id: 'c', updatedAt: '2026-08-03T00:00:00Z', submittedAt: null }),
    ]
    const asc: SortState = { key: 'lastActivity', direction: 'asc' }
    expect(sortRequests(rows, asc, NL_LABELS).map((r) => r.id)).toEqual(['b', 'c', 'a'])
  })

  it('sorts by creation time, which every request has, whatever its submit time', () => {
    const rows = [
      request({ id: 'a', createdAt: '2026-08-05T00:00:00Z', submittedAt: null }),
      request({ id: 'b', createdAt: '2026-08-01T00:00:00Z', submittedAt: '2026-08-09T00:00:00Z' }),
      request({ id: 'c', createdAt: '2026-08-03T00:00:00Z', submittedAt: null }),
    ]
    const asc: SortState = { key: 'created', direction: 'asc' }
    expect(sortRequests(rows, asc, NL_LABELS).map((r) => r.id)).toEqual(['b', 'c', 'a'])
    const desc: SortState = { key: 'created', direction: 'desc' }
    expect(sortRequests(rows, desc, NL_LABELS).map((r) => r.id)).toEqual(['a', 'c', 'b'])
  })

  it('always sorts a request missing the sorted field to the end, in either direction', () => {
    const rows = [
      request({ id: 'a', intakeCountry: 'NL' }),
      request({ id: 'b', intakeCountry: null }),
      request({ id: 'c', intakeCountry: 'BE' }),
    ]
    const asc: SortState = { key: 'country', direction: 'asc' }
    expect(sortRequests(rows, asc, NL_LABELS).map((r) => r.id)).toEqual(['c', 'a', 'b'])

    const desc: SortState = { key: 'country', direction: 'desc' }
    expect(sortRequests(rows, desc, NL_LABELS).map((r) => r.id)).toEqual(['a', 'c', 'b'])
  })

  it('breaks a tie stably by id, so equal values never reorder arbitrarily', () => {
    const rows = [
      request({ id: 'zzzz', legalName: 'Same Name' }),
      request({ id: 'aaaa', legalName: 'Same Name' }),
    ]
    const asc: SortState = { key: 'organisation', direction: 'asc' }
    expect(sortRequests(rows, asc, NL_LABELS).map((r) => r.id)).toEqual(['aaaa', 'zzzz'])
  })

  it('does not mutate the input array', () => {
    const rows = [request({ id: 'b', legalName: 'B' }), request({ id: 'a', legalName: 'A' })]
    const original = [...rows]
    sortRequests(rows, { key: 'organisation', direction: 'asc' }, NL_LABELS)
    expect(rows).toEqual(original)
  })

  it('resolves each row status label at most once (decorate-sort-undecorate), not per comparison', () => {
    const n = 12
    const statuses: AdminOnboardingRequest['status'][] = [
      'Created',
      'InProgress',
      'SentBack',
      'NeedsReview',
      'Approved',
      'Declined',
      'Cancelled',
    ]
    const rows = Array.from({ length: n }, (_, i) =>
      request({ id: String(i).padStart(2, '0'), status: statuses[i % statuses.length] }),
    )
    const statusLabel = vi.fn((status: string) => status)
    const labels: QueueSortLabels = { ...NL_LABELS, statusLabel }
    sortRequests(rows, { key: 'status', direction: 'asc' }, labels)
    expect(statusLabel).toHaveBeenCalledTimes(n)
  })

  it('resolves each row country label at most once (decorate-sort-undecorate), not per comparison', () => {
    const n = 12
    const codes = ['NL', 'BE', 'DE', 'FR', 'GB', 'CH', 'IT', 'ES', 'PT', 'AT', 'SE', 'NO']
    const rows = Array.from({ length: n }, (_, i) => request({ id: String(i).padStart(2, '0'), intakeCountry: codes[i] }))
    const countryLabel = vi.fn((code: string) => code)
    const labels: QueueSortLabels = { ...NL_LABELS, countryLabel }
    sortRequests(rows, { key: 'country', direction: 'asc' }, labels)
    expect(countryLabel).toHaveBeenCalledTimes(n)
  })

  it('skips resolving the label for rows missing the sorted field, which still sort last in both directions', () => {
    const countryLabel = vi.fn((code: string) => code)
    const labels: QueueSortLabels = { ...NL_LABELS, countryLabel }
    const rows = [
      request({ id: 'a', intakeCountry: 'NL' }),
      request({ id: 'b', intakeCountry: null }),
      request({ id: 'c', intakeCountry: 'BE' }),
    ]
    const asc: SortState = { key: 'country', direction: 'asc' }
    expect(sortRequests(rows, asc, labels).map((r) => r.id)).toEqual(['c', 'a', 'b'])
    expect(countryLabel).not.toHaveBeenCalledWith(null)

    countryLabel.mockClear()
    const desc: SortState = { key: 'country', direction: 'desc' }
    expect(sortRequests(rows, desc, labels).map((r) => r.id)).toEqual(['a', 'c', 'b'])
    expect(countryLabel).not.toHaveBeenCalledWith(null)
  })

  describe('SORT_KEY_CONFIG exhaustiveness', () => {
    // The real guard is the `Record<SortKey, SortKeyConfig>` annotation on the
    // table itself: it rejects a missing key, an extra key, and an entry that
    // omits `label` or `collate`. These runtime assertions are the backstop
    // for the one gap that guard has — vitest transpiles without type
    // checking, so a run that never invokes `vue-tsc` sees none of it. Keep
    // them expressed over `SORT_KEYS`, not over a hardcoded list, or they
    // stop tracking the union they exist to police.
    it('has exactly one table entry per SortKey, no more and no fewer', () => {
      expect(SORT_KEYS.every((key) => key in SORT_KEY_CONFIG)).toBe(true)
      expect(Object.keys(SORT_KEY_CONFIG).length).toBe(SORT_KEYS.length)
    })

    it('forces every key to state its label resolver and its collation', () => {
      for (const key of SORT_KEYS) {
        const config = SORT_KEY_CONFIG[key]
        expect(['status', 'country', 'none']).toContain(config.label)
        expect(['locale', 'raw']).toContain(config.collate)
      }
    })
  })
})

describe('created / lastActivity accessors', () => {
  it('fall back to submittedAt for the last update when the request was never updated', () => {
    const base = request({ createdAt: '2026-08-01T00:00:00Z', updatedAt: null, submittedAt: '2026-08-02T00:00:00Z' })
    expect(created(base)).toBe('2026-08-01T00:00:00Z')
    expect(lastActivity(base)).toBe('2026-08-02T00:00:00Z')
  })

  it('prefer createdAt and updatedAt when present', () => {
    const row = request({ createdAt: '2026-08-01T00:00:00Z', updatedAt: '2026-08-05T00:00:00Z', submittedAt: '2026-08-02T00:00:00Z' })
    expect(created(row)).toBe('2026-08-01T00:00:00Z')
    expect(lastActivity(row)).toBe('2026-08-05T00:00:00Z')
  })
})
