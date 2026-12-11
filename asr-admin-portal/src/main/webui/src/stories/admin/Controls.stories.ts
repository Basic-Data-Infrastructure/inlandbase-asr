import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { ref } from 'vue'

import Checkbox from '@/components/Checkbox.vue'
import MoreActionsItem from '@/components/MoreActionsItem.vue'
import MoreActionsMenu from '@/components/MoreActionsMenu.vue'

const meta = { title: 'Admin portal/Controls' } satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const Checkboxes: Story = {
  render: () => ({
    components: { Checkbox },
    setup: () => ({ on: ref(true), off: ref(false) }),
    template: `
      <div class="flex flex-col gap-3 text-body">
        <label class="flex items-center gap-3"><Checkbox v-model="off" /> Not checked</label>
        <label class="flex items-center gap-3"><Checkbox v-model="on" /> Checked</label>
        <label class="flex items-center gap-3"><Checkbox :model-value="false" indeterminate /> Some selected</label>
        <label class="flex items-center gap-3"><Checkbox :model-value="false" disabled /> Disabled</label>
      </div>`,
  }),
}

export const MoreActions: Story = {
  name: 'More actions menu',
  render: () => ({
    components: { MoreActionsMenu, MoreActionsItem },
    template: `
      <div class="flex justify-end pb-64">
        <MoreActionsMenu label="More actions">
          <MoreActionsItem hint="Marks the request for a colleague to look at.">Flag</MoreActionsItem>
          <MoreActionsItem tone="accent">Send reminder</MoreActionsItem>
          <MoreActionsItem disabled>Export</MoreActionsItem>
          <MoreActionsItem tone="destructive">Archive</MoreActionsItem>
        </MoreActionsMenu>
      </div>`,
  }),
}
