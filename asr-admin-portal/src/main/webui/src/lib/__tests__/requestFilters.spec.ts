import { describe, expect, it } from 'vitest'

import type { AdminOnboardingRequest, OnboardingStatus } from '@/data'
import * as wire from '@/data/mock/wire'
import {
  emptyFilters,
  factsOf,
  isInList,
  canGetReminder,
  isRemindable,
  passes,
  reminderMatches,
  STATUS_GROUPS,
  requestOwner,
  startFilters,
  type RequestFilters,
} from '../requestFilters'

const NOW = new Date('2026-11-13T12:00:00Z')
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 24 * 60 * 60 * 1000).toISOString()

const request = (overrides: Partial<AdminOnboardingRequest> = {}): AdminOnboardingRequest =>
  wire.adminOnboardingRequest({
    id: '11111111-2222-3333-4444-555555555555',
    status: 'Created',
    createdAt: daysAgo(1),
    updatedAt: daysAgo(1),
    applicantEmail: 'applicant@example.test',
    ...overrides,
  })

const facts = (overrides: Partial<AdminOnboardingRequest> = {}) => factsOf(request(overrides), NOW)
const filters = (overrides: Partial<RequestFilters>): RequestFilters => ({ ...emptyFilters(), ...overrides })

describe('request responsibility', () => {
  it.each(['GREEN', 'ATTENTION', 'RED', 'WAITING', null] as const)(
    'requires the same admin assessment for check outcome %s', (rollup) => {
      expect(requestOwner(request({ status: 'NeedsReview', rollup }))).toBe('admin')
      expect(passes(facts({ status: 'NeedsReview', rollup }), filters({ owner: new Set(['admin']) }), NOW)).toBe(true)
    },
  )

  it.each(['Created', 'InProgress', 'SentBack'] as const)(
    'keeps a %s request with the applicant even when overdue or reminded', (status) => {
      const overdue = facts({ status, updatedAt: daysAgo(30), lastReminderAt: daysAgo(1) })
      expect(overdue.owner).toBe('applicant')
      expect(passes(overdue, filters({ owner: new Set(['admin']) }), NOW)).toBe(false)
      expect(passes(overdue, filters({ owner: new Set(['applicant']) }), NOW)).toBe(true)
    },
  )

  it.each(['Approved', 'Declined', 'Cancelled', 'Archived'] as const)('has nobody act on a %s request', (status) => {
    expect(requestOwner(request({ status }))).toBeNull()
    expect(passes(facts({ status }), filters({ owner: new Set(['admin', 'applicant']) }), NOW)).toBe(false)
  })

  it('opens with all list statuses visible and no responsibility shortcut selected', () => {
    for (const status of ['Created', 'InProgress', 'SentBack', 'NeedsReview', 'Declined', 'Cancelled', 'Archived'] as const) {
      expect(passes(facts({ status }), startFilters(), NOW)).toBe(true)
    }
  })

  it('combines responsibility with status, with a removable responsibility filter', () => {
    const sentBack = facts({ status: 'SentBack' })
    expect(passes(sentBack, filters({ owner: new Set(['applicant']), status: new Set(['SentBack']) }), NOW)).toBe(true)
    expect(passes(sentBack, filters({ owner: new Set(['admin']), status: new Set(['SentBack']) }), NOW)).toBe(false)
    expect(passes(sentBack, filters({ status: new Set(['SentBack']) }), NOW)).toBe(true)
  })
})

describe('the list’s statuses', () => {
  it('offers every status in the Status filter except Approved, each once', () => {
    const offered = STATUS_GROUPS.flatMap(([, statuses]) => statuses)
    expect(new Set(offered).size).toBe(offered.length)
    expect(offered).not.toContain('Approved')
    expect(offered).toEqual(expect.arrayContaining(['NeedsReview', 'Created', 'InProgress', 'SentBack', 'Declined', 'Cancelled', 'Archived']))
  })

  it.each([
    ['NeedsReview', true],
    ['Archived', true],
    ['Approved', false],
  ] as const)('keeps a %s request in the list: %s', (status, kept) => {
    expect(isInList(request({ status: status as OnboardingStatus }))).toBe(kept)
  })
})

