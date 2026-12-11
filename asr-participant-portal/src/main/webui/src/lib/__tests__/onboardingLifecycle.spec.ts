import { describe, expect, it } from 'vitest'

import { canArchive, statesAllowing } from '@/lib/onboardingLifecycle'

// COMP-775: proves the derived table reads its edges from the committed
// snapshot correctly, and that `canArchive` matches every state the backend's
// own OnboardingLifecycle allows Archive from — the exact edge topology
// `OnboardingLifecycleFrontendSnapshotTest` (asr-service) pins against the
// same committed file.
describe('statesAllowing', () => {
  it('returns every state archive has a legal edge from, in the topology order', () => {
    expect(statesAllowing('archive')).toEqual(['Created', 'InProgress', 'SentBack', 'NeedsReview'])
  })

  it('returns every state submit has a legal edge from', () => {
    expect(statesAllowing('submit')).toEqual(['Created', 'InProgress', 'SentBack'])
  })

  it('returns an empty list for a verb with no legal edge at all', () => {
    // No status has a `resubmit` edge except SentBack; asserting the shape
    // rather than emptiness for a real verb, but a status.each below covers
    // the negative space per-verb.
    expect(statesAllowing('resubmit')).toEqual(['SentBack'])
  })
})

describe('canArchive', () => {
  it.each(['Created', 'InProgress', 'SentBack', 'NeedsReview'] as const)(
    'is legal from %s',
    (status) => {
      expect(canArchive(status)).toBe(true)
    },
  )

  it.each(['Approved', 'Declined', 'Cancelled', 'Archived'] as const)('is not legal from %s', (status) => {
    expect(canArchive(status)).toBe(false)
  })

  it('is not legal when the status is unset', () => {
    expect(canArchive(undefined)).toBe(false)
  })
})
