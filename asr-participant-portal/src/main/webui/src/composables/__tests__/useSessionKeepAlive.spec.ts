import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'

import { useSessionKeepAlive, type InteractionSource } from '@/composables/useSessionKeepAlive'
import { fetchCurrentUser, reauthenticate } from '@/auth'
import { reauthenticateOnce } from '@/auth/sessionRecovery'

vi.mock('@/auth', () => ({
  fetchCurrentUser: vi.fn(),
  reauthenticate: vi.fn(),
}))
vi.mock('@/auth/sessionRecovery', () => ({
  reauthenticateOnce: vi.fn(),
}))

/**
 * A minimal, fully controllable stand-in for `window`'s interaction events and
 * timer, so a tick is something the test drives rather than something it waits
 * for. `fireInteraction` and `advanceOneTick` are the only two moves a caller
 * needs — everything else is plumbing for those.
 */
function fakeEnvironment() {
  const listeners = new Map<string, Set<() => void>>()
  const interactionSource: InteractionSource = {
    addEventListener(type, listener) {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type)!.add(listener)
    },
    removeEventListener(type, listener) {
      listeners.get(type)?.delete(listener)
    },
  }

  let tickHandler: (() => void) | null = null
  const setIntervalFn = vi.fn((handler: () => void) => {
    tickHandler = handler
    return 1
  })
  const clearIntervalFn = vi.fn(() => {
    tickHandler = null
  })

  function fireInteraction(type = 'pointerdown') {
    listeners.get(type)?.forEach((listener) => listener())
  }

  async function advanceOneTick() {
    tickHandler?.()
    // The tick's own ping is async; let it settle before the assertion reads.
    await Promise.resolve()
    await Promise.resolve()
  }

  return { interactionSource, setIntervalFn, clearIntervalFn, fireInteraction, advanceOneTick }
}

describe('useSessionKeepAlive', () => {
  let recover: Mock<(path: string) => void>

  beforeEach(() => {
    recover = vi.fn()
  })

  // Pins the real seams a caller gets when it supplies no ping and no recover,
  // which every other case here overrides explicitly.
  describe('default ping/recover bindings', () => {
    beforeEach(() => {
      vi.mocked(fetchCurrentUser).mockReset()
      vi.mocked(reauthenticate).mockReset()
      vi.mocked(reauthenticateOnce).mockReset()
    })

    it('pings the real fetchCurrentUser seam when no ping dep is supplied', async () => {
      const env = fakeEnvironment()
      vi.mocked(fetchCurrentUser).mockResolvedValue({ name: 'Anneke', roles: [] })
      const keepAlive = useSessionKeepAlive({ ...env })

      keepAlive.start()
      env.fireInteraction()
      await env.advanceOneTick()

      expect(fetchCurrentUser).toHaveBeenCalledTimes(1)
    })

    it('routes a lost session through the loop-guarded reauthenticateOnce seam, never the un-guarded reauthenticate', async () => {
      const env = fakeEnvironment()
      vi.mocked(fetchCurrentUser).mockResolvedValue('unauthenticated')
      const keepAlive = useSessionKeepAlive({ ...env })
      window.history.replaceState({}, '', '/my-requests')

      keepAlive.start()
      env.fireInteraction()
      await env.advanceOneTick()

      expect(reauthenticateOnce).toHaveBeenCalledExactlyOnceWith('/my-requests')
      expect(reauthenticate).not.toHaveBeenCalled()
    })
  })

  it('pings exactly once per tick when interaction happened since the previous tick', async () => {
    const env = fakeEnvironment()
    const ping = vi.fn().mockResolvedValue({ name: 'Anneke', roles: [] })
    const keepAlive = useSessionKeepAlive({ ping, recover, ...env })

    keepAlive.start()
    env.fireInteraction()
    await env.advanceOneTick()

    expect(ping).toHaveBeenCalledTimes(1)
  })

  it('makes no call across several ticks when no interaction happened', async () => {
    const env = fakeEnvironment()
    const ping = vi.fn().mockResolvedValue({ name: 'Anneke', roles: [] })
    const keepAlive = useSessionKeepAlive({ ping, recover, ...env })

    keepAlive.start()
    await env.advanceOneTick()
    await env.advanceOneTick()
    await env.advanceOneTick()

    expect(ping).not.toHaveBeenCalled()
  })

  it('resets the interaction flag after a tick, so one interaction does not keep pinging forever', async () => {
    const env = fakeEnvironment()
    const ping = vi.fn().mockResolvedValue({ name: 'Anneke', roles: [] })
    const keepAlive = useSessionKeepAlive({ ping, recover, ...env })

    keepAlive.start()
    env.fireInteraction()
    await env.advanceOneTick()
    await env.advanceOneTick()
    await env.advanceOneTick()

    expect(ping).toHaveBeenCalledTimes(1)
  })

  it('routes a ping that resolves unauthenticated through the loop-guarded recovery seam', async () => {
    const env = fakeEnvironment()
    const ping = vi.fn().mockResolvedValue('unauthenticated')
    const keepAlive = useSessionKeepAlive({
      ping,
      recover,
      currentPath: () => '/my-requests',
      ...env,
    })

    keepAlive.start()
    env.fireInteraction()
    await env.advanceOneTick()

    expect(recover).toHaveBeenCalledExactlyOnceWith('/my-requests')
  })

  it('swallows a transient network rejection without recovering or throwing', async () => {
    const env = fakeEnvironment()
    const ping = vi.fn().mockRejectedValue(new Error('network down'))
    const keepAlive = useSessionKeepAlive({ ping, recover, ...env })

    keepAlive.start()
    env.fireInteraction()
    await env.advanceOneTick()

    // Without this, the test is vacuous: if the tick never fired, ping never rejects and
    // the negative assertion below passes for the wrong reason.
    expect(ping).toHaveBeenCalledTimes(1)
    expect(recover).not.toHaveBeenCalled()
  })

  it('swallows a 502-shaped rejection the same way — a genuine transient failure never recovers', async () => {
    const env = fakeEnvironment()
    const ping = vi.fn().mockRejectedValue(new Error('GET /api/me failed with 502'))
    const keepAlive = useSessionKeepAlive({ ping, recover, ...env })

    keepAlive.start()
    env.fireInteraction()
    await env.advanceOneTick()

    // Without this, the test is vacuous: if the tick never fired, ping never rejects and
    // the negative assertion below passes for the wrong reason.
    expect(ping).toHaveBeenCalledTimes(1)
    expect(recover).not.toHaveBeenCalled()
  })

  it('stops listening and clears the timer once stopped', async () => {
    const env = fakeEnvironment()
    const ping = vi.fn().mockResolvedValue({ name: 'Anneke', roles: [] })
    const keepAlive = useSessionKeepAlive({ ping, recover, ...env })

    keepAlive.start()
    keepAlive.stop()
    env.fireInteraction()
    await env.advanceOneTick()

    // The timer was cleared, so tickHandler is gone: advanceOneTick's call is a no-op.
    expect(ping).not.toHaveBeenCalled()
    expect(env.clearIntervalFn).toHaveBeenCalledTimes(1)
  })
})
