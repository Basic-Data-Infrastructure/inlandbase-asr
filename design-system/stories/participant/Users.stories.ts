import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import AccountMenu from '@/components/AccountMenu.vue'
import ConfirmModal from '@/components/ConfirmModal.vue'
import MoreActionsItem from '@/components/MoreActionsItem.vue'
import RadioCards from '@/components/RadioCards.vue'
import RequestMarkers from '@/components/RequestMarkers.vue'
import InviteUserModal from '@/components/users/InviteUserModal.vue'
import OrgUserActionsMenu from '@/components/users/OrgUserActionsMenu.vue'
import DetailsModal from '@/components/DetailsModal.vue'
import { participantUserDetails } from '@/components/users/participantUserDetails'
import type { ParticipantUser, UserRole } from '@/data'

const meta = { title: 'Participant portal/Users' } satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const INVITATIONS: ParticipantUser['status'][] = ['INVITED', 'EXPIRED', 'REVOKED']
const person = (status: ParticipantUser['status'], fullName: string, roles: UserRole[] = ['IT_RESPONSIBLE']): ParticipantUser => ({
  id: fullName,
  fullName,
  email: `${fullName.toLowerCase().replace(' ', '.')}@northsea-logistics.nl`,
  status,
  roles,
  joinedAt: INVITATIONS.includes(status) ? null : '2026-02-10T11:00:00Z',
  invitedAt: INVITATIONS.includes(status) ? '2026-11-14T09:30:00Z' : null,
  deactivatedAt: status === 'INACTIVE' ? '2026-10-02T15:20:00Z' : null,
  deactivationReason: status === 'INACTIVE' ? 'Left the company' : null,
  deactivatedBy: status === 'INACTIVE' ? 'Arda Yilmaz' : null,
})

/**
 * The participant admin's Invite user form. Press Send with empty fields to see every error; enter
 * rob.smit@northsea-logistics.nl for a deactivated user, who can be reactivated, or
 * sanne.bakker@northsea-logistics.nl for someone invited before, who can be invited again.
 */
export const InviteForm: StoryObj<{ invitation: 'none' | 'open' | 'revoked' }> = {
  name: 'Invite user form',
  args: { invitation: 'none' },
  argTypes: { invitation: { control: 'inline-radio', options: ['none', 'open', 'revoked'] } },
  render: (args) => ({
    components: { InviteUserModal },
    setup: () => ({
      args,
      open: ref(true),
      users: [person('INVITED', 'Lotte Peters'), person('REVOKED', 'Daan Visser'), person('EXPIRED', 'Sanne Bakker'), person('ACTIVE', 'Sanne Jansen'), person('INACTIVE', 'Rob Smit')],
    }),
    template: `
      <button type="button" class="text-accent underline" @click="open = true">Open the form</button>
      <InviteUserModal :key="args.invitation" :visible="open" organisation="North Sea Logistics B.V."
        :users="users" :invitation="{ open: users[0], revoked: users[1] }[args.invitation]" @cancel="open = false" @send="open = false" />`,
  }),
}

export const ResendForm = { ...InviteForm, name: 'Resend invitation form', args: { invitation: 'open' } }

export const InviteAgainForm = { ...InviteForm, name: 'Invite again form', args: { invitation: 'revoked' } }

/** The ⋮ menu per account state, the last active participant admin and the viewer’s own account. Click a ⋮ to open it. */
export const RowMenu: Story = {
  name: 'Row menu',
  render: () => ({
    components: { OrgUserActionsMenu },
    setup: () => ({
      rows: [
        { label: 'Active', user: person('ACTIVE', 'Sanne Jansen'), lastAdmin: false },
        { label: 'Last active admin', user: person('ACTIVE', 'Arda Yilmaz'), lastAdmin: true },
        { label: 'Own account', user: person('ACTIVE', 'Joost Bakker'), lastAdmin: false, isSelf: true },
        { label: 'External login', user: { ...person('ACTIVE', 'Eva Mulder'), externalLogin: true }, lastAdmin: false },
        { label: 'Invited', user: person('INVITED', 'Lotte Peters'), lastAdmin: false },
        { label: 'Expired', user: person('EXPIRED', 'Sanne Bakker'), lastAdmin: false },
        { label: 'Revoked', user: person('REVOKED', 'Daan Visser'), lastAdmin: false },
        { label: 'Inactive', user: person('INACTIVE', 'Rob Smit'), lastAdmin: false },
        { label: 'Inactive, by the ASR admin', user: { ...person('INACTIVE', 'Bram Willems'), deactivatedBy: null, deactivatedByAssociation: true, deactivationReason: null }, lastAdmin: false },
      ],
    }),
    template: `
      <div class="flex flex-wrap gap-16 pb-64">
        <section v-for="row in rows" :key="row.label" class="flex w-72 items-center justify-between gap-3">
          <span class="text-label text-ink-secondary">{{ row.label }}</span>
          <OrgUserActionsMenu :user="row.user" :last-admin="row.lastAdmin" :is-self="row.isSelf" />
        </section>
      </div>`,
  }),
}

