import { describe, expect, it } from 'vitest'

import { activityLabelKey } from '@basic-data-infrastructure/admin-portal/lib/participantActivityPresentation.ts'

describe('activityLabelKey', () => {
  it.each([
    ['suspended', 'participantDetail.activity.kind.suspended'],
    ['reactivated', 'participantDetail.activity.kind.reactivated'],
    ['system-suspended', 'participantDetail.activity.kind.systemSuspended'],
    ['system-unsuspended', 'participantDetail.activity.kind.systemUnsuspended'],
  ])('maps the %s kind to its own label key', (kind, key) => {
    expect(activityLabelKey(kind)).toBe(key)
  })

  it('falls back to the neutral label for a kind it does not know', () => {
    expect(activityLabelKey('something-new')).toBe('participantDetail.activity.kind.unknown')
  })

  it('falls back to the neutral label when the event carries no kind', () => {
    expect(activityLabelKey(undefined)).toBe('participantDetail.activity.kind.unknown')
    expect(activityLabelKey('')).toBe('participantDetail.activity.kind.unknown')
  })

  it('does not resolve an inherited object property as a kind', () => {
    expect(activityLabelKey('constructor')).toBe('participantDetail.activity.kind.unknown')
  })
})
