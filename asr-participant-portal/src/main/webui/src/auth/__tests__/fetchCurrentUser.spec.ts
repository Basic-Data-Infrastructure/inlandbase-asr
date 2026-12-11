import { afterEach, describe, expect, it, vi } from 'vitest'

import { fetchCurrentUser, IdentityUnreachableError, SESSION_GONE_STATUSES } from '@/auth'

function stubFetchResolving(status: number, body: unknown = null): void {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      status,
      ok: status >= 200 && status < 300,
      json: () => Promise.resolve(body),
    }),
  )
}

describe('fetchCurrentUser', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('resolves unauthenticated on 204 (regression: no-session probe)', async () => {
    stubFetchResolving(204)

    await expect(fetchCurrentUser()).resolves.toBe('unauthenticated')
  })

  it('resolves unauthenticated on 401 (regression: rejected probe)', async () => {
    stubFetchResolving(401)

    await expect(fetchCurrentUser()).resolves.toBe('unauthenticated')
  })

  it('resolves unauthenticated on 499 (dead session, no auto-redirect), the same as 401', async () => {
    stubFetchResolving(499)

    await expect(fetchCurrentUser()).resolves.toBe('unauthenticated')
  })

  it.each([...SESSION_GONE_STATUSES])(
    'resolves unauthenticated for every status the shared session-gone set names (%i)',
    async (status) => {
      stubFetchResolving(status)

      await expect(fetchCurrentUser()).resolves.toBe('unauthenticated')
    },
  )

  it('still throws on a genuine transient failure like 502, rather than recovering it', async () => {
    stubFetchResolving(502)

    await expect(fetchCurrentUser()).rejects.toThrow('GET /api/me failed with 502')
  })

  it('still rejects when the fetch itself rejects (network error / timeout)', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')))

    await expect(fetchCurrentUser()).rejects.toThrow('network down')
  })
})

describe('fetchCurrentUser with VITE_MOCK_USER (dev server without a BFF)', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it.each([
    ['arda', 'Arda Yilmaz', 'requestor'],
    ['anneke', 'Anneke Boekeloo-van der Smit', 'association-admin'],
  ])('answers as %s without calling /api/me', async (mockUser, name, role) => {
    vi.stubEnv('VITE_MOCK_USER', mockUser)
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)

    const user = await fetchCurrentUser()

    expect(user).toMatchObject({ name, roles: expect.arrayContaining([role]) })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('hands out a copy, so the auth store writing the locale cannot change the next answer', async () => {
    vi.stubEnv('VITE_MOCK_USER', 'arda')
    vi.stubGlobal('fetch', vi.fn())

    const first = await fetchCurrentUser()
    if (first !== 'unauthenticated') first.locale = 'de-DE'

    await expect(fetchCurrentUser()).resolves.toMatchObject({ locale: 'nl' })
  })

  it('refuses a name it does not know rather than falling through to /api/me', async () => {
    vi.stubEnv('VITE_MOCK_USER', 'nobody')
    vi.stubGlobal('fetch', vi.fn())

    await expect(fetchCurrentUser()).rejects.toThrow('VITE_MOCK_USER=nobody is not one of: anneke, arda')
  })

  it('is ignored outside the dev server, so a build that carries the variable still asks the BFF', async () => {
    vi.stubEnv('VITE_MOCK_USER', 'anneke')
    vi.stubEnv('DEV', false)
    stubFetchResolving(204)

    await expect(fetchCurrentUser()).resolves.toBe('unauthenticated')
  })

  it('is honoured by the hosted mock build, which has no BFF behind it either', async () => {
    vi.stubEnv('VITE_MOCK_USER', 'anneke')
    vi.stubEnv('DEV', false)
    vi.stubEnv('MODE', 'mock')
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)

    await expect(fetchCurrentUser()).resolves.toMatchObject({ name: 'Anneke Boekeloo-van der Smit' })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('tells a fetch that got no response apart from a server failure, with a typed error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))

    await expect(fetchCurrentUser()).rejects.toBeInstanceOf(IdentityUnreachableError)
  })

  it('does not type a server failure as no response', async () => {
    stubFetchResolving(503)

    await expect(fetchCurrentUser()).rejects.not.toBeInstanceOf(IdentityUnreachableError)
  })
})
