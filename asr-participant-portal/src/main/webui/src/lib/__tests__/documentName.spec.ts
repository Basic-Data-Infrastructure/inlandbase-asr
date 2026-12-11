import { describe, expect, it } from 'vitest'

import { documentFileName } from '@/lib/documentName'
import type { Evidence } from '@/data'

const evidence = (details?: Record<string, unknown>): Evidence =>
  ({ id: 'ev-1', type: 'Mandate', details }) as Evidence

describe('documentFileName', () => {
  it('returns the stored file name', () => {
    expect(documentFileName(evidence({ fileName: 'volmacht.pdf' }))).toBe('volmacht.pdf')
  })

  it('returns undefined when no file name was stored', () => {
    expect(documentFileName(evidence({}))).toBeUndefined()
    expect(documentFileName(evidence())).toBeUndefined()
  })
})
