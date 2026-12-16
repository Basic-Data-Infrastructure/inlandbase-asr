import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { ref } from 'vue'

import MoreActionsItem from '@/components/MoreActionsItem.vue'
import MoreActionsMenu from '@/components/MoreActionsMenu.vue'
import StatusChip from '@/components/StatusChip.vue'
import Checkbox from '@/components/Checkbox.vue'
import SortHeader from '@/components/filters/SortHeader.vue'
import DataTable from '@/components/table/DataTable.vue'
import DataTableActions from '@/components/table/DataTableActions.vue'
import DataTableGroupRow from '@/components/table/DataTableGroupRow.vue'
import DataTableHeader from '@/components/table/DataTableHeader.vue'
import DataTableMessage from '@/components/table/DataTableMessage.vue'
import DataTableRow from '@/components/table/DataTableRow.vue'
import DataTableRowLink from '@/components/table/DataTableRowLink.vue'
import UsersTable from '@/components/users/UsersTable.vue'
import type { UsersTableColumn, UsersTableRow } from '@/components/users/usersTable'

/**
 * The portals' one table. Every list (requests, participants, systems, users, the dashboard's cards) is a
 * `DataTable`; a list only brings its columns and cells. The whole row opens it, with hover feedback in column layouts.
 */
const meta = { title: 'Shared/Data table' } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const people = [
  { id: 'arda', name: 'Arda Yilmaz', email: 'arda.yilmaz@north.example', roles: 'Participant admin, Primary contact', status: 'Active', lastSignIn: 'Yesterday' },
  { id: 'sanne', name: 'Sanne Bakker', email: 'sanne.bakker@north.example', roles: 'Signatory', status: 'Invited', lastSignIn: '—' },
  { id: 'eva', name: 'Eva Smit', email: 'eva.smit@north.example', roles: 'IT responsible, Signatory', status: 'Inactive', lastSignIn: '2 Oct 2026' },
] as const

const components = {
  DataTable, DataTableHeader, DataTableRow, DataTableRowLink, DataTableActions, DataTableGroupRow, DataTableMessage,
  MoreActionsMenu, MoreActionsItem, StatusChip, SortHeader, Checkbox,
}

const header = `
  <DataTableHeader>
    <SortHeader label="User" sort="ascending" />
    <span role="columnheader">Role</span>
    <span role="columnheader">Status</span>
    <span role="columnheader">Last sign-in</span>
    <span role="columnheader" class="sr-only">Actions</span>
  </DataTableHeader>`

const row = `
  <DataTableRow v-for="person in people" :key="person.id" openable>
    <span role="cell" class="flex w-full min-w-0 flex-col">
      <DataTableRowLink :muted="person.status === 'Inactive'" @open="opened = person.name">{{ person.name }}</DataTableRowLink>
      <span class="truncate text-note text-ink-muted">{{ person.email }}</span>
    </span>
    <span role="cell" class="min-w-0 text-meta text-ink">{{ person.roles }}</span>
    <span role="cell" class="flex items-center"><StatusChip :status="person.status" /></span>
    <span role="cell" class="text-meta text-ink-muted">{{ person.lastSignIn }}</span>
    <DataTableActions>
      <MoreActionsMenu variant="user-row" :label="'Actions for ' + person.name">
        <MoreActionsItem>Resend invitation</MoreActionsItem>
        <MoreActionsItem tone="destructive">Deactivate</MoreActionsItem>
      </MoreActionsMenu>
    </DataTableActions>
  </DataTableRow>`

const setup = () => ({ people, opened: ref<string | null>(null) })
const opened = `<p class="mt-3 text-meta text-ink-muted">Opened: {{ opened ?? '—' }}</p>`

export const Default: Story = {
  name: 'Default (rows open)',
  render: () => ({
    components,
    setup,
    template: `<div class="max-w-4xl pb-32"><DataTable grid="grid-cols-(--participant-people-cols)">${header}${row}</DataTable>${opened}</div>`,
  }),
}

