import { describe, expect, it } from 'vitest'

import { systemStatus } from '@/lib/systemPresentation'

describe('systemStatus', () => {
  it('reads the status the service reports', () => {
    expect(systemStatus({ status: 'ACTIVE' })).toBe('Active')
    expect(systemStatus({ status: 'SUSPENDED' })).toBe('Suspended')
    expect(systemStatus({ status: 'ARCHIVED' })).toBe('Archived')
  })
})
