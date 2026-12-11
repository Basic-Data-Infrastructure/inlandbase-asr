import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

import { nextTick } from 'vue'
import { flushPromises } from '@vue/test-utils'

import { IDENTITY_RETRY_DELAY_MS, useAuthStore } from '@/stores/auth'
import { i18n } from '@/i18n'

const fetchMock = vi.fn()
vi.stubGlobal('fetch', fetchMock)

const okJson = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })

let pinia: ReturnType<typeof createPinia> | undefined

describe('auth store — an anonymous locale change', () => {
  beforeEach(() => {
    if (pinia) {
      useAuthStore().$dispose()
    }
    pinia = createPinia()
    setActivePinia(pinia)
    fetchMock.mockReset()
    i18n.global.locale.value = 'en-GB'
  })

  it('stays client-side — there is nothing to persist it against', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }))
    await useAuthStore().ensureLoaded()
    fetchMock.mockClear()

    i18n.global.locale.value = 'nl-NL'
    await nextTick()
    await flushPromises()

    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('auth store', () => {
  beforeEach(() => {
    if (pinia) {
      useAuthStore().$dispose()
    }
    pinia = createPinia()
    setActivePinia(pinia)
    fetchMock.mockReset()
    i18n.global.locale.value = 'en-GB'
  })

  it('loads the current user from /api/me with the scripted-call marker', async () => {
    fetchMock.mockResolvedValue(okJson({ name: 'Arda', email: 'a@example.org', roles: ['requestor'] }))
    const auth = useAuthStore()

    await auth.ensureLoaded()

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/me',
      expect.objectContaining({ headers: { 'X-Requested-With': 'JavaScript' } }),
    )
    expect(auth.status).toBe('authenticated')
    expect(auth.user?.name).toBe('Arda')
    expect(auth.user?.roles).toEqual(['requestor'])
  })

  it('leaves a recorded session-recovery attempt in place when the identity loads', async () => {
    // /api/me succeeding says nothing about the API calls after it; clearing the attempt here would let a
    // session the BFF accepts but asr-service refuses reload forever.
    const key = 'asr.sessionRecovery.attemptedAt'
    window.sessionStorage.setItem(key, String(Date.now()))
    fetchMock.mockResolvedValue(okJson({ name: 'Arda', email: 'a@example.org', roles: [] }))

    await useAuthStore().ensureLoaded()

    expect(window.sessionStorage.getItem(key)).not.toBeNull()
    window.sessionStorage.removeItem(key)
  })

  it.each([204, 401])('treats %i as unauthenticated', async (status) => {
    fetchMock.mockResolvedValue(new Response(null, { status }))
    const auth = useAuthStore()

    await auth.ensureLoaded()

    expect(auth.status).toBe('unauthenticated')
    expect(auth.user).toBeNull()
  })

  it('loads once: a second ensureLoaded is a no-op', async () => {
    fetchMock.mockResolvedValue(okJson({ name: 'Anneke', roles: [] }))
    const auth = useAuthStore()

    await auth.ensureLoaded()
    await auth.ensureLoaded()

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('asks again once after a short delay when /api/me got no response', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(okJson({ name: 'Kees' }))
      const auth = useAuthStore()

      const loaded = auth.ensureLoaded()
      await vi.advanceTimersByTimeAsync(IDENTITY_RETRY_DELAY_MS)
      await loaded

      expect(fetchMock).toHaveBeenCalledTimes(2)
      expect(auth.status).toBe('authenticated')
    } finally {
      vi.useRealTimers()
    }
  })

  it('propagates unexpected /api/me failures instead of guessing a state', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 500 }))
    const auth = useAuthStore()

    await expect(auth.ensureLoaded()).rejects.toThrow('500')
    expect(auth.status).toBe('unknown')
  })

  // A dead, unrefreshable session answers the identity probe with 499, and the
  // router guard calls this. It must settle on a signed-out state rather than
  // throw, or the guard rejects and the screen is left as it was.
  it('settles signed out on a dead session, rather than propagating it', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 499 }))
    const auth = useAuthStore()

    await expect(auth.ensureLoaded()).resolves.not.toThrow()
    expect(auth.status).toBe('unauthenticated')
    expect(auth.user).toBeNull()
  })

  // The locale the user chose before is the FIRST arm of the shared resolver,
  // and the identity load is where it arrives.
  it('applies the locale carried on the identity without echo-writing to Keycloak', async () => {
    fetchMock.mockResolvedValue(okJson({ name: 'Kees', roles: [], locale: 'de-DE' }))
    const auth = useAuthStore()

    await auth.ensureLoaded()
    await nextTick()
    await flushPromises()

    expect(i18n.global.locale.value).toBe('de-DE')
    expect(auth.user?.locale).toBe('de-DE')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/me',
      expect.objectContaining({ headers: { 'X-Requested-With': 'JavaScript' } }),
    )
  })

  it('ignores an identity locale nothing supports rather than stranding the user', async () => {
    fetchMock.mockResolvedValue(okJson({ name: 'Kees', roles: [], locale: 'fr-FR' }))

    await useAuthStore().ensureLoaded()

    expect(i18n.global.locale.value).toBe('en-GB')
  })

  it('leaves the current language alone when the identity carries no choice', async () => {
    // The visitor may have picked one while the identity load was in flight;
    // re-resolving from the browser here would silently undo it.
    i18n.global.locale.value = 'nl-NL'
    fetchMock.mockResolvedValue(okJson({ name: 'Kees', roles: [] }))

    await useAuthStore().ensureLoaded()

    expect(i18n.global.locale.value).toBe('nl-NL')
  })

  it('persists a later locale change, so it survives into the next login', async () => {
    fetchMock.mockResolvedValue(okJson({ name: 'Kees', roles: [], locale: 'en-GB' }))
    const auth = useAuthStore()
    await auth.ensureLoaded()
    fetchMock.mockClear()
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }))

    i18n.global.locale.value = 'nl-NL'
    await nextTick()
    await flushPromises()

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/me/locale',
      expect.objectContaining({ method: 'PUT', body: 'nl-NL' }),
    )
    expect(auth.user?.locale).toBe('nl-NL')
  })

  it('determines requestor role correctly including when roles are omitted or undefined', async () => {
    fetchMock.mockResolvedValue(okJson({ name: 'Bob', roles: ['requestor'] }))
    const auth1 = useAuthStore()
    await auth1.ensureLoaded()
    expect(auth1.isRequestor).toBe(true)
    auth1.$dispose()

    setActivePinia(createPinia())
    fetchMock.mockResolvedValue(okJson({ name: 'Charlie', roles: ['admin'] }))
    const auth2 = useAuthStore()
    await auth2.ensureLoaded()
    expect(auth2.isRequestor).toBe(false)
    auth2.$dispose()

    setActivePinia(createPinia())
    fetchMock.mockResolvedValue(okJson({ name: 'David' }))
    const auth3 = useAuthStore()
    await auth3.ensureLoaded()
    expect(auth3.isRequestor).toBe(false)
    auth3.$dispose()

    setActivePinia(createPinia())
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }))
    const auth4 = useAuthStore()
    await auth4.ensureLoaded()
    expect(auth4.isRequestor).toBe(false)
    auth4.$dispose()
  })
})
