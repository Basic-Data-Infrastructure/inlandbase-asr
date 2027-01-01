import { beforeEach, describe, expect, it } from 'vitest'

import {
  failMockUserActions,
  mockOnboardingDataSource as mock,
  resetMockOnboardingData,
  seedMockBusyRegister,
} from '@/data/mock'

/**
 * The mock's users stand in for a users endpoint that does not exist yet. They are built from the names the
 * participants listing carries, so the users page and the participants list's Users column agree.
 */
describe('mock users', () => {
  beforeEach(() => resetMockOnboardingData())

  it('lists one user per name the participants listing carries', async () => {
    const participants = await mock.listAllParticipants()
    const users = (await mock.listAllUsers())!

    const names = new Set(participants.flatMap((participant) => participant.userNames ?? []))
    expect(users).toHaveLength(names.size)
  })

  it('makes one user of a name under several participants, with every membership', async () => {
    seedMockBusyRegister()
    const users = (await mock.listAllUsers())!

    const elise = users.filter((user) => user.fullName === 'Elise Maes')
    expect(elise).toHaveLength(1)
    expect(elise[0]!.memberships.map((membership) => membership.participantName).sort()).toEqual([
      'Antwerp Tank Terminals NV',
      'Flanders Inland Shipping BV',
      'Liège Air Cargo SA',
    ])
    expect(elise[0]!.passwordResetPending).toBe(true)
  })

  it('remembers a forced reset and removed sign-in methods until the next reset', async () => {
    const [user] = (await mock.listAllUsers())!.filter((candidate) => candidate.credentials.includes('AUTHENTICATOR'))
    await mock.forceUserPasswordReset(user!.id)
    await mock.resetUserCredentials(user!.id, ['AUTHENTICATOR'])

    const after = (await mock.listAllUsers())!.find((candidate) => candidate.id === user!.id)!
    expect(after.passwordResetPending).toBe(true)
    expect(after.credentials).not.toContain('AUTHENTICATOR')

    resetMockOnboardingData()
    expect((await mock.listAllUsers())!.find((candidate) => candidate.id === user!.id)!.passwordResetPending).toBe(false)
  })

  it('fails every support action while the identity provider is down', async () => {
    const [user] = (await mock.listAllUsers())!
    failMockUserActions()

    await expect(mock.forceUserPasswordReset(user!.id)).rejects.toThrow()
    await expect(mock.resetUserCredentials(user!.id, ['PASSKEY'])).rejects.toThrow()
  })
})
