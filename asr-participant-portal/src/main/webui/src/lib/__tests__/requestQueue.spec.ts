import { describe, expect, it } from 'vitest'

import type { AdminOnboardingRequest } from '@/data'
import {
  FILTERABLE_STATUSES,
  isArchived,
  isOpen,
  isPendingDecision,
  isRecentlyClosed,
  isTerminal,
  needsAction,
  needsReview,
  requestsInTab,
  STATUS_GUIDE_KEYS,
  tabFor,
  TERMINAL_STATUSES,
  toneFor,
  type StatusTone,
} from '@/lib/requestQueue'

const NOW = new Date('2026-08-10T12:00:00Z')
const DAY_MS = 24 * 60 * 60 * 1000
const daysAgo = (days: number) => new Date(NOW.getTime() - days * DAY_MS).toISOString()

const request = (
  status: AdminOnboardingRequest['status'],
  overrides: Partial<AdminOnboardingRequest> = {},
): AdminOnboardingRequest => ({
  id: '99999999-9999-9999-9999-999999999999',
  status,
  updatedAt: daysAgo(1),
  ...overrides,
})

/**
 * The backend-owned per-status Overdue threshold resolver most of this file's
 * fixtures assume: a flat 7 days for every status, so a
 * shared-constant implementation and a genuinely per-status one both pass
 * these fixtures — the divergent-threshold tests below are what actually
 * distinguishes them.
 */
const flatThreshold = (days: number) => () => days
const THRESHOLD = flatThreshold(7)