export const Selected: Story = {
  name: 'Selectable, one row selected',
  render: () => ({
    components,
    setup: () => ({ people, selected: ref(new Set(['sanne'])) }),
    template: `
      <div class="max-w-4xl pb-32">
        <DataTable grid="grid-cols-[24px_minmax(0,1.6fr)_minmax(0,1.3fr)_8rem_2rem]">
          <DataTableHeader>
            <span role="columnheader" class="contents"><Checkbox :model-value="false" :indeterminate="true" /></span>
            <span role="columnheader">User</span><span role="columnheader">Role</span><span role="columnheader">Status</span>
            <span role="columnheader" class="sr-only">Actions</span>
          </DataTableHeader>
          <DataTableRow v-for="person in people" :key="person.id" openable :selected="selected.has(person.id)">
            <span role="cell" class="contents">
              <Checkbox class="relative z-10" :model-value="selected.has(person.id)" @update:model-value="selected.has(person.id) ? selected.delete(person.id) : selected.add(person.id)" />
            </span>
            <span role="cell" class="flex min-w-0 flex-col">
              <DataTableRowLink to="#">{{ person.name }}</DataTableRowLink>
              <span class="truncate text-note text-ink-muted">{{ person.email }}</span>
            </span>
            <span role="cell" class="min-w-0 text-meta text-ink">{{ person.roles }}</span>
            <span role="cell" class="flex items-center"><StatusChip :status="person.status" /></span>
            <DataTableActions>
              <MoreActionsMenu variant="queue-row" :label="'Actions for ' + person.name">
                <MoreActionsItem>Archive</MoreActionsItem>
                <MoreActionsItem tone="destructive">Delete</MoreActionsItem>
              </MoreActionsMenu>
            </DataTableActions>
          </DataTableRow>
        </DataTable>
      </div>`,
  }),
}

export const Stacked: Story = {
  name: 'Stacked (participant portal, narrow)',
  render: () => ({
    components: { UsersTable, MoreActionsItem, MoreActionsMenu },
    setup: () => ({
      opened: ref<string | null>(null),
      layouts: ['w-full max-w-90', 'w-full max-w-4xl'],
      columns: [
        { key: 'user', label: 'User' },
        { key: 'signals', label: 'Signals' },
        { key: 'role', label: 'Role' },
        { key: 'status', label: 'Status' },
        { key: 'joined', label: 'Joined' },
      ] satisfies UsersTableColumn[],
      rows: people.map((person): UsersTableRow => ({
        id: person.id,
        name: person.name,
        email: person.email,
        roles: person.roles,
        status: person.status,
        isSelf: person.id === 'arda',
        joined: person.id === 'sanne' ? 'Invited 10 Nov 2026' : '10 Feb 2026',
        expiredInvitation: person.id === 'sanne' ? 'Invitation expired on 24 November 2026' : undefined,
        deactivated: person.id === 'eva' ? 'Deactivated on 2 October 2026' : undefined,
      })),
    }),
    template: `
      <div class="flex flex-col items-start gap-6 pb-32">
        <UsersTable v-for="width in layouts" :key="width" :class="width" :rows="rows" :columns="columns"
          layout="organization" openable @open="opened = $event.name">
          <template #actions="{ row }">
            <MoreActionsMenu variant="user-row" :label="'Actions for ' + row.name">
              <MoreActionsItem v-if="row.status === 'Invited'">Resend invitation</MoreActionsItem>
              <MoreActionsItem v-else-if="row.status === 'Inactive'">Reactivate</MoreActionsItem>
              <MoreActionsItem v-else>Change roles</MoreActionsItem>
            </MoreActionsMenu>
          </template>
        </UsersTable>
        ${opened}
      </div>`,
  }),
}

