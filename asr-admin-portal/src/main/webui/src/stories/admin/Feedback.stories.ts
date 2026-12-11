import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { onMounted } from 'vue'

import EmptyStateCard from '@/components/EmptyStateCard.vue'
import ImportStateIcon from '@/components/ImportStateIcon.vue'
import RequestMarkers from '@/components/RequestMarkers.vue'
import Toast from '@/components/Toast.vue'
import { useToasts } from '@/composables/useToasts'
import type { ImportTaskState } from '@/lib/importTaskState'
import DecisionPanel from '@/views/admin/DecisionPanel.vue'

const IMPORT_STATES: (ImportTaskState | 'PENDING')[] = ['PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED', 'FAILED_UNKNOWN']

const meta = { title: 'Admin portal/Feedback' } satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const EmptyCard: Story = {
  name: 'Empty state card',
  render: () => ({
    components: { EmptyStateCard },
    template: `
      <div class="flex max-w-xl flex-col gap-6">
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

export const Markers: Story = {
  name: 'Request markers',
  render: () => ({
    components: { RequestMarkers },
    template: `
      <div class="flex flex-col gap-3">
        <RequestMarkers :overdue="false" is-new />
        <RequestMarkers overdue />
        <RequestMarkers :overdue="false" flagged-reason="Check the KvK extract" />
        <RequestMarkers overdue is-new flagged-reason="Check the KvK extract" />
      </div>`,
  }),
}

export const Toasts: Story = {
  render: () => ({
    components: { AppToast: Toast },
    setup: () => {
      const { push } = useToasts()
      onMounted(() => {
        push('Request approved')
        push('Could not save the note', 'error')
      })
    },
    template: `<AppToast />`,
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
