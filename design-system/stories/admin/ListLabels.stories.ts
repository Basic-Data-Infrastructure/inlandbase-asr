import type { Meta, StoryObj } from '@storybook/vue3-vite'

import RequestOwnerLabel from '@/components/RequestOwnerLabel.vue'

/** The admin request list label that shows who must act. */
const meta = { title: 'Admin portal/List labels' } satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const Owner: Story = {
  name: 'Action with',
  render: () => ({
    components: { RequestOwnerLabel },
    template: `
      <div class="flex items-center gap-3">
        <RequestOwnerLabel owner="admin" />
        <RequestOwnerLabel owner="applicant" />
      </div>`,
  }),
}
