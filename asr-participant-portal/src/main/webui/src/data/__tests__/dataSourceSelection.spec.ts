import { describe, expect, it } from 'vitest'

import { dataSourceKind, onboardingDataSource } from '@/data'
import { mockOnboardingDataSource } from '@/data/mock'

/**
 * TDR-CORE-0010 Phase 3 selection rule: the built SPA talks to the real API through
 * the BFF; vitest keeps the deterministic mock; VITE_DATA_SOURCE overrides
 * either way (mock-mode builds stay available as a Playwright fixture point).
 */
describe('data seam selection', () => {
  it('defaults to the api implementation in a normal build', () => {
    expect(dataSourceKind({ MODE: 'production' })).toBe('api')
    expect(dataSourceKind({ MODE: 'development' })).toBe('api')
  })

  it('defaults to the mock under vitest', () => {
    expect(dataSourceKind({ MODE: 'test' })).toBe('mock')
  })

  it('honours an explicit VITE_DATA_SOURCE over any mode default', () => {
    expect(dataSourceKind({ MODE: 'production', VITE_DATA_SOURCE: 'mock' })).toBe('mock')
    expect(dataSourceKind({ MODE: 'test', VITE_DATA_SOURCE: 'api' })).toBe('api')
  })

  it('binds the active seam to the mock in this test run', () => {
    expect(onboardingDataSource).toBe(mockOnboardingDataSource)
  })
})