describe('requestQueue', () => {
  // The single status source of truth backs the filter, guide and
  // this file's own derived TERMINAL_STATUSES/OPEN_TAB_STATUSES/tab predicates.
  describe('the single status source of truth', () => {
    it('excludes only the documentation-only WAITING from the filterable statuses', () => {
      expect(FILTERABLE_STATUSES).not.toContain('WAITING')
    })

    // Archived is a real status, not a derived marker with no status to filter
    // on, so an admin must be able to filter the queue by it like any other.
    it('includes Archived among the filterable statuses', () => {
      expect(FILTERABLE_STATUSES).toContain('Archived')
    })

    // Exhaustiveness over every real OnboardingStatus is proven at compile time
    // by requestQueue.ts's own `_STATUS_DISPLAY_ORDER_IS_EXHAUSTIVE` check; at
    // runtime this only needs to confirm no status is listed twice.
    it('lists every filterable status exactly once', () => {
      expect(new Set(FILTERABLE_STATUSES).size).toBe(FILTERABLE_STATUSES.length)
    })

    it('flags TERMINAL_STATUSES as exactly the four closed statuses', () => {
      expect([...TERMINAL_STATUSES].sort()).toEqual([
        'Approved',
        'Archived',
        'Cancelled',
        'Declined',
      ])
    })

    it('places Created, InProgress and SentBack in the open-tab set (proven via isOpen/tabFor)', () => {
      for (const status of ['Created', 'InProgress', 'SentBack'] as const) {
        const req = { id: status, status, updatedAt: NOW.toISOString() }
        expect(isOpen(req, NOW, THRESHOLD)).toBe(true)
        expect(tabFor(req, NOW, THRESHOLD)).toBe('open')
      }
      for (const status of ['NeedsReview', 'Approved', 'Declined', 'Cancelled'] as const) {
        expect(
          isOpen({ id: status, status, updatedAt: NOW.toISOString() }, NOW, THRESHOLD),
        ).toBe(false)
      }
    })

    it('includes WAITING (documentation-only) plus every filterable status, plus Archived, in the guide key list', () => {
      expect(STATUS_GUIDE_KEYS).toContain('WAITING')
      expect(STATUS_GUIDE_KEYS).toContain('Archived')
      for (const status of FILTERABLE_STATUSES) {
        expect(STATUS_GUIDE_KEYS).toContain(status)
      }
      expect(new Set(STATUS_GUIDE_KEYS).size).toBe(STATUS_GUIDE_KEYS.length)
    })
  })

  // DELTA-2026086 §5: four saved views, every request lands in exactly one.
  describe('tabFor — the four-tab partition', () => {
    it.each(['Created', 'InProgress', 'SentBack'] as const)(
      'places a fresh %s request in Open',
      (status) => {
        expect(tabFor(request(status), NOW, THRESHOLD)).toBe('open')
      },
    )

    it('places NeedsReview in Needs action', () => {
      expect(tabFor(request('NeedsReview'), NOW, THRESHOLD)).toBe('needsAction')
    })

    it.each(['Created', 'InProgress', 'SentBack'] as const)(
      'promotes an overdue %s out of Open into Needs action',
      (status) => {
        expect(tabFor(request(status, { updatedAt: daysAgo(8) }), NOW, THRESHOLD)).toBe('needsAction')
      },
    )

    it('promotes a request past a tighter injected threshold of 3 that a 7-day threshold would still leave Open', () => {
      const req = request('SentBack', { updatedAt: daysAgo(5) })
      expect(tabFor(req, NOW, flatThreshold(7))).toBe('open')
      expect(tabFor(req, NOW, flatThreshold(3))).toBe('needsAction')
    })

    it.each(['Approved', 'Declined', 'Cancelled'] as const)(
      'places a %s closed within the look-back in Recently closed',
      (status) => {
        expect(tabFor(request(status, { updatedAt: daysAgo(13) }), NOW, THRESHOLD)).toBe('recentlyClosed')
      },
    )

    it.each(['Approved', 'Declined', 'Cancelled'] as const)(
      'places a %s closed beyond the look-back in Archived, with no admin action',
      (status) => {
        expect(tabFor(request(status, { updatedAt: daysAgo(15) }), NOW, THRESHOLD)).toBe('archived')
      },
    )

    // The soft reject reaches the tab through its own status, so it
    // does not wait out the 14-day look-back the other closed statuses do.
    it('places a soft-rejected request in Archived regardless of how recently it closed', () => {
      expect(
        tabFor(request('Archived', { updatedAt: daysAgo(0) }), NOW, THRESHOLD),
      ).toBe('archived')
    })

    // The 13d/15d boundary, at the exact 14-day edge.
    it('keeps a request closed exactly 14 days ago in Recently closed (not yet archived)', () => {
      expect(tabFor(request('Approved', { updatedAt: daysAgo(14) }), NOW, THRESHOLD)).toBe('recentlyClosed')
    })

    it('archives a request closed 14 days and one hour ago', () => {
      const updatedAt = new Date(NOW.getTime() - 14 * DAY_MS - 60 * 60 * 1000).toISOString()
      expect(tabFor(request('Approved', { updatedAt }), NOW, THRESHOLD)).toBe('archived')
    })

    // Regression: the tab counts must sum to the whole register.
    it('sums the four tab counts to the whole register, for any mix of requests', () => {
      const requests: AdminOnboardingRequest[] = [
        request('Created', { id: 'r1' }),
        request('InProgress', { id: 'r2' }),
        request('SentBack', { id: 'r3' }),
        request('SentBack', { id: 'r4', updatedAt: daysAgo(9) }),
        request('NeedsReview', { id: 'r5' }),
        request('Approved', { id: 'r6', updatedAt: daysAgo(2) }),
        request('Declined', { id: 'r7', updatedAt: daysAgo(20) }),
        request('Cancelled', { id: 'r8', updatedAt: daysAgo(0) }),
        request('Archived', { id: 'r9', updatedAt: daysAgo(0) }),
      ]
      const counted = new Set(
        (['needsAction', 'open', 'recentlyClosed', 'archived'] as const).flatMap((tab) =>
          requestsInTab(requests, tab, NOW, THRESHOLD).map((r) => r.id),
        ),
      )
      expect(counted.size).toBe(requests.length)
    })

    // A genuinely per-status resolver, not a flat number — proves
    // each request is aged against ITS OWN status's threshold within the same
    // requestsInTab call. SentBack gets a generous 14-day threshold and
    // NeedsReview a tight 3-day one; a shared-constant regression would
    // either promote both or neither.
    it('ages each request against its own status threshold when thresholds diverge by status', () => {
      const overdueThresholdDaysFor = (status: string | undefined): number =>
        ({ SentBack: 14, NeedsReview: 3 })[status ?? ''] ?? 7

      const staysOpen = request('SentBack', { id: 'r-open', updatedAt: daysAgo(9) })
      const promoted = request('Created', { id: 'r-promoted', updatedAt: daysAgo(8) })

      expect(isOpen(staysOpen, NOW, overdueThresholdDaysFor)).toBe(true)
      expect(needsAction(staysOpen, NOW, overdueThresholdDaysFor)).toBe(false)
      expect(isOpen(promoted, NOW, overdueThresholdDaysFor)).toBe(false)
      expect(needsAction(promoted, NOW, overdueThresholdDaysFor)).toBe(true)

      const counted = new Set(
        (['needsAction', 'open'] as const).flatMap((tab) =>
          requestsInTab([staysOpen, promoted], tab, NOW, overdueThresholdDaysFor).map((r) => r.id),
        ),
      )
      expect(counted).toEqual(new Set(['r-open', 'r-promoted']))
    })
  })

  describe('isTerminal / isPendingDecision / needsReview', () => {
    it.each(['Approved', 'Declined', 'Cancelled'] as const)('counts %s as terminal', (status) => {
      expect(isTerminal(request(status))).toBe(true)
    })

    it.each(['Created', 'InProgress', 'NeedsReview', 'SentBack'] as const)(
      'does not count %s as terminal',
      (status) => {
        expect(isTerminal(request(status))).toBe(false)
      },
    )

    it.each(['NeedsReview', 'SentBack'] as const)('counts %s as pending a decision', (status) => {
      expect(isPendingDecision(request(status))).toBe(true)
    })

    it.each(['Created', 'InProgress', 'Approved', 'Declined', 'Cancelled'] as const)(
      'does not count %s as pending a decision',
      (status) => {
        expect(isPendingDecision(request(status))).toBe(false)
      },
    )

    it('counts only NeedsReview as needing review', () => {
      expect(needsReview(request('NeedsReview'))).toBe(true)
      expect(needsReview(request('SentBack'))).toBe(false)
    })

    it('treats a request without status as neither terminal nor pending nor needing review', () => {
      expect(isTerminal(request(undefined))).toBe(false)
      expect(isPendingDecision(request(undefined))).toBe(false)
      expect(needsReview(request(undefined))).toBe(false)
    })
  })

  describe('isOpen / needsAction / isRecentlyClosed / isArchived', () => {
    it('counts a fresh open-tab status as open, not needing action', () => {
      expect(isOpen(request('SentBack'), NOW, THRESHOLD)).toBe(true)
      expect(needsAction(request('SentBack'), NOW, THRESHOLD)).toBe(false)
    })

    it('promotes an overdue open-tab request into needsAction and out of open', () => {
      const overdue = request('SentBack', { updatedAt: daysAgo(8) })
      expect(isOpen(overdue, NOW, THRESHOLD)).toBe(false)
      expect(needsAction(overdue, NOW, THRESHOLD)).toBe(true)
    })

    // Re-drives both partitions with an injected threshold: the
    // same request sits in Open at 7 days but is promoted to Needs action at
    // a tighter 3-day threshold, proving isOpen/needsAction genuinely read
    // their argument rather than a relocated frontend constant.
    it('re-partitions the same request between Open and Needs action as the injected threshold tightens', () => {
      const req = request('SentBack', { updatedAt: daysAgo(5) })
      expect(isOpen(req, NOW, flatThreshold(7))).toBe(true)
      expect(needsAction(req, NOW, flatThreshold(7))).toBe(false)
      expect(isOpen(req, NOW, flatThreshold(3))).toBe(false)
      expect(needsAction(req, NOW, flatThreshold(3))).toBe(true)
    })

    it('leaves a flagged open-tab request exactly where it was', () => {
      const flagged = request('Created', { updatedAt: daysAgo(0), flaggedAt: daysAgo(0) })
      expect(isOpen(flagged, NOW, THRESHOLD)).toBe(true)
      expect(needsAction(flagged, NOW, THRESHOLD)).toBe(false)
      expect(tabFor(flagged, NOW, THRESHOLD)).toBe('open')
    })

    it('still promotes a flagged request that is ALSO overdue, on the overdue rule alone', () => {
      const both = request('Created', { updatedAt: daysAgo(30), flaggedAt: daysAgo(0) })
      expect(tabFor(both, NOW, THRESHOLD)).toBe('needsAction')
    })

    it('counts a recently closed terminal request as recently closed, not archived', () => {
      const closed = request('Declined', { updatedAt: daysAgo(3) })
      expect(isRecentlyClosed(closed, NOW)).toBe(true)
      expect(isArchived(closed, NOW)).toBe(false)
    })

    it('counts a terminal request closed beyond the look-back as archived, not recently closed', () => {
      const old = request('Cancelled', { updatedAt: daysAgo(15) })
      expect(isArchived(old, NOW)).toBe(true)
      expect(isRecentlyClosed(old, NOW)).toBe(false)
    })

    it('counts a freshly soft-rejected request as archived on its status alone', () => {
      const archived = request('Archived', { updatedAt: daysAgo(0) })
      expect(isArchived(archived, NOW)).toBe(true)
      expect(isRecentlyClosed(archived, NOW)).toBe(false)
    })
  })

  describe('toneFor', () => {
    const CLOSED_TONE_VOCABULARY: readonly StatusTone[] = [
      'neutral',
      'active',
      'warning',
      'info',
      'positive',
      'danger',
    ]

    it.each(FILTERABLE_STATUSES)('assigns %s a tone from the closed vocabulary', (status) => {
      expect(CLOSED_TONE_VOCABULARY).toContain(toneFor(status))
    })

    it('assigns the expected tone to every status', () => {
      expect(toneFor('Created')).toBe('neutral')
      expect(toneFor('InProgress')).toBe('active')
      expect(toneFor('SentBack')).toBe('info')
      expect(toneFor('NeedsReview')).toBe('warning')
      expect(toneFor('Approved')).toBe('positive')
      expect(toneFor('Declined')).toBe('danger')
      expect(toneFor('Cancelled')).toBe('neutral')
    })
  })
})
