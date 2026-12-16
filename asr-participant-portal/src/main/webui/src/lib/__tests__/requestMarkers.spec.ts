import { describe, expect, it } from 'vitest'

import type { AdminOnboardingRequest } from '@/data'
import {
  isArchivable,
  isDeletable,
  isFlagged,
  isNew,
  isOpenStatus,
  isOverdue,
  isReminderEligible,
  isSendBackEligible,
} from '@/lib/requestMarkers'
import { FILTERABLE_STATUSES, TERMINAL_STATUSES } from '@/lib/requestQueue'
import * as wire from '@/data/mock/wire'

const NOW = new Date('2026-08-10T12:00:00Z')
const DAY_MS = 24 * 60 * 60 * 1000
const isoAgo = (days: number) => new Date(NOW.getTime() - days * DAY_MS).toISOString()

const request = (overrides: Partial<AdminOnboardingRequest>): AdminOnboardingRequest => wire.adminOnboardingRequest({
  id: '99999999-9999-9999-9999-999999999999',
  status: 'NeedsReview',
  createdAt: isoAgo(30),
  ...overrides,
})

describe('isOpenStatus', () => {
  it.each(['Created', 'InProgress', 'SentBack', 'NeedsReview'] as const)(
    'treats %s as live',
    (status) => {
      expect(isOpenStatus(request({ status }))).toBe(true)
    },
  )

  it.each(['Approved', 'Declined', 'Cancelled'] as const)('treats %s as not live', (status) => {
    expect(isOpenStatus(request({ status }))).toBe(false)
  })
})

/**
 * `requestMarkers.ts`'s open/closed classification (backed by the
 * `Record<OnboardingStatus, ...>`-typed `STATUS_OPENNESS`) and
 * `requestQueue.ts`'s `STATUS_META`-derived `TERMINAL_STATUSES` are two
 * independent, hand-maintained readings of the same backend vocabulary. A
 * compiler exhaustiveness check alone cannot catch the two disagreeing on a
 * status both files already know about, so this asserts them equal for
 * every status the generated `OnboardingStatus` union carries — the failure
 * names the exact status the two files disagree on.
 */
describe('isOpenStatus / TERMINAL_STATUSES agreement', () => {
  it.each(FILTERABLE_STATUSES)('classifies %s the same way requestQueue.ts marks it terminal', (status) => {
    const expectedOpen = !TERMINAL_STATUSES.includes(status)
    expect(isOpenStatus(request({ status }))).toBe(expectedOpen)
  })
})