describe('canGetReminder and isRemindable', () => {
  it.each(['InProgress', 'SentBack'] as const)('reminds a %s request with an applicant email', (status) => {
    expect(isRemindable(request({ status }))).toBe(true)
  })

  it('never reminds a Created request: the applicant has no account to come back to yet', () => {
    expect(canGetReminder(request({ status: 'Created' }))).toBe(false)
    expect(isRemindable(request({ status: 'Created' }))).toBe(false)
  })

  it('offers a reminder without an email, but does not send one: the list says the email is missing', () => {
    const noEmail = request({ status: 'InProgress', applicantEmail: null })

    expect(canGetReminder(noEmail)).toBe(true)
    expect(isRemindable(noEmail)).toBe(false)
  })

  it('leaves out a request in review: it waits on the admin', () => {
    expect(isRemindable(request({ status: 'NeedsReview' }))).toBe(false)
  })

  it('leaves out a closed request', () => {
    expect(isRemindable(request({ status: 'Declined' }))).toBe(false)
  })
})

describe('reminderMatches', () => {
  it('sorts reminded requests by how long ago, and finds the ones never reminded', () => {
    const recent = facts({ status: 'InProgress', lastReminderAt: daysAgo(3), updatedAt: daysAgo(3) })
    const older = facts({ status: 'InProgress', lastReminderAt: daysAgo(10), updatedAt: daysAgo(10) })
    const never = facts({ status: 'InProgress' })

    expect([recent, older, never].map((f) => reminderMatches(f, 'recent'))).toEqual([true, false, false])
    expect([recent, older, never].map((f) => reminderMatches(f, 'older'))).toEqual([false, true, false])
    expect([recent, older, never].map((f) => reminderMatches(f, 'never'))).toEqual([false, false, true])
    expect([recent, older, never].map((f) => reminderMatches(f, 'sent'))).toEqual([true, true, false])
  })

  it('never matches a request in review, whatever its reminder history', () => {
    expect(reminderMatches(facts({ status: 'NeedsReview', lastReminderAt: daysAgo(3) }), 'sent')).toBe(false)
  })
})

describe('passes, the date filter', () => {
  it('filters a request not submitted yet on when it was created', () => {
    const unsubmitted = facts({ status: 'Created', submittedAt: null, createdAt: daysAgo(3) })

    expect(passes(unsubmitted, filters({ dateField: 'submitted', datePreset: 'last7' }), NOW)).toBe(true)
    expect(passes(unsubmitted, filters({ dateField: 'submitted', datePreset: 'day', dateFrom: '2026-11-01', dateTo: '2026-11-01' }), NOW)).toBe(false)
  })

  it('combines filters: every active one must match', () => {
    const ready = facts({ status: 'NeedsReview', rollup: 'GREEN', intakeCountry: 'NL' })

    expect(passes(ready, filters({ owner: new Set(['admin']), country: new Set(['NL']) }), NOW)).toBe(true)
    expect(passes(ready, filters({ owner: new Set(['admin']), country: new Set(['DE']) }), NOW)).toBe(false)
  })
})

