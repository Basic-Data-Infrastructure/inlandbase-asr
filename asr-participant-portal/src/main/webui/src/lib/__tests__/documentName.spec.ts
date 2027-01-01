import { describe, expect, it } from 'vitest'

import { documentFileName } from '@/lib/documentName'
import type { Evidence } from '@/data'
import * as wire from '@/data/mock/wire'

const evidence = (details?: Record<string, unknown>): Evidence =>
  (wire.evidence({ validationStatus: 'Pending', source: 'ByParticipant', createdAt: '2026-07-01T09:00:00Z', id: 'ev-1', type: 'Mandate', details })) as Evidence

describe('documentFileName', () => {
  it('returns the stored file name', () => {
    expect(documentFileName(evidence({ fileName: 'volmacht.pdf' }))).toBe('volmacht.pdf')
  })

  it('returns undefined when no file name was stored', () => {
    expect(documentFileName(evidence({}))).toBeUndefined()
    expect(documentFileName(evidence())).toBeUndefined()
  })
})
