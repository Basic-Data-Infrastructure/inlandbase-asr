import { beforeEach, describe, expect, it, vi } from 'vitest'

import { NAV_COLLAPSED_STORAGE_KEY, useNavCollapsed } from '../useNavCollapsed'

describe('useNavCollapsed', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.restoreAllMocks()
  })

  it('starts expanded when nothing is stored', () => {
    expect(useNavCollapsed().collapsed.value).toBe(false)
  })

  it('starts collapsed when the stored choice is collapsed', () => {
    localStorage.setItem(NAV_COLLAPSED_STORAGE_KEY, 'true')

    expect(useNavCollapsed().collapsed.value).toBe(true)
  })

  it.each(['garbage', '1', '', 'TRUE', '{"collapsed":true}'])('falls back to expanded for the stored value %j', (value) => {
    localStorage.setItem(NAV_COLLAPSED_STORAGE_KEY, value)

    expect(useNavCollapsed().collapsed.value).toBe(false)
  })

  it('keeps its setup value when the store changes afterwards', () => {
    const { collapsed } = useNavCollapsed()

    localStorage.setItem(NAV_COLLAPSED_STORAGE_KEY, 'true')

    expect(collapsed.value).toBe(false)
  })

  it('writes the choice on every toggle', () => {
    const { collapsed, toggle } = useNavCollapsed()

    toggle()
    expect(collapsed.value).toBe(true)
    expect(localStorage.getItem(NAV_COLLAPSED_STORAGE_KEY)).toBe('true')

    toggle()
    expect(collapsed.value).toBe(false)
    expect(localStorage.getItem(NAV_COLLAPSED_STORAGE_KEY)).toBe('false')
  })

  it('still toggles in memory when the store refuses reads and writes', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage blocked')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage blocked')
    })

    const { collapsed, toggle } = useNavCollapsed()
    expect(collapsed.value).toBe(false)
    toggle()

    expect(collapsed.value).toBe(true)
  })
})
