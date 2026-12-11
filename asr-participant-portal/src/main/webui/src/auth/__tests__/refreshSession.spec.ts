import { afterEach, describe, expect, it, vi } from 'vitest'

import { refreshSession, SESSION_GONE_STATUSES } from '@/auth'

function stubFetchResolving(status: number): void {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ status, ok: status >= 200 && status < 300 }))
}

describe('refreshSession', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it('posts a marked request to the BFF and reports a live session on 204', async () => {
    stubFetchResolving(204)

    await expect(refreshSession()).resolves.toBe('refreshed')
    expect(fetch).toHaveBeenCalledWith(
      '/api/session/refresh',
      expect.objectContaining({ method: 'POST', headers: { 'X-Requested-With': 'JavaScript' } }),
    )
  })

  it.each([...SESSION_GONE_STATUSES])('reports the session gone for %i', async (status) => {
    stubFetchResolving(status)

    await expect(refreshSession()).resolves.toBe('session-gone')
  })

  it('reports a failure for any other status', async () => {
    stubFetchResolving(502)

    await expect(refreshSession()).resolves.toBe('failed')
  })

  it('reports a failure when the BFF is unreachable, rather than rejecting', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')))

    await expect(refreshSession()).resolves.toBe('failed')
  })

  it('calls no BFF on a dev server answering as a mock user', async () => {
    vi.stubEnv('VITE_MOCK_USER', 'arda')
    stubFetchResolving(204)

    await expect(refreshSession()).resolves.toBe('refreshed')
    expect(fetch).not.toHaveBeenCalled()
  })
})
