import type { Meta, StoryObj } from '@storybook/vue3-vite'

import ParticipantStatusChip from '@/components/ParticipantStatusChip.vue'
import StatusChip from '@/components/StatusChip.vue'

const STATUSES = ['Created', 'InProgress', 'SentBack', 'NeedsReview', 'Approved', 'Declined', 'Cancelled', 'Archived', 'Active', 'Suspended', 'Terminated', 'Invited', 'Expired', 'Revoked', 'Inactive', 'NoAccess'] as const

const meta = {
  title: 'Shared/Status chip',
  component: StatusChip,
  argTypes: {
    status: { control: 'select', options: STATUSES },
    size: { control: 'inline-radio', options: ['default', 'large'] },
  },
  args: { status: 'NeedsReview', size: 'default' },
} satisfies Meta<typeof StatusChip>

export default meta
type Story = StoryObj<typeof meta>

export const Playground: Story = {}

export const AllStatuses: Story = {
  render: () => ({
    components: { StatusChip },
    setup: () => ({ statuses: STATUSES }),
    template: `
      <div class="flex flex-col gap-4">
        <div v-for="size in ['default', 'large']" :key="size" class="flex flex-wrap items-center gap-3">
          <StatusChip v-for="status in statuses" :key="status" :status="status" :size="size" />
        </div>
      </div>`,
  }),
}

export const Participant: Story = {
  render: () => ({
    components: { ParticipantStatusChip },
    template: `
      <div class="flex flex-col gap-4">
        <div v-for="size in ['default', 'large']" :key="size" class="flex items-center gap-3">
          <ParticipantStatusChip status="Active" :size="size" />
          <ParticipantStatusChip status="Suspended" :size="size" />
        </div>
      </div>`,
  }),
}
