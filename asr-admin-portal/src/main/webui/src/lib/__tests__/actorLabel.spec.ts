import { afterEach, describe, expect, it } from 'vitest'

import type { Evidence } from '@/data'
import { i18n } from '@/i18n'
import { actorLabel } from '@/lib/actorLabel'
import { evidenceProvenanceLabel, evidenceSourceLabel } from '@/lib/evidenceVocabulary'
import * as wire from '@/data/mock/wire'

const ID = '3f1b7c22-0000-4000-8000-00000000abcd'
const t = (key: string, values?: Record<string, unknown>) => i18n.global.t(key, values ?? {}) as string

describe('actorLabel', () => {
  afterEach(() => {
    i18n.global.locale.value = 'en-GB'
  })

  it.each([
    ['en-GB', 'Known', 'Jane Admin', 'Jane Admin'],
    ['en-GB', 'FormerUser', null, `former user (${ID})`],
    ['en-GB', 'Unavailable', null, `name currently unavailable (${ID})`],
    ['nl-NL', 'Known', 'Jane Admin', 'Jane Admin'],
    ['nl-NL', 'FormerUser', null, `voormalige gebruiker (${ID})`],
    ['nl-NL', 'Unavailable', null, `naam momenteel niet beschikbaar (${ID})`],
    ['de-DE', 'FormerUser', null, `ehemaliger Benutzer (${ID})`],
  ] as const)('reads %s %s as its wording', (locale, resolution, name, expected) => {
    i18n.global.locale.value = locale

    expect(actorLabel(t, { id: ID, name, resolution })).toBe(expected)
  })

  it('names nothing for an actor that was not recorded, and never shows a bare id', () => {
    expect(actorLabel(t, {})).toBeUndefined()
    expect(actorLabel(t, { id: ID })).toBeUndefined()
    expect(actorLabel(t, { id: ID, name: null, resolution: 'Known' })).toBeUndefined()
  })
})

/** The provenance line words the same naming decision in its own grammar, so the two can never disagree. */
describe('evidenceProvenanceLabel', () => {
  const uploaded = (createdBy: Evidence['createdBy']): Evidence => (wire.evidence({
    createdAt: '2026-07-01T09:00:00Z',
    id: 'ev',
    type: 'Document',
    validationStatus: 'Pending',
    source: 'ByParticipant',
    createdBy,
  }))

  it.each([
    ['Known', 'Jane Admin', 'Uploaded by Jane Admin'],
    ['FormerUser', null, `Uploaded by former user (${ID})`],
    ['Unavailable', null, `Uploaded by: name currently unavailable (${ID})`],
  ] as const)('words a %s uploader in its own grammar', (resolution, name, expected) => {
    expect(evidenceProvenanceLabel(t, uploaded({ id: ID, name, resolution }))).toBe(expected)
  })

  it('falls back to the source label, never a bare id, when actorLabel would name nothing either', () => {
    const label = evidenceProvenanceLabel(t, uploaded({ id: ID, name: null, resolution: 'Known' }))

    expect(actorLabel(t, { id: ID, name: null, resolution: 'Known' })).toBeUndefined()
    expect(label).not.toContain(ID)
    expect(label).toBe(evidenceSourceLabel(t, 'ByParticipant', 'register'))
  })
})