describe('isOverdue', () => {
  it('flags a Created request that has never been submitted, aged against createdAt', () => {
    const r = request({ status: 'Created', createdAt: isoAgo(8), submittedAt: undefined, updatedAt: undefined })
    expect(isOverdue(r, NOW, 7)).toBe(true)
  })

  it('clears the marker the moment any activity (updatedAt) lands, even on an old request', () => {
    const r = request({
      status: 'Created',
      createdAt: isoAgo(30),
      submittedAt: undefined,
      updatedAt: isoAgo(0),
    })
    expect(isOverdue(r, NOW, 7)).toBe(false)
  })

  it('ages a submitted-but-untouched request against submittedAt, not createdAt', () => {
    const r = request({
      status: 'NeedsReview',
      createdAt: isoAgo(30),
      submittedAt: isoAgo(8),
      updatedAt: undefined,
    })
    expect(isOverdue(r, NOW, 7)).toBe(true)
  })

  it('is not overdue exactly at the 7-day boundary (threshold 7)', () => {
    const r = request({ status: 'NeedsReview', createdAt: isoAgo(30), submittedAt: isoAgo(7) })
    expect(isOverdue(r, NOW, 7)).toBe(false)
  })

  it('is overdue just past the 7-day boundary (threshold 7)', () => {
    const r = request({ status: 'NeedsReview', createdAt: isoAgo(30), submittedAt: isoAgo(7.01) })
    expect(isOverdue(r, NOW, 7)).toBe(true)
  })

  // Proves the threshold is a real parameter, not a relocated constant: the
  // exact same request is NOT overdue at threshold 7 but IS overdue at a
  // tighter threshold of 3 — this fails if `isOverdue` silently ignores its
  // third argument.
  it('is not overdue at threshold 7 but is overdue at a tighter threshold of 3, for the same request', () => {
    const r = request({ status: 'NeedsReview', createdAt: isoAgo(30), submittedAt: isoAgo(5) })
    expect(isOverdue(r, NOW, 7)).toBe(false)
    expect(isOverdue(r, NOW, 3)).toBe(true)
  })

  it('is not overdue exactly at a 3-day boundary', () => {
    const r = request({ status: 'NeedsReview', createdAt: isoAgo(30), submittedAt: isoAgo(3) })
    expect(isOverdue(r, NOW, 3)).toBe(false)
  })

  it('is overdue just past a 3-day boundary', () => {
    const r = request({ status: 'NeedsReview', createdAt: isoAgo(30), submittedAt: isoAgo(3.01) })
    expect(isOverdue(r, NOW, 3)).toBe(true)
  })

  it.each(['Approved', 'Declined', 'Cancelled'] as const)(
    'never flags a closed %s request, however old',
    (status) => {
      const r = request({ status, createdAt: isoAgo(60), submittedAt: isoAgo(60), updatedAt: isoAgo(60) })
      expect(isOverdue(r, NOW, 7)).toBe(false)
    },
  )

  it('is not overdue when fresh', () => {
    const r = request({ status: 'NeedsReview', createdAt: isoAgo(1), submittedAt: isoAgo(1) })
    expect(isOverdue(r, NOW, 7)).toBe(false)
  })
})

describe('isFlagged', () => {
  it('is false when flaggedAt is absent', () => {
    const r = request({ flaggedAt: undefined })
    expect(isFlagged(r)).toBe(false)
  })

  it('is true once flaggedAt is stamped', () => {
    const r = request({ flaggedAt: isoAgo(1), flaggedReason: 'Needs a second look' })
    expect(isFlagged(r)).toBe(true)
  })

  it.each(['Approved', 'Declined', 'Cancelled'] as const)(
    'stays true on a closed %s request — flag is orthogonal to status, unlike Overdue',
    (status) => {
      const r = request({ status, flaggedAt: isoAgo(1) })
      expect(isFlagged(r)).toBe(true)
    },
  )
})

describe('isReminderEligible', () => {
  it.each(['Created', 'InProgress', 'SentBack', 'NeedsReview'] as const)(
    'is eligible for a live %s request',
    (status) => {
      expect(isReminderEligible(request({ status }))).toBe(true)
    },
  )

  // Archiving belongs to the closed set, so Archived is refused for exactly
  // the reason Declined is — there is no second condition.
  it.each(['Approved', 'Declined', 'Cancelled', 'Archived'] as const)(
    'is not eligible for a closed %s request',
    (status) => {
      expect(isReminderEligible(request({ status }))).toBe(false)
    },
  )
})

describe('isNew', () => {
  it('is new: a Created request never touched', () => {
    const r = request({ status: 'Created', createdAt: isoAgo(1), updatedAt: undefined })
    expect(isNew(r)).toBe(true)
  })

  it('clears once updatedAt moves past createdAt', () => {
    const r = request({ status: 'Created', createdAt: isoAgo(1), updatedAt: isoAgo(0) })
    expect(isNew(r)).toBe(false)
  })

  it('clears once the request is flagged, even though flagging never stamps updatedAt', () => {
    const r = request({ status: 'Created', createdAt: isoAgo(1), updatedAt: undefined, flaggedAt: isoAgo(0) })
    expect(isNew(r)).toBe(false)
  })

  it('clears once a reminder has been sent, even though reminding never stamps updatedAt', () => {
    const r = request({ status: 'Created', createdAt: isoAgo(1), updatedAt: undefined, lastReminderAt: isoAgo(0) })
    expect(isNew(r)).toBe(false)
  })

  it('is not new once submitted (status has moved off Created)', () => {
    const r = request({ status: 'NeedsReview', createdAt: isoAgo(1), submittedAt: isoAgo(0), updatedAt: undefined })
    expect(isNew(r)).toBe(false)
  })

  it.each(['InProgress', 'SentBack', 'NeedsReview', 'Approved', 'Declined', 'Cancelled'] as const)(
    'is never new for a %s status',
    (status) => {
      const r = request({ status, createdAt: isoAgo(1), updatedAt: undefined })
      expect(isNew(r)).toBe(false)
    },
  )
})

