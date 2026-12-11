import type { Meta, StoryObj } from '@storybook/vue3-vite'

import CheckOutcomeIcon from '@/components/CheckOutcomeIcon.vue'
import EmptyState from '@/components/EmptyState.vue'
import ServiceUnavailable from '@/components/ServiceUnavailable.vue'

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
