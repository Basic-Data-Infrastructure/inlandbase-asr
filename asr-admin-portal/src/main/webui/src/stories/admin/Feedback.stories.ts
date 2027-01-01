import type { Meta, StoryObj } from '@storybook/vue3-vite'

import ControlIcon from '@/components/ControlIcon.vue'
import EmptyStateCard from '@/components/EmptyStateCard.vue'
import ImportStateIcon from '@/components/ImportStateIcon.vue'
import type { ImportTaskState } from '@/lib/importTaskState'
import DecisionPanel from '@/views/admin/DecisionPanel.vue'

const IMPORT_STATES: (ImportTaskState | 'PENDING')[] = ['PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED', 'FAILED_UNKNOWN']

const meta = { title: 'Admin portal/Feedback' } satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const EmptyCard: Story = {
  name: 'Empty state card',
  render: () => ({
    components: { EmptyStateCard, ControlIcon },
    template: `
      <div class="flex max-w-xl flex-col gap-6">
        <EmptyStateCard compact heading="Nothing is waiting for you" body="There are no open tasks.">
          <template #icon><ControlIcon name="check" size="md" /></template>
        </EmptyStateCard>
        <EmptyStateCard heading="No requests" body="New onboarding requests will appear here." />
        <EmptyStateCard heading="Could not load the requests" body="Check your connection and try again." retry-label="Try again" />
      </div>`,
  }),
}

export const ImportStates: Story = {
  name: 'Import state icons',
  render: () => ({
    components: { ImportStateIcon },
    setup: () => ({ states: IMPORT_STATES }),
    template: `
      <div class="flex flex-col gap-3">
        <div v-for="state in states" :key="state" class="flex items-center gap-3 text-ink">
          <ImportStateIcon :state="state" class="size-5" />
          <span class="font-mono text-meta text-ink-secondary">{{ state }}</span>
        </div>
      </div>`,
  }),
}

export const DecisionDialogs: Story = {
  name: 'Request decision dialogs',
  render: () => ({
    components: { DecisionPanel },
    template: `
      <DecisionPanel
        request-id="storybook-request"
        legal-name="Acme Logistics B.V."
        :evaluation="{ decisions: [] }"
        decidable
      />`,
  }),
}