describe('isSendBackEligible', () => {
  it('is eligible only for NeedsReview', () => {
    expect(isSendBackEligible(request({ status: 'NeedsReview' }))).toBe(true)
  })

  it.each(['Created', 'InProgress', 'SentBack', 'Approved', 'Declined', 'Cancelled'] as const)(
    'is not eligible for %s',
    (status) => {
      expect(isSendBackEligible(request({ status }))).toBe(false)
    },
  )

  it('is not eligible when any one identifier is rejected, even among valid ones', () => {
    const identifiers = [
      wire.identifier({ id: 'aaaa0000-0000-0000-0000-000000000001', label: 'KvK 68750110', identifierUri: { scheme: { value: 'urn:iso6523:0106' }, value: '68750110' }, validationStatus: 'Verified' }),
      wire.identifier({ id: 'aaaa0000-0000-0000-0000-000000000002', label: 'KvK 68750110', identifierUri: { scheme: { value: 'urn:iso6523:0106' }, value: '68750110' }, validationStatus: 'Rejected' }),
    ]

    expect(isSendBackEligible(request({ status: 'NeedsReview', identifiers }))).toBe(false)
  })

  it('stays eligible while identifiers are only Pending or Verified', () => {
    const identifiers = [
      wire.identifier({ id: 'aaaa0000-0000-0000-0000-000000000001', label: 'KvK 68750110', identifierUri: { scheme: { value: 'urn:iso6523:0106' }, value: '68750110' }, validationStatus: 'Verified' }),
      wire.identifier({ id: 'aaaa0000-0000-0000-0000-000000000002', label: 'KvK 68750110', identifierUri: { scheme: { value: 'urn:iso6523:0106' }, value: '68750110' }, validationStatus: 'Pending' }),
    ]

    expect(isSendBackEligible(request({ status: 'NeedsReview', identifiers }))).toBe(true)
  })
})

describe('isArchivable / isDeletable', () => {
  it('offers Archive on a row under review — the soft reject sits beside the hard one', () => {
    const r = request({ status: 'NeedsReview' })
    expect(isArchivable(r)).toBe(true)
    expect(isDeletable(r)).toBe(false)
  })

  // COMP-684 widened Archive from `NeedsReview` alone to every open state
  // (COMP-775: read from the backend-derived edge table, not restated here).
  it.each(['Created', 'InProgress', 'SentBack'] as const)('offers Archive on a %s row', (status) => {
    expect(isArchivable(request({ status }))).toBe(true)
  })

  // Archive is a review decision: offering it on an already-decided row would
  // promise a call the backend refuses with 409 — including on Archived itself.
  it.each(['Approved', 'Declined', 'Cancelled', 'Archived'] as const)(
    'never offers Archive on a %s row',
    (status) => {
      expect(isArchivable(request({ status }))).toBe(false)
    },
  )

  it('offers Delete only once the status is Archived', () => {
    expect(isDeletable(request({ status: 'Archived' }))).toBe(true)
  })

  // Not "any closed status": an Approved request admitted a Participant, and a
  // Declined one is the record a later re-application's warning reads.
  it.each(['Approved', 'Declined', 'Cancelled'] as const)(
    'never offers Delete on a %s row, closed though it is',
    (status) => {
      expect(isDeletable(request({ status }))).toBe(false)
    },
  )

  it('never offers Archive or Delete on a status-less row', () => {
    const r = request({ status: undefined })
    expect(isArchivable(r)).toBe(false)
    expect(isDeletable(r)).toBe(false)
  })
})
