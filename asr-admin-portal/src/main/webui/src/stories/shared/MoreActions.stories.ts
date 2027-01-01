import type { Meta, StoryObj } from '@storybook/vue3-vite'

import MoreActionsItem from '@/components/MoreActionsItem.vue'
import MoreActionsMenu from '@/components/MoreActionsMenu.vue'

const meta = { title: 'Shared/More actions menu' } satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

/** Every item look: with a hint, accent, disabled, caution and destructive. */
export const Items: Story = {
  name: 'Item looks',
  render: () => ({
    components: { MoreActionsMenu, MoreActionsItem },
    template: `
      <div class="flex justify-end pb-64">
        <MoreActionsMenu label="More actions">
          <MoreActionsItem hint="Mark this request for attention, visible to all administrators.">Flag</MoreActionsItem>
          <MoreActionsItem hint="Remove from the active queue; details and audit trail are preserved.">Archive</MoreActionsItem>
          <MoreActionsItem tone="accent">Send reminder</MoreActionsItem>
          <MoreActionsItem disabled>Export</MoreActionsItem>
          <MoreActionsItem tone="caution" hint="Can be undone by reactivating.">Suspend</MoreActionsItem>
          <MoreActionsItem tone="destructive" hint="Permanently delete this archived request.">Delete</MoreActionsItem>
        </MoreActionsMenu>
      </div>`,
  }),
}

/**
 * The menu at the end of a user's row, as the participant admin sees it on the participant portal's Users page: one
 * per account state. The last active participant admin's items are off and say why.
 */
export const UserRow: Story = {
  name: 'User row (participant portal)',
  render: () => ({
    components: { MoreActionsMenu, MoreActionsItem },
    template: `
      <div class="flex flex-wrap gap-16 pb-64">
        <section class="flex w-72 items-center justify-between gap-3">
          <span class="text-label text-ink-secondary">Active</span>
          <MoreActionsMenu variant="user-row" label="Actions for Sanne Jansen">
            <MoreActionsItem hint="Participant admin, IT responsible or Signatory">Change role</MoreActionsItem>
            <MoreActionsItem tone="destructive" hint="User can no longer sign in">Deactivate</MoreActionsItem>
          </MoreActionsMenu>
        </section>
        <section class="flex w-72 items-center justify-between gap-3">
          <span class="text-label text-ink-secondary">Last active admin</span>
          <MoreActionsMenu variant="user-row" label="Actions for Arda Yilmaz">
            <MoreActionsItem disabled hint="Last active participant admin">Change role</MoreActionsItem>
            <MoreActionsItem disabled hint="Last active participant admin">Deactivate</MoreActionsItem>
          </MoreActionsMenu>
        </section>
        <section class="flex w-72 items-center justify-between gap-3">
          <span class="text-label text-ink-secondary">Invited</span>
          <MoreActionsMenu variant="user-row" label="Actions for Lotte Peters">
            <MoreActionsItem hint="Sends the invitation email again">Resend invitation</MoreActionsItem>
            <MoreActionsItem tone="destructive" hint="The invitation link stops working">Revoke invitation</MoreActionsItem>
          </MoreActionsMenu>
        </section>
        <section class="flex w-72 items-center justify-between gap-3">
          <span class="text-label text-ink-secondary">Inactive</span>
          <MoreActionsMenu variant="user-row" label="Actions for Rob Smit">
            <MoreActionsItem tone="accent" hint="User can sign in again">Reactivate</MoreActionsItem>
          </MoreActionsMenu>
        </section>
      </div>`,
  }),
}
