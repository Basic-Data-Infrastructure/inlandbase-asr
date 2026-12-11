import { describe, expect, it } from 'vitest'

import { systemStatus } from '@/lib/systemPresentation'

describe('systemStatus', () => {
  it('reads the status the service reports', () => {
    expect(systemStatus({ status: 'ACTIVE' })).toBe('Active')
    expect(systemStatus({ status: 'SUSPENDED' })).toBe('Suspended')
    expect(systemStatus({ status: 'ARCHIVED' })).toBe('Archived')
  })

  it('falls back to the archived and suspended flags, never to Active, when no status is reported', () => {
    expect(systemStatus({ archived: true, suspended: true })).toBe('Archived')
    expect(systemStatus({ suspended: true })).toBe('Suspended')
    expect(systemStatus({})).toBe('Active')
  })
})
