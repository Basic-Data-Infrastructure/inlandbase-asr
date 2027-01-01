import { describe, expect, it } from 'vitest'

import type { AdminOnboardingRequest } from '@/data'
import * as wire from '@/data/mock/wire'
import { applyQueueSearch } from '@basic-data-infrastructure/admin-portal/lib/queueSearch.ts'

const request = (overrides: Partial<AdminOnboardingRequest> = {}): AdminOnboardingRequest =>
  wire.adminOnboardingRequest({
    id: '11111111-2222-3333-4444-555555555555',
    status: 'Created',
    createdAt: '2026-07-01T09:00:00Z',
    legalName: 'Acme Logistics',
    applicantName: 'Jamie Doe',
    ...overrides,
  })

describe('applyQueueSearch', () => {
  it('keeps every row for blank search text', () => {
    const rows = [request(), request({ id: 'a', legalName: 'Other' })]
    expect(applyQueueSearch(rows, '')).toEqual(rows)
  })

  it('matches search against the legal name, case-insensitively', () => {
    const rows = [request({ legalName: 'Acme Logistics' }), request({ id: 'b', legalName: 'Zed Transport' })]
    expect(applyQueueSearch(rows, 'acme')).toEqual([rows[0]])
  })

  it('matches search against the applicant name', () => {
    const rows = [request({ applicantName: 'Jamie Doe' }), request({ id: 'b', applicantName: 'Robin Roe' })]
    expect(applyQueueSearch(rows, 'robin')).toEqual([rows[1]])
  })

  // The rendered reference is shortRef(id) = the id's first 8 chars, so matching the full id covers a reference search.
  it('matches search against a prefix of the full request id, there being no separate shortRef term', () => {
    const rows = [request({ id: 'aaaaaaaa-0000-0000-0000-000000000000' }), request({ id: 'bbbbbbbb-0000-0000-0000-000000000000' })]
    expect(applyQueueSearch(rows, 'aaaaaaaa')).toEqual([rows[0]])
  })

  it('trims and ignores case in the search text', () => {
    const rows = [request({ legalName: 'Acme Logistics' })]
    expect(applyQueueSearch(rows, '  ACME  ')).toEqual(rows)
  })
})
