import { describe, expect, it } from 'vitest'

import { evidence } from '@/data/mock/wire'
import { addressDiffers, enteredAddress } from '../addressDiffers'

const extract = (address: string, extra: Record<string, unknown> = {}) => evidence({
  id: 'x',
  type: 'RegisterExtract',
  validationStatus: 'Approved',
  source: 'Automatic',
  createdAt: '2026-11-01T00:00:00Z',
  details: { address, ...extra },
})
const entered = { street: 'Waalhaven Z.z.', houseNumber: '12', postalCode: '3089 JH', city: 'Rotterdam', addition: null }

describe('addressDiffers', () => {
  it('writes the entered address on one line', () => {
    expect(enteredAddress({ ...entered, addition: 'A' })).toBe('Waalhaven Z.z. 12A, 3089 JH Rotterdam')
  })

  it('is false when only case, spacing and punctuation differ', () => {
    expect(addressDiffers(entered, [extract('WAALHAVEN Z.Z. 12, 3089JH  rotterdam')])).toBe(false)
  })

  it('is true when the register holds another address', () => {
    expect(addressDiffers({ ...entered, street: 'Waalhaven Zuidzijde' }, [extract('Waalhaven Z.z. 12, 3089 JH Rotterdam')])).toBe(true)
  })

  it('is false without a structured extract: none, a superseded one, or only an uploaded file', () => {
    const other = { ...entered, street: 'Elders' }
    expect(addressDiffers(other, [])).toBe(false)
    expect(addressDiffers(other, [{ ...extract('Waalhaven Z.z. 12, 3089 JH Rotterdam'), supersededAt: '2026-11-01' }])).toBe(false)
    expect(addressDiffers(other, [extract('Waalhaven Z.z. 12, 3089 JH Rotterdam', { documentId: 'd' })])).toBe(false)
  })
})
