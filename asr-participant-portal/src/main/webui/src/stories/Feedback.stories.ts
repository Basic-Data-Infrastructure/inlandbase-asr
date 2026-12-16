import type { Meta, StoryObj } from '@storybook/vue3-vite'

import Alert from '@/components/Alert.vue'
import ChangesRequestedCallout from '@/components/ChangesRequestedCallout.vue'
import RefuseToSignModal from '@/components/RefuseToSignModal.vue'
import SentBackNotice from '@/components/SentBackNotice.vue'
import type { RejectedItem } from '@/lib/rejectedItems'

const meta = { title: 'Participant portal/Feedback' } satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const REJECTED: RejectedItem[] = [
  { kind: 'document', step: 2, evidenceId: 'ev-1', label: 'kvk-uittreksel.pdf' },
  { kind: 'terms', step: 3 },
]

export const AlertMessage: Story = {
  name: 'Alert',
  render: () => ({
    components: { Alert },
    template: `<div class="max-w-xl"><Alert message="We could not save your changes. Try again in a moment." /></div>`,
  }),
}

export const ChangesRequested: Story = {
  name: 'Changes requested',
  render: () => ({
    components: { ChangesRequestedCallout },
    setup: () => ({ items: REJECTED }),
    template: `
      <div class="flex max-w-xl flex-col gap-6">
        <ChangesRequestedCallout note="The KvK extract is older than six months. Please upload a recent one." :items="items" />
        <ChangesRequestedCallout />
      </div>`,
  }),
}

/** The wizard's sent-back notice: the modal opens on arrival; close it to see the bar, which opens it again. */
export const SentBack: Story = {
  name: 'Sent back (wizard)',
  render: () => ({
    components: { SentBackNotice },
    setup: () => ({ items: REJECTED }),
    template: `
      <div class="max-w-3xl">
        <SentBackNotice note="The KvK extract is older than six months. Please upload a recent one." :items="items" />
      </div>`,
  }),
}

/** The invited signatory says they will not sign, from the request page or any wizard step; the reason is optional. */
export const RefuseToSign: Story = {
  name: 'Refuse to sign',
  render: () => ({
    components: { RefuseToSignModal },
    template: `<RefuseToSignModal :visible="true" requestor-name="Arda Yilmaz" />`,
  }),
}
