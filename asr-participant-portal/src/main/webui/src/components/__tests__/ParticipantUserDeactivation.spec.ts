import { flushPromises, mount } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import { beforeEach, describe, expect, it } from 'vitest'

import InviteUserModal from '@/components/users/InviteUserModal.vue'
import OrgUserActionsMenu from '@/components/users/OrgUserActionsMenu.vue'
import { participantUserDetails } from '@/components/users/participantUserDetails'
import type { ParticipantUser } from '@/data'
import { mockOnboardingDataSource as mock, reactivateMockParticipantUserEarlier, resetMockOnboardingData } from '@/data/mock'
import { PARTICIPANT_ID } from '@/data/mock/participantFixtures'
import { participantUsersFor, VIEWER_NAME } from '@/data/mock/participantUserFixtures'
import { i18n } from '@/i18n'

const t = (key: string) => i18n.global.t(key)
const team = () => participantUsersFor('admin', false).users
const userById = (id: string) => team().find((user) => user.id === id)!

/** The details card's rows as label → value, in order. */
const rowsOf = (user: ParticipantUser) =>
  participantUserDetails(user, false, t, 'en-GB').rows.map((row) => [row.label, row.value] as const)
/** The Activity block's moments, newest first. */
const activityOf = (user: ParticipantUser) => participantUserDetails(user, false, t, 'en-GB').activity.items

beforeEach(() => {
  resetMockOnboardingData()
  i18n.global.locale.value = 'en-GB'
})

describe('user details after a deactivation or reactivation', () => {
  it('shows the deactivation first in Activity: who, why, and the moments before it', () => {
    const items = activityOf(userById('pu-rob'))
    expect(items[0]).toMatchObject({ label: 'Deactivated', actor: VIEWER_NAME, reason: 'Left the company' })
    expect(items.map((item) => item.label).slice(1)).not.toContain('Deactivated')
  })

  it('shows only the last change: the reactivation, without the earlier deactivation', () => {
    const user: ParticipantUser = {
      ...userById('pu-joost'),
      reactivatedAt: '2026-11-20T10:00:00Z',
      reactivatedBy: VIEWER_NAME,
    }
    const labels = activityOf(user).map((item) => item.label)
    expect(labels[0]).toBe('Reactivated')
    expect(labels).not.toContain('Deactivated')
  })

  it('keeps an active user who was never deactivated free of both', () => {
    const labels = activityOf(userById('pu-joost')).map((item) => item.label)
    expect(labels).not.toContain('Deactivated')
    expect(labels).not.toContain('Reactivated')
  })

  it('keeps the access moments out of the facts card', () => {
    const labels = rowsOf(userById('pu-rob')).map(([label]) => label)
    expect(labels).toEqual(['Name', 'Email address', 'Role', 'Status'])
  })
})

describe('the mock deactivation and reactivation', () => {
  const listed = async (id: string) => (await mock.listMyParticipantUsers(PARTICIPANT_ID))!.users.find((user) => user.id === id)!

  it('refuses a deactivation without a reason, or with one over 200 characters', async () => {
    await expect(mock.changeParticipantUser(PARTICIPANT_ID, 'pu-joost', { kind: 'deactivate', reason: '  ' })).rejects.toThrow()
    await expect(
      mock.changeParticipantUser(PARTICIPANT_ID, 'pu-joost', { kind: 'deactivate', reason: 'x'.repeat(201) }),
    ).rejects.toThrow()
    expect((await listed('pu-joost')).status).toBe('ACTIVE')
  })

  it('records the signed-in admin and the reason, then swaps them for the reactivation, keeping the joined date', async () => {
    const joinedAt = (await listed('pu-joost')).joinedAt
    await mock.changeParticipantUser(PARTICIPANT_ID, 'pu-joost', { kind: 'deactivate', reason: 'x'.repeat(200) })
    const deactivated = await listed('pu-joost')
    expect(deactivated).toMatchObject({ status: 'INACTIVE', deactivatedBy: VIEWER_NAME, deactivationReason: 'x'.repeat(200) })

    await mock.changeParticipantUser(PARTICIPANT_ID, 'pu-joost', { kind: 'reactivate' })
    const reactivated = await listed('pu-joost')
    expect(reactivated).toMatchObject({ status: 'ACTIVE', reactivatedBy: VIEWER_NAME, deactivatedAt: null, deactivationReason: null, joinedAt })
    expect(reactivated.reactivatedAt).toBeTruthy()
  })

  it('seeds a reactivated user for the toolbar', async () => {
    reactivateMockParticipantUserEarlier(PARTICIPANT_ID, 'pu-joost')
    expect(await listed('pu-joost')).toMatchObject({ status: 'ACTIVE', reactivatedBy: VIEWER_NAME })
  })

  it('refuses to invite an address that belongs to a deactivated user', async () => {
    const rob = await listed('pu-rob')
    await expect(
      mock.inviteParticipantUser(PARTICIPANT_ID, { fullName: rob.fullName, email: rob.email.toUpperCase(), roles: ['SIGNATORY'] }),
    ).rejects.toThrow()
  })
})

describe('the row menu while the participant is suspended', () => {
  it('locks every action and says why', async () => {
    const wrapper = mount(OrgUserActionsMenu, {
      props: { user: userById('pu-joost'), lastAdmin: false, suspended: true },
      global: { plugins: [PrimeVue, i18n], stubs: { teleport: true } },
      attachTo: document.body,
    })
    await wrapper.get('[data-testid="user-menu-trigger"]').trigger('click')
    await flushPromises()
    for (const action of ['changeRole', 'deactivate']) {
      const item = wrapper.get(`[data-testid="user-menu-${action}"]`)
      expect(item.attributes('aria-disabled') ?? item.attributes('disabled')).toBeDefined()
      expect(item.text()).toContain('Not available while your organisation is suspended')
    }
    wrapper.unmount()
  })
})

describe('Invite user with a deactivated user’s address', () => {
  it('refuses it and says to reactivate the user instead', async () => {
    const wrapper = mount(InviteUserModal, {
      props: { visible: true, organisation: 'North Sea Logistics B.V.', users: team() },
      global: { plugins: [PrimeVue, i18n], stubs: { teleport: true } },
    })
    await flushPromises()
    await wrapper.get('[data-testid="invite-user-name"]').setValue('Rob Smit')
    await wrapper.get('[data-testid="invite-user-email"]').setValue('rob.smit@north.nl')
    await wrapper.get('[data-testid="invite-user-send"]').trigger('click')
    await flushPromises()

    expect(wrapper.get('[data-testid="invite-user-email-error"]').text()).toBe(
      'Rob Smit was deactivated. Reactivate them from the list instead.',
    )
    expect(wrapper.emitted('send')).toBeUndefined()
    wrapper.unmount()
  })
})
