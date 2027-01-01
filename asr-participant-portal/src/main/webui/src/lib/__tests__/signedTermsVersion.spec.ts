import { describe, expect, it } from 'vitest'

import { currentTermsSignatures, signedTermsVersion, termsAcceptance } from '@/lib/signedTermsVersion'
import type { Evidence, OnboardingRequest } from '@/data'
import * as wire from '@/data/mock/wire'

const signature = (version: unknown, createdAt: string, supersededAt?: string): Evidence => (wire.evidence({
  validationStatus: 'Pending',
  source: 'ByParticipant',
  id: `sig-${createdAt}`,
  type: 'TermsAndConditionsSignature',
  details: { version },
  createdAt,
  supersededAt: supersededAt ?? null,
}))

const request = (...evidences: Evidence[]): OnboardingRequest => (wire.onboardingRequest({
  id: 'req-1',
  status: 'NeedsReview',
  createdAt: '2026-07-01T09:00:00Z',
  termsAndConditionsSigned: { id: 'tc-signed', validationStatus: 'Pending', evidences },
}))

describe('signedTermsVersion', () => {
  it('returns the version the signature recorded', () => {
    expect(signedTermsVersion(request(signature('2.0.0', '2026-01-01T00:00:00Z')))).toBe('2.0.0')
  })

  it('returns the latest signature’s version, whatever the order', () => {
    const older = signature('1.0.0', '2026-01-01T00:00:00Z')
    const newer = signature('2.0.0', '2026-02-01T00:00:00Z')
    expect(signedTermsVersion(request(older, newer))).toBe('2.0.0')
    expect(signedTermsVersion(request(newer, older))).toBe('2.0.0')
  })

  it('skips a superseded signature even when it is the latest', () => {
    const kept = signature('1.0.0', '2026-01-01T00:00:00Z')
    const superseded = signature('2.0.0', '2026-02-01T00:00:00Z', '2026-03-01T00:00:00Z')
    expect(signedTermsVersion(request(kept, superseded))).toBe('1.0.0')
  })

  it('ignores evidence that is not a terms signature', () => {
    const mandate: Evidence = wire.evidence({ validationStatus: 'Pending', source: 'ByParticipant', id: 'm-1', type: 'Mandate', details: { version: '9.9.9' }, createdAt: '2026-05-01T00:00:00Z' })
    expect(signedTermsVersion(request(mandate))).toBeUndefined()
  })

  it('returns undefined when the version is missing, empty or not a string', () => {
    expect(signedTermsVersion(request(signature(undefined, '2026-01-01T00:00:00Z')))).toBeUndefined()
    expect(signedTermsVersion(request(signature('', '2026-01-01T00:00:00Z')))).toBeUndefined()
    expect(signedTermsVersion(request(signature(2, '2026-01-01T00:00:00Z')))).toBeUndefined()
  })

  it('returns undefined when the request has no stored acceptance', () => {
    expect(signedTermsVersion({ termsAndConditionsSigned: null })).toBeUndefined()
  })
})

describe('termsAcceptance', () => {
  type Status = NonNullable<NonNullable<OnboardingRequest['termsAndConditionsSigned']>['validationStatus']>
  const accepted = (validationStatus: Status, ...evidences: Evidence[]): OnboardingRequest => (wire.onboardingRequest({
    id: 'req-1',
    status: 'NeedsReview',
    createdAt: '2026-07-01T09:00:00Z',
    termsAndConditionsSigned: { id: 'tc-signed', validationStatus, evidences },
  }))
  const reviewed = (validationStatus: Evidence['validationStatus'], createdAt = '2026-02-01T00:00:00Z'): Evidence => ({
    ...signature('2.0.0', createdAt),
    validationStatus,
  })

  it('is undefined without a stored acceptance', () => {
    expect(termsAcceptance({ termsAndConditionsSigned: null })).toBeUndefined()
  })

  it('reads a pending acceptance by its newest signature', () => {
    expect(termsAcceptance(accepted('Pending', reviewed('Pending')))?.state).toBe('Signed')
    expect(termsAcceptance(accepted('Pending', reviewed('Rejected')))?.state).toBe('SignatureRejected')
    expect(termsAcceptance(accepted('Pending', reviewed('Expired')))?.state).toBe('SignatureExpired')
  })

  it('judges the newest signature, not an older one the review left alone', () => {
    const older = reviewed('Pending', '2026-01-01T00:00:00Z')
    const newer = reviewed('Rejected', '2026-02-01T00:00:00Z')
    const acceptance = termsAcceptance(accepted('Pending', older, newer))
    expect(acceptance?.state).toBe('SignatureRejected')
    expect(acceptance?.signature?.id).toBe(newer.id)
  })

  it('keeps pending when no current signature is on file', () => {
    expect(termsAcceptance(accepted('Pending'))).toEqual({ state: 'Pending', signature: undefined })
    const replaced = { ...reviewed('Pending'), supersededAt: '2026-03-01T00:00:00Z' }
    expect(termsAcceptance(accepted('Pending', replaced))?.state).toBe('Pending')
  })

  it('names the signature a verdict is about, not a newer re-sign still awaiting review', () => {
    const approved = { ...reviewed('Approved', '2026-01-01T00:00:00Z'), details: { version: '1.0.0' } }
    const resigned = reviewed('Pending', '2026-02-01T00:00:00Z')
    expect(termsAcceptance(accepted('Verified', approved, resigned))?.signature?.id).toBe(approved.id)

    const rejected = reviewed('Rejected', '2026-01-01T00:00:00Z')
    expect(termsAcceptance(accepted('Rejected', rejected, resigned))?.signature?.id).toBe(rejected.id)
  })

  it('falls back to the newest signature when none carries the verdict', () => {
    const newest = reviewed('Pending', '2026-02-01T00:00:00Z')
    expect(termsAcceptance(accepted('Verified', reviewed('Pending', '2026-01-01T00:00:00Z'), newest))?.signature?.id).toBe(
      newest.id,
    )
  })

  it('reads a decided acceptance as its own status, whatever its signature says', () => {
    expect(termsAcceptance(accepted('Verified', reviewed('Approved')))?.state).toBe('Verified')
    expect(termsAcceptance(accepted('Rejected', reviewed('Pending')))?.state).toBe('Rejected')
  })
})

describe('currentTermsSignatures', () => {
  it('orders by instant, also when the stamps carry fractions of a second of different length', () => {
    const whole = signature('1.0.0', '2026-10-01T10:00:00Z')
    const later = signature('2.0.0', '2026-10-01T10:00:00.25Z')
    expect(currentTermsSignatures(request(whole, later)).map((s) => s.createdAt)).toEqual([later.createdAt, whole.createdAt])
    expect(currentTermsSignatures(request(later, whole)).map((s) => s.createdAt)).toEqual([later.createdAt, whole.createdAt])
  })
})
