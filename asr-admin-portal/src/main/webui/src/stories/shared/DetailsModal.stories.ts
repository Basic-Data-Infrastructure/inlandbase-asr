import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { ref } from 'vue'

import ControlButton from '@/components/ControlButton.vue'
import DetailsModal from '@/components/DetailsModal.vue'

const meta = {
  title: 'Shared/Modals/Details',
  component: DetailsModal,
  argTypes: {
    status: {
      control: 'select',
      options: ['None', 'Active', 'Invited', 'Inactive', 'Suspended', 'Archived'],
      mapping: { None: undefined },
    },
  },
  render: (args) => ({
    components: { ControlButton, DetailsModal },
    setup: () => ({ args, open: ref(true) }),
    template: `
      <ControlButton @click="open = true">Open details</ControlButton>
      <DetailsModal v-if="open" v-bind="args" @close="open = false" />`,
  }),
} satisfies Meta<typeof DetailsModal>
export default meta
type Story = StoryObj<typeof meta>

export const DetailsOnly: Story = {
  args: {
    title: 'Arda Yilmaz',
    subtitle: 'arda.yilmaz@north.example · Participant admin, Signatory',
    subtitleDesktopOnly: true,
    status: 'Active',
    rows: [
      { label: 'Name', value: 'Arda Yilmaz', desktopOnly: true },
      { label: 'Email', value: 'arda.yilmaz@north.example', breakAll: true },
      { label: 'Role', value: 'Participant admin, Signatory' },
      { label: 'MFA', value: 'Set up' },
      { label: 'Last signed in', value: 'Yesterday' },
    ],
  },
}

const emptyActivity = { title: 'Activity', items: [], emptyLabel: 'No activity yet.' }

export const WithActivity: Story = {
  args: {
    title: 'TMS link',
    subtitle: '00000000-0000-4000-8000-000000000c11 · Client system',
    status: 'Suspended',
    rows: [
      { label: 'Type', value: 'Client system' },
      { label: 'Client ID', value: 'system-00000000-0000-4000-8000-000000000c11', breakAll: true },
      { label: 'Valid from', value: '12 Mar 2026' },
      { label: 'Reason for suspension', value: 'Certificate expired.' },
    ],
    activity: {
      ...emptyActivity,
      items: [
        { label: 'System suspended', reason: 'Certificate expired.', date: '20 Nov 2026 · 08:12', actor: 'Anneke de Vries', dot: 'bg-status-review' },
        { label: 'System registered', date: '12 Mar 2026 · 10:00', actor: 'Joost de Wit', dot: 'bg-status-approved' },
      ],
    },
  },
}

export const EmptyActivity: Story = {
  args: { ...DetailsOnly.args, activity: emptyActivity },
}
