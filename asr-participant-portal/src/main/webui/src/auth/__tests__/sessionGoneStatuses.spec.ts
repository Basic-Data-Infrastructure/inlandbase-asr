import { describe, expect, it } from 'vitest'

import { isSessionGone, SESSION_GONE_STATUSES } from '@/auth'

/**
 * The single source of truth for "this HTTP status means the BFF session is
 * gone" — shared by fetchCurrentUser (auth/index.ts) and the data/api
 * transport adapter (data/api/index.ts). Literal statuses here, not derived
 * from the set under test: shrinking the set must turn this red, which a
 * test that only loops over the export cannot do — it shrinks along with
 * the set and stays green.
 */
describe('SESSION_GONE_STATUSES / isSessionGone', () => {
  it('includes 401 (rejected probe / call)', () => {
    expect(SESSION_GONE_STATUSES.has(401)).toBe(true)
    expect(isSessionGone(401)).toBe(true)
  })

  it('includes 499 (dead session on a marked fetch, no auto-redirect)', () => {
    expect(SESSION_GONE_STATUSES.has(499)).toBe(true)
    expect(isSessionGone(499)).toBe(true)
  })

  it('excludes 204 (a probe result, not an error status)', () => {
    expect(SESSION_GONE_STATUSES.has(204)).toBe(false)
    expect(isSessionGone(204)).toBe(false)
  })

  it('excludes 403 (authorization failure, not a lost session)', () => {
    expect(SESSION_GONE_STATUSES.has(403)).toBe(false)
    expect(isSessionGone(403)).toBe(false)
  })

  it('excludes 404 (not found, not a lost session)', () => {
    expect(SESSION_GONE_STATUSES.has(404)).toBe(false)
    expect(isSessionGone(404)).toBe(false)
  })

  it('excludes 502 (a transient upstream failure, not a lost session)', () => {
    expect(SESSION_GONE_STATUSES.has(502)).toBe(false)
    expect(isSessionGone(502)).toBe(false)
  })
})
