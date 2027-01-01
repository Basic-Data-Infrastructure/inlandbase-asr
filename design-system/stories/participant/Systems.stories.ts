import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { ref } from 'vue'

import MySystemActionDialog from '@/components/systems/MySystemActionDialog.vue'
import MySystemActionsMenu, { type MySystemAction } from '@/components/systems/MySystemActionsMenu.vue'
import type { System } from '@/data'

const meta = { title: 'Participant portal/Systems' } satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const system = (name: string, state: 'active' | 'suspended' | 'byAssociation' | 'archived'): System => ({
  id: name,
  participantId: 'p-1',
  participantName: 'North Sea Logistics B.V.',
  name,
  clientId: `system-${name.toLowerCase()}`,
  keycloakClientId: null,
  archived: state === 'archived',
  suspended: state === 'suspended' || state === 'byAssociation',
  suspendedByAssociation: state === 'byAssociation',
  status: state === 'archived' ? 'ARCHIVED' : state === 'active' ? 'ACTIVE' : 'SUSPENDED',
  note: null,
  relationshipType: 'OWN',
  validFrom: '2026-07-30T09:00:00Z',
  validUntil: null,
} as System)

const ROWS = [
  { label: 'Active', system: system('Logiflow', 'active'), participantSuspended: false },
  { label: 'Suspended', system: system('Logiflow Sandbox', 'suspended'), participantSuspended: false },
  { label: 'Suspended by the association', system: system('Logiflow Backup', 'byAssociation'), participantSuspended: false },
  { label: 'Participant suspended', system: system('Logiflow', 'active'), participantSuspended: true },
]

/** The ⋮ menu at the end of a My systems row, in every state (an archived row has none); choosing an action opens its reason dialog. */
export const RowMenu: Story = {
  name: 'Row menu and action dialogs',
  render: () => ({
    components: { MySystemActionsMenu, MySystemActionDialog },
    setup: () => {
      const action = ref<{ system: System; kind: MySystemAction } | null>(null)
      return { rows: ROWS, action }
    },
    template: `
      <div class="flex flex-col gap-3">
        <div v-for="row in rows" :key="row.label" class="flex w-96 items-center justify-between rounded-card border border-line bg-white px-5 py-3">
          <span class="text-meta">{{ row.label }}</span>
          <MySystemActionsMenu :system="row.system" :participant-suspended="row.participantSuspended" @action="action = { system: row.system, kind: $event }" />
        </div>
      </div>
      <MySystemActionDialog :action="action" @cancel="action = null" @done="action = null" />`,
  }),
}