export const Groups: Story = {
  name: 'Grouped (inactive under active)',
  render: () => ({
    components,
    setup: () => ({ active: people.slice(0, 2), inactive: people.slice(2), opened: ref(null) }),
    template: `
      <div class="max-w-4xl pb-32">
        <DataTable grid="grid-cols-(--participant-people-cols)">
          ${header}
          <DataTableRow v-for="person in active" :key="person.id" openable>
            <span role="cell"><DataTableRowLink>{{ person.name }}</DataTableRowLink></span>
            <span role="cell" class="text-meta">{{ person.roles }}</span>
            <span role="cell"><StatusChip :status="person.status" /></span>
            <span role="cell" class="text-meta text-ink-muted">{{ person.lastSignIn }}</span>
            <span role="cell"></span>
          </DataTableRow>
          <DataTableGroupRow>Inactive</DataTableGroupRow>
          <DataTableRow v-for="person in inactive" :key="person.id" openable>
            <span role="cell"><DataTableRowLink muted>{{ person.name }}</DataTableRowLink></span>
            <span role="cell" class="text-meta">{{ person.roles }}</span>
            <span role="cell"><StatusChip :status="person.status" /></span>
            <span role="cell" class="text-meta text-ink-muted">{{ person.lastSignIn }}</span>
            <span role="cell"></span>
          </DataTableRow>
        </DataTable>
      </div>`,
  }),
}

export const Compact: Story = {
  name: 'Compact (dashboard card)',
  render: () => ({
    components,
    setup,
    template: `
      <div class="flex max-w-2xl flex-col gap-6">
        <DataTable grid="grid-cols-(--dashboard-reminder-cols)" density="compact">
          <DataTableHeader><span role="columnheader">Waiting on</span><span role="columnheader">Requests</span></DataTableHeader>
          <DataTableRow v-for="(person, i) in people" :key="person.id" openable>
            <span role="cell"><DataTableRowLink to="#">{{ person.name }}</DataTableRowLink></span>
            <span role="cell" class="text-meta text-ink-muted">{{ i + 2 }}</span>
          </DataTableRow>
        </DataTable>
        <DataTable grid="grid-cols-(--dashboard-reminder-cols)" density="compact">
          <DataTableHeader hidden><span role="columnheader">Event</span><span role="columnheader">When</span></DataTableHeader>
          <DataTableRow v-for="person in people" :key="person.id" openable>
            <span role="cell"><DataTableRowLink to="#">{{ person.name }} signed in</DataTableRowLink></span>
            <span role="cell" class="text-meta text-ink-muted">{{ person.lastSignIn }}</span>
          </DataTableRow>
        </DataTable>
      </div>`,
  }),
}

export const NotOpenable: Story = {
  name: 'Rows that open nothing',
  render: () => ({
    components,
    setup,
    template: `
      <div class="max-w-4xl pb-32">
        <DataTable grid="grid-cols-(--participant-people-cols)">
          ${header}
          <DataTableRow v-for="person in people" :key="person.id">
            <span role="cell" class="flex min-w-0 flex-col"><span class="truncate text-body font-semibold text-ink">{{ person.name }}</span><span class="truncate text-note text-ink-muted">{{ person.email }}</span></span>
            <span role="cell" class="text-meta">{{ person.roles }}</span>
            <span role="cell"><StatusChip :status="person.status" /></span>
            <span role="cell" class="text-meta text-ink-muted">{{ person.lastSignIn }}</span>
            <span role="cell"></span>
          </DataTableRow>
        </DataTable>
      </div>`,
  }),
}

export const Loading: Story = {
  render: () => ({
    components,
    template: `<div class="max-w-4xl"><DataTable grid="grid-cols-(--participant-people-cols)">${header}<DataTableMessage kind="loading">Loading users…</DataTableMessage></DataTable></div>`,
  }),
}

export const Empty: Story = {
  name: 'Empty (filtered)',
  render: () => ({
    components,
    template: `
      <div class="max-w-4xl">
        <DataTable grid="grid-cols-(--participant-people-cols)">${header}
          <DataTableMessage kind="empty">No users match these filters.<button type="button" class="cursor-pointer font-semibold text-accent hover:underline">Clear all</button></DataTableMessage>
        </DataTable>
      </div>`,
  }),
}
