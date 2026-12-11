import { describe, expect, it } from 'vitest'

import type { OnboardingRequest } from '@/data'

import { awaitsApplicantAnswer, buildNavEntries } from '@basic-data-infrastructure/participant-portal/composables/useNavEntries.ts'

/**
 * What the signed-in shell shows is a pure decision over
 * { participantCount, awaitingAnswerCount }; testing the builder directly is the
 * seam, so the shell renders the decision without re-deciding anything.
 */
describe('buildNavEntries', () => {
  it('gives an applicant with no accepted organisation the topbar only, with no sidebar', () => {
    const nav = buildNavEntries({ participantCount: 0, awaitingAnswerCount: 0 })

    expect(nav.showSidebar).toBe(false)
    expect(nav.sidebarEntries).toEqual([])
  })

  it('gives a participant the sidebar, in the order Overview, Organisation, Systems', () => {
    const nav = buildNavEntries({ participantCount: 1, awaitingAnswerCount: 0 })

    expect(nav.showSidebar).toBe(true)
    expect(nav.sidebarEntries.map((entry) => [entry.key, entry.to])).toEqual([
      ['overview', '/participant'],
      ['profile', '/participant/profile'],
      ['systems', '/participant/systems'],
    ])
    expect(nav.sidebarEntries.map((entry) => entry.icon)).toEqual(['overview', 'organisation', 'systems'])
    expect(nav.sidebarEntries.map((entry) => entry.labelKey)).toEqual([
      'participant.nav.overview',
      'participant.nav.profile',
      'participant.nav.systems',
    ])
  })

  it('shows the Requests dot for a participant with a request awaiting their answer', () => {
    const nav = buildNavEntries({ participantCount: 1, awaitingAnswerCount: 1 })

    expect(nav.requests.dot).toBe(true)
  })

  it('shows no Requests dot for a participant when no request awaits their answer', () => {
    const nav = buildNavEntries({ participantCount: 1, awaitingAnswerCount: 0 })

    expect(nav.requests.dot).toBe(false)
  })

  it('shows the Requests icon and its dot to an applicant with no organisation too', () => {
    const nav = buildNavEntries({ participantCount: 0, awaitingAnswerCount: 2 })

    expect(nav.requests).toMatchObject({ to: '/my-requests', testId: 'nav-my-requests', dot: true })
  })

  it('keeps the sidebar entries on the routes that stay inside their section', () => {
    const { sidebarEntries } = buildNavEntries({ participantCount: 1, awaitingAnswerCount: 0 })

    expect(sidebarEntries.find((entry) => entry.key === 'systems')?.activeRouteNames).toEqual([
      'participant-systems',
      'system-detail',
    ])
  })
})

describe('awaitsApplicantAnswer', () => {
  it('is true for a SentBack request', () => {
    expect(awaitsApplicantAnswer({ id: 'r', status: 'SentBack' } as OnboardingRequest)).toBe(true)
  })

  // The explicit marker lights the dot; the Created status alone does not,
  // because an ordinary Created request is promoted on the owner's first read
  // and waits for no answer.
  it('is true for a request awaiting holder confirmation', () => {
    expect(
      awaitsApplicantAnswer({
        id: 'r',
        status: 'Created',
        awaitingHolderConfirmation: true,
      } as OnboardingRequest),
    ).toBe(true)
  })

  it('is false for a Created request that is not awaiting holder confirmation', () => {
    expect(
      awaitsApplicantAnswer({
        id: 'r',
        status: 'Created',
        awaitingHolderConfirmation: false,
      } as OnboardingRequest),
    ).toBe(false)
  })

  it.each(['InProgress', 'NeedsReview', 'Approved', 'Declined', 'Cancelled'] as const)(
    'is false for a %s request',
    (status) => {
      expect(awaitsApplicantAnswer({ id: 'r', status } as OnboardingRequest)).toBe(false)
    },
  )
})
