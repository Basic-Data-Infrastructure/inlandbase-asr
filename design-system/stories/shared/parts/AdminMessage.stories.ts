import type { Meta, StoryObj } from '@storybook/vue3-vite'

import AdminMessage from '@/components/AdminMessage.vue'
import ControlButton from '@/components/ControlButton.vue'

/**
 * A message from the register administrator, as the applicant or participant reads it. One look for both: a request
 * that was sent back, and a question in a reassessment.
 */
const meta = { title: 'Shared/Details/Message from the administrator', component: AdminMessage } satisfies Meta<typeof AdminMessage>

export default meta
type Story = StoryObj<typeof meta>

const SENT_BACK = 'Stuur een recent uittreksel uit het KvK-handelsregister mee.'
const QUESTION = 'Uw adres in het KvK-handelsregister is gewijzigd. Klopt het nieuwe vestigingsadres? Stuur een document mee waaruit dat blijkt.'

export const Default: Story = {
  args: { message: SENT_BACK, sentAt: '2026-12-21T09:00:00Z' },
}

export const EveryVariant: Story = {
  name: 'Every variant',
  render: () => ({
    components: { AdminMessage, ControlButton },
    setup: () => ({ SENT_BACK, QUESTION, sentAt: '2026-12-21T09:00:00Z' }),
    template: `
      <div class="flex max-w-3xl flex-col gap-6">
        <AdminMessage :message="SENT_BACK" :sent-at="sentAt" />
        <AdminMessage :message="QUESTION" :sent-at="sentAt">
          <template #action><ControlButton size="md">Beantwoorden</ControlButton></template>
        </AdminMessage>
        <AdminMessage :message="SENT_BACK" :sent-at="sentAt">
          <ul><li><button type="button" class="cursor-pointer font-medium text-accent underline underline-offset-2">volmacht.pdf: upload een vervangend document</button></li></ul>
        </AdminMessage>
        <AdminMessage :sent-at="sentAt" />
      </div>`,
  }),
}