describe('passes, the date filter boundaries', () => {
  const submitted = facts({ status: 'NeedsReview', rollup: 'GREEN', submittedAt: daysAgo(3), updatedAt: daysAgo(20) })

  it('counts both ends of a custom period, and leaves out the days outside it', () => {
    const on = (dateFrom: string, dateTo: string) => passes(submitted, filters({ datePreset: 'custom', dateFrom, dateTo }), NOW)

    expect(on('2026-11-10', '2026-11-12')).toBe(true)
    expect(on('2026-11-08', '2026-11-10')).toBe(true)
    expect(on('2026-11-11', '2026-11-13')).toBe(false)
    expect(on('2026-11-01', '2026-11-09')).toBe(false)
  })

  it('leaves a period open on the side with no date', () => {
    expect(passes(submitted, filters({ datePreset: 'custom', dateFrom: '2026-11-10', dateTo: '' }), NOW)).toBe(true)
    expect(passes(submitted, filters({ datePreset: 'custom', dateFrom: '', dateTo: '2026-11-09' }), NOW)).toBe(false)
  })

  it('filters on the last change when asked, not on the submit date', () => {
    expect(passes(submitted, filters({ dateField: 'updated', datePreset: 'last7' }), NOW)).toBe(false)
    expect(passes(submitted, filters({ dateField: 'updated', datePreset: 'last30' }), NOW)).toBe(true)
  })

  it('takes the last 7 days up to and including exactly 7 days ago', () => {
    const at = (days: number) => facts({ status: 'NeedsReview', rollup: 'GREEN', submittedAt: daysAgo(days) })

    expect(passes(at(7), filters({ datePreset: 'last7' }), NOW)).toBe(true)
    expect(passes(at(8), filters({ datePreset: 'last7' }), NOW)).toBe(false)
  })

  it('counts whole calendar days, so early on the 7th day back still counts', () => {
    const now = new Date(2026, 10, 13, 23, 0)
    const at = (date: Date) => facts({ status: 'NeedsReview', rollup: 'GREEN', submittedAt: date.toISOString() })

    expect(passes(at(new Date(2026, 10, 6, 0, 30)), filters({ datePreset: 'last7' }), now)).toBe(true)
    expect(passes(at(new Date(2026, 10, 5, 23, 30)), filters({ datePreset: 'last7' }), now)).toBe(false)
  })
})

describe('passes, the other filters', () => {
  it('keeps a request whose status is on, and drops the rest', () => {
    const inReview = facts({ status: 'NeedsReview', rollup: 'GREEN' })

    expect(passes(inReview, filters({ status: new Set(['NeedsReview']) }), NOW)).toBe(true)
    expect(passes(inReview, filters({ status: new Set(['InProgress']) }), NOW)).toBe(false)
  })

  it('keeps a request that shows any of the chosen markers', () => {
    const flagged = facts({ status: 'NeedsReview', rollup: 'GREEN', flaggedAt: daysAgo(1) })

    expect(passes(flagged, filters({ markers: new Set(['new', 'flagged']) }), NOW)).toBe(true)
    expect(passes(flagged, filters({ markers: new Set(['new']) }), NOW)).toBe(false)
  })

  it('keeps an Overdue request: past its status threshold, live, and only once the threshold is known', () => {
    const threshold = () => 7
    const quiet = request({ status: 'InProgress', updatedAt: daysAgo(10) })
    const onOverdue = filters({ markers: new Set(['overdue']) })

    expect(passes(factsOf(quiet, NOW, threshold), onOverdue, NOW)).toBe(true)
    expect(passes(factsOf(request({ status: 'InProgress', updatedAt: daysAgo(3) }), NOW, threshold), onOverdue, NOW)).toBe(false)
    expect(passes(factsOf(request({ status: 'Cancelled', updatedAt: daysAgo(10) }), NOW, threshold), onOverdue, NOW)).toBe(false)
    expect(passes(factsOf(quiet, NOW), onOverdue, NOW)).toBe(false)
  })

  it('ignores the filter it is told to skip, so a menu counts what its own options would show', () => {
    const german = facts({ status: 'NeedsReview', rollup: 'GREEN', intakeCountry: 'DE' })
    const dutchOnly = filters({ country: new Set(['NL']), owner: new Set(['admin']) })

    expect(passes(german, dutchOnly, NOW)).toBe(false)
    expect(passes(german, dutchOnly, NOW, 'country')).toBe(true)
    expect(passes(german, dutchOnly, NOW, 'owner')).toBe(false)
  })
})
