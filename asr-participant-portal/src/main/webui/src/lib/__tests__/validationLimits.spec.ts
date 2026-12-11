import { describe, expect, it } from 'vitest'

import { emailDomainAcceptable } from '@/lib/validationLimits'

/**
 * Mirrors the backend `ApplicantEmailValidatorTest` table, so the frontend and backend rejection rules
 * stay provably in step.
 */
describe('emailDomainAcceptable', () => {
  it.each(['name@organisation', 'name@organisation.', 'name@', 'name@-org'])(
    'rejects %s — no real top-level domain',
    (email) => {
      expect(emailDomainAcceptable(email)).toBe(false)
    },
  )

  it.each([
    'name@organisation.com',
    'first.last@sub.organisation.co.uk',
    'name@xn--80ak6aa92e.com',
  ])('accepts %s — has a top-level domain', (email) => {
    expect(emailDomainAcceptable(email)).toBe(true)
  })

  it('accepts blank — presence is a separate check', () => {
    expect(emailDomainAcceptable('')).toBe(true)
    expect(emailDomainAcceptable('   ')).toBe(true)
  })
})
