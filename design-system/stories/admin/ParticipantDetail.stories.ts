import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { ref } from 'vue'

import ActivityTimeline, { type TimelineEvent } from '@/components/ActivityTimeline.vue'
import MoreActionsItem from '@/components/MoreActionsItem.vue'
import MoreActionsMenu from '@/components/MoreActionsMenu.vue'
import ParticipantSystemsTable from '@/components/participants/ParticipantSystemsTable.vue'
import SectionCard from '@/components/SectionCard.vue'
import DetailsModal from '@/components/DetailsModal.vue'
import UserActionsMenu from '@/components/users/UserActionsMenu.vue'
import UsersTable from '@/components/users/UsersTable.vue'
import type { UsersTableColumn, UsersTableRow } from '@/components/users/usersTable'
import type { SystemListItem, UserListItem } from '@/data'
import { designParticipantProfile, DESIGN_SYSTEM_ACTIVITY } from '@/data/mock/participantDetailFixtures'

/**
 * The parts of a participant's detail page: the block every part sits in, the people table and its modal, the participant's systems, and the activity timeline that request details shows too.
 */
const meta = { title: 'Admin portal/Participant detail' } satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const people: UsersTableRow[] = [
  { id: 'arda', name: 'Arda Yilmaz', email: 'arda.yilmaz@north.example', roles: 'Participant admin, Primary contact', status: 'Active', lastSignIn: 'Yesterday' },
  { id: 'sanne', name: 'Sanne Bakker', email: 'sanne.bakker@north.example', roles: 'Signatory', status: 'Invited' },
  { id: 'peter', name: 'Peter Jansen', email: 'billing@north.example', roles: 'Billing contact' },
]

export const People: Story = {
  name: 'People table and details',
  render: () => ({
    components: { SectionCard, UsersTable, DetailsModal, MoreActionsMenu, MoreActionsItem },
    setup: () => ({
      people,
      selected: ref<UsersTableRow | null>(null),
      columns: [
        { key: 'user', label: 'User', sortValue: ({ name }) => name.toLowerCase() },
        { key: 'role', label: 'Role' },
        { key: 'status', label: 'Status' },
        { key: 'lastSignIn', label: 'Last sign-in' },
      ] satisfies UsersTableColumn[],
    }),
    template: `
      <div class="max-w-3xl pb-48">
        <SectionCard title="People" :count="String(people.length)">
          <template #actions><a class="text-meta font-semibold text-accent" href="#">Users page →</a></template>
          <UsersTable :rows="people" :columns="columns" layout="participant-detail" openable @open="selected = $event">
            <template #actions="{ row }">
              <MoreActionsMenu v-if="row.status" variant="user-row" :label="'Actions for ' + row.name">
                <MoreActionsItem v-if="row.status === 'Invited'">Resend invitation</MoreActionsItem>
                <MoreActionsItem v-else>Force password reset</MoreActionsItem>
                <MoreActionsItem tone="destructive">Revoke access</MoreActionsItem>
              </MoreActionsMenu>
            </template>
          </UsersTable>
        </SectionCard>
        <DetailsModal v-if="selected" :title="selected.name" :subtitle="selected.email" :status="selected.status"
          :rows="[{ label: 'Role', value: selected.roles }]" @close="selected = null" />
      </div>`,
  }),
}

const systems = (): SystemListItem[] =>
  (designParticipantProfile().linkedSystems?.m2mClients ?? []).map((system) => ({
    ...system,
    kind: system.name === 'Customs gateway' ? 'GENERAL' : 'CLIENT',
    lastActivityAt: DESIGN_SYSTEM_ACTIVITY[system.id] ?? null,
  }))

export const Systems: Story = {
  name: 'Systems table',
  render: () => ({
    components: { ParticipantSystemsTable },
    setup: () => ({ systems: systems() }),
    template: `
      <div class="flex max-w-3xl flex-col gap-6 pb-48">
        <section class="max-w-xl rounded-card border border-line bg-white py-3">
          <h3 class="px-5 pb-2 text-label font-semibold text-ink-secondary">Active participant</h3>
          <ParticipantSystemsTable :systems="systems" :participant-suspended="false" />
        </section>
        <section class="rounded-card border border-line bg-white py-3">
          <h3 class="px-5 pb-2 text-label font-semibold text-ink-secondary">Suspended participant: lifting a system is off</h3>
          <ParticipantSystemsTable :systems="systems.map((s) => s.status === 'ACTIVE' ? { ...s, status: 'SUSPENDED' } : s)" participant-suspended />
        </section>
      </div>`,
  }),
}

const EVENTS: TimelineEvent[] = [
  { key: '1', label: 'Participant suspended', reason: 'Investigation into token misuse.', date: '14 Nov 2026', actor: 'Anneke Boekeloo-van der Smit', dot: 'bg-status-review' },
  { key: '2', label: 'System archived: Legacy EDI', date: '2 Nov 2026', actor: 'Joost de Wit' },
  { key: '3', label: 'Request approved, now a participant', date: '12 Mar 2026', actor: 'Anneke Boekeloo-van der Smit', dot: 'bg-status-approved' },
  { key: '4', label: 'Request created', date: '4 Mar 2026', actor: 'Arda Yilmaz' },
]

export const Timeline: Story = {
  name: 'Activity timeline',
  render: () => ({
    components: { ActivityTimeline },
    setup: () => ({ EVENTS }),
    template: `<div class="max-w-md rounded-card border border-line bg-white p-5"><ActivityTimeline :events="EVENTS" /></div>`,
  }),
}

const account = (status: UserListItem['status'], fullName: string): UserListItem => ({
  id: fullName,
  fullName,
  email: `${fullName.toLowerCase().replace(' ', '.')}@north.example`,
  status,
  memberships: [],
  lastSignInAt: null,
  invitedAt: null,
  credentials: ['AUTHENTICATOR'],
  passwordResetPending: false,
})

/** The ⋮ menu of a person at the participant, per account state. The last active participant admin keeps their access. */
export const PersonMenu: Story = {
  name: 'Person menu',
  render: () => ({
    components: { UserActionsMenu },
    setup: () => ({
      rows: [
        { label: 'Active', user: account('ACTIVE', 'Joost Bakker'), lastAdmin: false },
        { label: 'Last active admin', user: account('ACTIVE', 'Arda Yilmaz'), lastAdmin: true },
        { label: 'Invited', user: account('INVITED', 'Lotte Peters'), lastAdmin: false },
        { label: 'Expired', user: account('EXPIRED', 'Sanne Bakker'), lastAdmin: false },
      ],
    }),
    template: `
      <div class="flex flex-wrap gap-16 pb-96">
        <section v-for="row in rows" :key="row.label" class="flex w-72 items-center justify-between gap-3">
          <span class="text-label text-ink-secondary">{{ row.label }}</span>
          <UserActionsMenu :user="row.user" participant-id="north" :last-admin="row.lastAdmin" />
        </section>
      </div>`,
  }),
}
