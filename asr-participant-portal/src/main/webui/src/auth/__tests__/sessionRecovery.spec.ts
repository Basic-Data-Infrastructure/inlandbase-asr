import { beforeEach, describe, expect, it, vi } from 'vitest'

import { reauthenticate } from '@/auth'
import { reauthenticateOnce, resetSessionRecovery } from '@/auth/sessionRecovery'
import { APP_ERROR_PATH } from '@/router/paths'

vi.mock('@/auth', () => ({
  reauthenticate: vi.fn(),
}))

const reauthenticateMock = vi.mocked(reauthenticate)

/**
 * A re-login is a full page load, so module state does NOT carry across one.
 * Only what sessionStorage holds survives — which is exactly why the attempt is
 * recorded there. This is the seam the old in-memory latch got wrong.
 */
function nextPageLoad() {
  reauthenticateMock.mockClear()
  vi.resetModules()
}

beforeEach(() => {
  vi.clearAllMocks()
  window.sessionStorage.clear()
  resetSessionRecovery()
})

describe('recovering a lost session (COMP-1079)', () => {
  it('re-enters the code flow on the first report, aimed at the page the caller is on', () => {
    reauthenticateOnce('/my-requests/abc')

    expect(reauthenticateMock).toHaveBeenCalledExactlyOnceWith('/my-requests/abc')
  })

  it('answers concurrent reports on one page with a single redirect, not a surrender', async () => {
    // The normal case, not an edge one: the landing resolver loads participants
    // and requests together, so a lapsed session produces two 401s at once.
    // Treating the second as proof of a loop would strand a recoverable user.
    const { reauthenticateOnce: fresh } = await import('@/auth/sessionRecovery')
    fresh('/home')
    fresh('/home')
    fresh('/home')

    expect(reauthenticateMock).toHaveBeenCalledExactlyOnceWith('/home')
    expect(reauthenticateMock).not.toHaveBeenCalledWith(APP_ERROR_PATH)
  })

  it('shows the error screen when the next page load reports the session gone again', async () => {
    reauthenticateOnce('/home')
    nextPageLoad()

    // A new context, as a real redirect would give: in-memory state is gone,
    // only the recorded attempt remains.
    const { reauthenticateOnce: afterReload } = await import('@/auth/sessionRecovery')
    afterReload('/home')

    expect(reauthenticateMock).toHaveBeenCalledExactlyOnceWith(APP_ERROR_PATH)
  })

  it('shows the error screen when an API 401 follows a loaded identity on two consecutive page loads', async () => {
    // /api/me succeeds each time (the auth store no longer clears the attempt), yet the API call 401s.
    reauthenticateOnce('/home')
    nextPageLoad()

    const { reauthenticateOnce: afterReload } = await import('@/auth/sessionRecovery')
    afterReload('/home')

    expect(reauthenticateMock).toHaveBeenCalledExactlyOnceWith(APP_ERROR_PATH)
  })

  it('gives a later, unrelated expiry outside the loop window a full attempt', async () => {
    vi.useFakeTimers()
    try {
      reauthenticateOnce('/home')
      nextPageLoad()
      vi.advanceTimersByTime(31_000)

      const { reauthenticateOnce: afterWindow } = await import('@/auth/sessionRecovery')
      afterWindow('/participant')

      expect(reauthenticateMock).toHaveBeenCalledExactlyOnceWith('/participant')
    } finally {
      vi.useRealTimers()
    }
  })
})
