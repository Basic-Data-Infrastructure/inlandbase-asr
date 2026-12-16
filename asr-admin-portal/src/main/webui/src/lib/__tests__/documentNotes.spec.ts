import { describe, expect, it } from 'vitest'

import { readNoteTag, tagNote } from '@/lib/documentNotes'

describe('document notes', () => {
  it('reads back the document a tagged note is about, and its own words', () => {
    expect(readNoteTag(tagNote('eeee1111-0000-0000-0000-000000000002', 'Handtekening klopt met het KvK-uittreksel'))).toEqual({
      documentId: 'eeee1111-0000-0000-0000-000000000002',
      body: 'Handtekening klopt met het KvK-uittreksel',
    })
  })

  it('reads a note without a tag as a note on the request', () => {
    expect(readNoteTag('Gebeld met de aanvrager')).toEqual({ body: 'Gebeld met de aanvrager' })
  })

  it('keeps a bracket later in the text as part of the note', () => {
    expect(readNoteTag('Zie [bijlage] hieronder')).toEqual({ body: 'Zie [bijlage] hieronder' })
  })

  it('reads a bracketed word at the start as part of the note, not as a document', () => {
    expect(readNoteTag('[Machtiging] klopt')).toEqual({ body: '[Machtiging] klopt' })
  })
})
