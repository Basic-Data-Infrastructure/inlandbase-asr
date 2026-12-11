import { describe, expect, it } from 'vitest'

import type { OnboardingStatus } from '@/data'
import { FILTERABLE_STATUSES } from '@/lib/requestQueue'
import { presentationFor } from '@/lib/presentationFor'

// COMP-777: proves the single collapsed table is exhaustive over every real
// status for every audience, and pins the exact tone/copy each status/
// audience pair produced before the collapse — a parity check, so nothing
// silently changed while five maps became one.
describe('presentationFor', () => {
  describe('exhaustiveness', () => {
    it.each(FILTERABLE_STATUSES)('returns a defined adminQueue tone for %s', (status) => {
      expect(presentationFor(status, 'adminQueue').tone).toBeDefined()
    })

    it.each(FILTERABLE_STATUSES)('returns a defined adminDetails tone/activity key for %s', (status) => {
      const p = presentationFor(status, 'adminDetails')
      expect(p.tone).toBeDefined()
      expect(p.activityPhraseKey).toBeDefined()
    })

    it.each(FILTERABLE_STATUSES)('returns a defined applicant headline/body for %s', (status) => {
      const p = presentationFor(status, 'applicant')
      expect(p.headlineKey).toBeDefined()
      expect(p.bodyKey).toBeDefined()
    })
  })

  // Pins the old `STATUS_META.tone` values (requestQueue.ts, pre-COMP-777).
  describe('adminQueue tone parity with the old STATUS_META.tone', () => {
    const expected: Record<OnboardingStatus, string> = {
      Created: 'neutral',
      InProgress: 'active',
      SentBack: 'info',
      NeedsReview: 'warning',
      Approved: 'positive',
      Declined: 'danger',
      Cancelled: 'neutral',
      Archived: 'neutral',
    }

    it.each(Object.entries(expected) as [OnboardingStatus, string][])('%s -> %s', (status, tone) => {
      expect(presentationFor(status, 'adminQueue').tone).toBe(tone)
    })
  })

  // Pins the old `APPLICANT_STATUS_PRESENTATION.tone` values (statusPresentation.ts, pre-COMP-777), translated
  // through the reconciled vocabulary: accent->active, review->warning, sentback->info, approved->positive,
  // rejected->danger.
  describe('applicant tone parity with the old APPLICANT_STATUS_PRESENTATION.tone', () => {
    const expected: Record<OnboardingStatus, string> = {
      Created: 'active',
      InProgress: 'active',
      NeedsReview: 'warning',
      SentBack: 'info',
      Approved: 'positive',
      Declined: 'danger',
      Cancelled: 'info',
      Archived: 'info',
    }

    it.each(Object.entries(expected) as [OnboardingStatus, string][])('%s -> %s', (status, tone) => {
      expect(presentationFor(status, 'applicant').tone).toBe(tone)
    })
  })

  // Pins the old `APPLICANT_STATUS_PRESENTATION` headline/body i18n keys verbatim.
  describe('applicant headline/body key parity', () => {
    it.each(FILTERABLE_STATUSES)('%s keeps its old i18n key shape', (status) => {
      const p = presentationFor(status, 'applicant')
      expect(p.headlineKey).toBe(`applicant.appStatus.${status}.headline`)
      expect(p.bodyKey).toBe(`applicant.appStatus.${status}.body`)
    })
  })

  describe('adminDetails banner', () => {
    // NeedsReview is the one status without a banner: the review panel itself says what is pending.
    it('is undefined for NeedsReview', () => {
      expect(presentationFor('NeedsReview', 'adminDetails').banner).toBeUndefined()
    })

    it.each(['Created', 'InProgress'] as const)('carries title and text keys for the open status %s', (status) => {
      const banner = presentationFor(status, 'adminDetails').banner
      expect(banner?.titleKey).toBe(`details.banner.${status === 'Created' ? 'created' : 'inProgress'}.title`)
      expect(banner?.textKey).toBe(`details.banner.${status === 'Created' ? 'created' : 'inProgress'}.text`)
    })

    // The decided statuses each carry a banner.
    it.each(['Approved', 'Declined', 'SentBack'] as const)('is defined for the decided status %s', (status) => {
      expect(presentationFor(status, 'adminDetails').banner).toBeDefined()
    })

    // COMP-777's deliberate resolution of the Archived/Cancelled banner gap: both now carry one too.
    it.each(['Archived', 'Cancelled'] as const)(
      'is defined for %s — the gap this ticket resolves deliberately',
      (status) => {
        const banner = presentationFor(status, 'adminDetails').banner
        expect(banner).toBeDefined()
        expect(banner?.titleKey).toBeTruthy()
        expect(banner?.textKey).toBeTruthy()
      },
    )

    // Archived's banner keeps the exact copy key its old bespoke one-off block used
    // (`t('details.archivedBanner')`), so the rendered sentence does not change.
    it('reuses the pre-COMP-777 archived banner text key', () => {
      expect(presentationFor('Archived', 'adminDetails').banner?.textKey).toBe('details.archivedBanner')
    })
  })
})

// A Cancelled request is either the applicant's own withdrawal or one the account holder refused. The reason picks a
// copy variant inside the Cancelled row; no other status reads it.
describe('presentationFor cancellation reason', () => {
  it('keeps the withdrawal copy for a Cancelled request without a reason', () => {
    expect(presentationFor('Cancelled', 'adminDetails').banner?.titleKey).toBe('details.banner.cancelled.title')
    expect(presentationFor('Cancelled', 'applicant').headlineKey).toBe('applicant.appStatus.Cancelled.headline')
    expect(presentationFor('Cancelled', 'applicant').bodyKey).toBe('applicant.appStatus.Cancelled.body')
  })

  it('picks the holder-declined banner for HolderDeclined', () => {
    const banner = presentationFor('Cancelled', 'adminDetails', 'HolderDeclined').banner
    expect(banner?.titleKey).toBe('details.banner.holderDeclined.title')
    expect(banner?.textKey).toBe('details.banner.holderDeclined.text')
  })

  it('picks the holder-declined applicant keys for HolderDeclined', () => {
    const p = presentationFor('Cancelled', 'applicant', 'HolderDeclined')
    expect(p.headlineKey).toBe('applicant.appStatus.HolderDeclined.headline')
    expect(p.bodyKey).toBe('applicant.appStatus.HolderDeclined.body')
  })

  it('ignores a reason on any status other than Cancelled', () => {
    expect(presentationFor('Declined', 'applicant', 'HolderDeclined').headlineKey).toBe(
      'applicant.appStatus.Declined.headline',
    )
    expect(presentationFor('Declined', 'adminDetails', 'HolderDeclined').banner?.titleKey).toBe(
      'details.banner.declined.title',
    )
  })
})
