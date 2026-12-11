import { describe, expect, it } from 'vitest'

import { parseRowAddress } from '@/lib/bulkImportOutcome'

describe('parseRowAddress', () => {
  it('reads the row and the field of a row-addressed field', () => {
    expect(parseRowAddress('row[12].legalName')).toEqual({ row: 12, field: 'legalName' })
  })

  it('reads a bare row address without a field', () => {
    expect(parseRowAddress('row[3]')).toEqual({ row: 3, field: undefined })
  })

  it.each(['legalName', 'row[x].legalName', 'rows[2].legalName', ' row[2]', ''])(
    'answers null for %j, which addresses no row',
    (field) => {
      expect(parseRowAddress(field)).toBeNull()
    },
  )
})
