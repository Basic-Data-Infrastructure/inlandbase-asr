import { beforeEach, describe, expect, it } from 'vitest'

import { i18n } from '@/i18n'
import { evidenceProvenanceLine } from '@/lib/evidenceVocabulary'
import { formatDateTime } from '@/lib/format'

/**
 * Pins the one "who · when" line every evidence surface shows (Documents tab,
 * evidence details modal, check evidence modal), against the real catalog.
 */
describe('evidenceProvenanceLine', () => {
  const t = (key: string, values?: Record<string, unknown>) => i18n.global.t(key, values ?? {})

  beforeEach(() => {
    i18n.global.locale.value = 'en-GB'
  })

  it('joins provenance and recorded time', () => {
    const line = evidenceProvenanceLine(t, { source: 'Automatic', createdAt: '2026-10-12T08:04:00Z' }, 'en-GB')

    expect(line).toBe(`Automatic · ${formatDateTime('2026-10-12T08:04:00Z', 'en-GB')}`)
  })

  it('leaves out a missing time', () => {
    expect(evidenceProvenanceLine(t, { source: 'Automatic' }, 'en-GB')).toBe('Automatic')
  })

  it('leaves out a missing provenance without a dangling separator', () => {
    const line = evidenceProvenanceLine(t, { createdAt: '2026-10-12T08:04:00Z' }, 'en-GB')

    expect(line).toBe(formatDateTime('2026-10-12T08:04:00Z', 'en-GB'))
  })
})