const at = (day: string) => `2026-${day}T10:15:00Z`
const details = (status: ParticipantUser['status'], fullName: string): ParticipantUser => ({
  ...person(status, fullName),
  invitedAt: at('02-09'),
  invitedBy: 'Arda Yilmaz',
})

const DETAIL_STATES = {
  Active: { user: details('ACTIVE', 'Sanne Jansen'), isSelf: false },
  'Multiple roles': {
    user: { ...details('ACTIVE', 'Joost Bakker'), roles: ['IT_RESPONSIBLE' as const, 'SIGNATORY' as const] },
    isSelf: false,
  },
  Invited: { user: details('INVITED', 'Lotte Peters'), isSelf: false },
  Expired: { user: { ...details('EXPIRED', 'Sanne Bakker'), invitationExpiresAt: at('02-16') }, isSelf: false },
  Revoked: { user: { ...details('REVOKED', 'Daan Visser'), revokedAt: at('02-11'), revokedBy: 'Arda Yilmaz' }, isSelf: false },
  Inactive: { user: details('INACTIVE', 'Rob Smit'), isSelf: false },
  Reactivated: {
    user: { ...details('ACTIVE', 'Rob Smit'), reactivatedAt: at('11-20'), reactivatedBy: 'Arda Yilmaz' },
    isSelf: false,
  },
  'Password reset open': {
    user: { ...details('ACTIVE', 'Sanne Jansen'), passwordResetAt: at('11-20') },
    isSelf: false,
  },
  'Own account': { user: { ...details('ACTIVE', 'Arda Yilmaz'), roles: ['PARTICIPANT_ADMIN' as const] }, isSelf: true },
}

/** A participant admin can view a user's details. Pick an account state under Controls. */
export const Details: StoryObj<{ state: keyof typeof DETAIL_STATES }> = {
  name: 'User details',
  args: { state: 'Active' },
  argTypes: { state: { control: 'select', options: Object.keys(DETAIL_STATES) } },
  render: (args) => ({
    components: { DetailsModal },
    setup: () => {
      const { t, locale } = useI18n()
      const details = computed(() => {
        const { user, isSelf } = DETAIL_STATES[args.state]
        return participantUserDetails(user, isSelf, t, locale.value)
      })
      return { details, open: ref(true) }
    },
    template: `
      <button type="button" class="text-accent underline" @click="open = true">Open user details</button>
      <DetailsModal v-if="open" v-bind="details" @close="open = false" />`,
  }),
}

/** The mark in the Signals column. Hover or focus it to see its tooltip. */
export const DeactivatedMark: Story = {
  name: 'Deactivated mark',
  render: () => ({
    components: { RequestMarkers },
    template: `<div class="flex gap-8 pt-12">
      <RequestMarkers :overdue="false" deactivated="Deactivated 2 Oct 2026: Left the company" />
    </div>`,
  }),
}

export const ChangeRole: StoryObj<{ lastAdmin: boolean }> = {
  name: 'Change my roles',
  args: { lastAdmin: false },
  render: (args) => ({
    components: { AccountMenu, ConfirmModal, MoreActionsItem, RadioCards },
    setup: () => {
      const open = ref(false)
      const current = ['PARTICIPANT_ADMIN', 'SIGNATORY']
      const roles = ref([...current])
      const pressed = ref(false)
      const options = computed(() => [
        {
          value: 'PARTICIPANT_ADMIN',
          label: 'Participant admin',
          hint: 'Manages the participant’s details, users and roles',
          disabledReason: args.lastAdmin ? 'Last active participant admin' : undefined,
        },
        { value: 'IT_RESPONSIBLE', label: 'IT responsible', hint: 'Registers and manages the participant’s systems' },
        { value: 'SIGNATORY', label: 'Signatory', hint: 'Signs for the participant' },
      ])
      const unchanged = computed(() => roles.value.length === current.length && current.every((role) => roles.value.includes(role)))

      function show() {
        roles.value = [...current]
        pressed.value = false
        open.value = true
      }

      function save() {
        pressed.value = true
        if (roles.value.length) open.value = false
      }

      return { open, roles, pressed, options, unchanged, show, save }
    },
    template: `
      <AccountMenu name="Arda Yilmaz" email="arda.yilmaz@northsea-logistics.nl">
        <template #actions>
          <MoreActionsItem class="w-full px-1! py-2! focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            @select="show">Change my roles</MoreActionsItem>
        </template>
      </AccountMenu>
      <ConfirmModal :visible="open" action="changeRole" title="Change my roles"
        description="Your access changes. You get an email about it."
        confirm-label="Change roles" cancel-label="Cancel" :disabled="unchanged"
        @confirm="save" @cancel="open = false">
        <RadioCards v-model="roles" legend="Roles" :options="options"
          :error="pressed && !roles.length ? 'Choose at least one role' : null" multiple class="mb-6" />
      </ConfirmModal>`,
  }),
}

export const ChangeRoleLastAdmin = { ...ChangeRole, name: 'Change my roles (last admin)', args: { lastAdmin: true } }
