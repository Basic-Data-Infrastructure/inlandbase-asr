import type { Meta, StoryObj } from '@storybook/vue3-vite'

import ControlButton from '@/components/ControlButton.vue'
import ControlIcon from '@/components/ControlIcon.vue'
import MoreActionsItem from '@/components/MoreActionsItem.vue'
import MoreActionsMenu from '@/components/MoreActionsMenu.vue'

const meta = { title: 'Admin portal/Controls' } satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const DecisionButtons: Story = {
  name: 'Final decision buttons',
  render: () => ({
    components: { ControlButton },
    template: `<div class="flex max-w-4xl flex-col gap-5">
      <section v-for="ready in [false, true]" :key="String(ready)" class="flex flex-col gap-2">
        <h3 class="text-label font-semibold text-ink-secondary">{{ ready ? 'Ready to approve' : 'Review incomplete: Approve still takes the click' }}</h3>
        <div class="flex flex-wrap items-center gap-2.5 rounded-card border border-line bg-white px-5 py-4">
          <ControlButton size="md" class="mr-auto" :disabled="ready">Send back for more information</ControlButton>
          <ControlButton size="md" variant="danger">Decline</ControlButton>
          <ControlButton size="md" variant="approve" icon="check" :aria-disabled="!ready">Approve</ControlButton>
        </div>
      </section>
    </div>`,
  }),
}

export const ButtonIcons: Story = {
  name: 'Button icons',
  render: () => ({
    components: { ControlIcon },
    setup: () => ({ icons: ['check', 'cross', 'enlarge', 'upload', 'download', 'undo', 'info', 'alert'] }),
    template: `<div class="flex flex-col gap-4 text-ink">
      <p class="text-label text-ink-secondary">Decorative icons; the button supplies the accessible name.</p>
      <div v-for="icon in icons" :key="icon" class="flex items-center gap-6">
        <ControlIcon :name="icon" /><ControlIcon :name="icon" size="md" />
        <span class="text-body">{{ icon }}</span>
      </div>
    </div>`,
  }),
}

export const RequestActionMenus: Story = {
  name: 'Request action menus',
  render: () => ({
    components: { MoreActionsMenu, MoreActionsItem },
    template: `<div class="flex flex-wrap gap-12 pb-64">
      <section class="flex w-64 items-center justify-between gap-3">
        <span class="text-label text-ink-secondary">Active request</span>
        <MoreActionsMenu label="Active request actions">
          <MoreActionsItem hint="Mark this request for attention, visible to all administrators.">Flag</MoreActionsItem>
          <MoreActionsItem hint="Remove from the active queue; details and audit trail are preserved.">Archive</MoreActionsItem>
        </MoreActionsMenu>
      </section>
      <section class="flex w-64 items-center justify-between gap-3">
        <span class="text-label text-ink-secondary">Flagged request</span>
        <MoreActionsMenu label="Flagged request actions">
          <MoreActionsItem>Remove flag</MoreActionsItem>
          <MoreActionsItem hint="Remove from the active queue; details and audit trail are preserved.">Archive</MoreActionsItem>
        </MoreActionsMenu>
      </section>
      <section class="flex w-64 items-center justify-between gap-3">
        <span class="text-label text-ink-secondary">Archived request</span>
        <MoreActionsMenu label="Archived request actions">
          <MoreActionsItem hint="Mark this request for attention, visible to all administrators.">Flag</MoreActionsItem>
          <MoreActionsItem tone="destructive" hint="Permanently delete this request. This cannot be undone.">Delete</MoreActionsItem>
        </MoreActionsMenu>
      </section>
    </div>`,
  }),
}
