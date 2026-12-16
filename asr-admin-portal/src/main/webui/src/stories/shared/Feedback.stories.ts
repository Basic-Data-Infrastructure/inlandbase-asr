import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { onMounted } from 'vue'

import ActionNotice from '@/components/ActionNotice.vue'
import CheckOutcomeIcon from '@/components/CheckOutcomeIcon.vue'
import EmptyState from '@/components/EmptyState.vue'
import ServiceUnavailable from '@/components/ServiceUnavailable.vue'
import Toast from '@/components/Toast.vue'
import { useToasts } from '@/composables/useToasts'

const meta = { title: 'Shared/Feedback' } satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const CheckOutcomes: Story = {
  render: () => ({
    components: { CheckOutcomeIcon },
    setup: () => ({ outcomes: ['SATISFIED', 'FAILED', 'MISSING', 'PENDING', 'AWAITING_JUDGEMENT', 'NOT_APPLICABLE'] }),
    template: `
      <div class="flex flex-col gap-3">
        <div v-for="outcome in outcomes" :key="outcome" class="flex items-center gap-3">
          <CheckOutcomeIcon :outcome="outcome" />
          <span class="font-mono text-meta text-ink-secondary">{{ outcome }}</span>
        </div>
      </div>`,
  }),
}

export const Empty: Story = {
  render: () => ({
    components: { EmptyState },
    template: `<EmptyState heading="No applications yet" hint="Applications you start will appear here." />`,
  }),
}

export const ServiceUnavailableState: Story = {
  name: 'Service unavailable',
  render: () => ({
    components: { ServiceUnavailable },
    template: `<ServiceUnavailable />`,
  }),
}

/**
 * What happened after an action, on the dark bottom bar (the requests list's bulk bar rolls over into it). A success,
 * a failure, and a result with a follow-up and a dismiss. The bar around it is the caller's.
 */
export const ActionNotices: Story = {
  name: 'Action notice',
  render: () => ({
    components: { ActionNotice },
    template: `
      <div class="flex flex-col items-start gap-4 p-4">
        <div class="w-max rounded-card bg-sidebar shadow-modal">
          <ActionNotice text="Acme Logistics B.V. flagged" :ok="true" />
        </div>
        <div class="w-max rounded-card bg-sidebar shadow-modal">
          <ActionNotice text="2 reminders not sent" :ok="false" />
        </div>
        <div class="w-max rounded-card bg-sidebar shadow-modal">
          <ActionNotice text="Reminder sent to 3 requests. 2 have no email address" :ok="true" action-label="View requests" dismiss-label="Dismiss" />
        </div>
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
