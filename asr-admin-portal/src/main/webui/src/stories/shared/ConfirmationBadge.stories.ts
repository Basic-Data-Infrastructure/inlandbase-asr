import type { Meta, StoryObj } from '@storybook/vue3-vite'
import ConfirmationBadge, { type ConfirmationAction } from '@/components/ConfirmationBadge.vue'

const examples: { action: ConfirmationAction; label: string }[] = [
  { action: 'approve', label: 'Approve / Reactivate' },
  { action: 'reject', label: 'Decline' },
  { action: 'sendBack', label: 'Send back' },
  { action: 'passwordReset', label: 'Force password reset' },
  { action: 'archive', label: 'Archive' },
  { action: 'delete', label: 'Delete' },
  { action: 'suspend', label: 'Suspend' },
  { action: 'flag', label: 'Flag / Unflag' },
  { action: 'remind', label: 'Send reminder' },
]

const meta = {
  title: 'Shared/Modals/Confirmation badges',
  component: ConfirmationBadge,
} satisfies Meta<typeof ConfirmationBadge>

export default meta
type Story = StoryObj<typeof meta>

export const Gallery: Story = {
  args: { action: 'approve' },
  parameters: { controls: { disable: true } },
  render: () => ({
    components: { ConfirmationBadge },
    setup: () => ({ examples }),
    template: `<ul aria-label="Confirmation badges" class="grid max-w-2xl grid-cols-2 gap-x-6 gap-y-8 p-4 desktop:grid-cols-4">
      <li v-for="{ action, label } in examples" :key="action" class="flex flex-col items-center gap-2 text-center">
        <ConfirmationBadge :action="action" />
        <span class="text-label font-medium text-ink">{{ label }}</span>
      </li>
    </ul>`,
  }),
}
