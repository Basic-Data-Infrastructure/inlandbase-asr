import type { Meta, StoryObj } from '@storybook/vue3-vite'

import Alert from '@/components/Alert.vue'
import ChangesRequestedCallout from '@/components/ChangesRequestedCallout.vue'
import InformationRequestNotice from '@/components/InformationRequestNotice.vue'
import RefuseToSignModal from '@/components/RefuseToSignModal.vue'
import SentBackNotice from '@/components/SentBackNotice.vue'
import { seedMockInformationRequest } from '@/data/mock'
import { PARTICIPANT_ID } from '@/data/mock/participantFixtures'
import AppErrorView from '@/views/AppErrorView.vue'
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

/** A question from the register administrator on the home page; "Answer" opens the modal, and once sent it is gone. */
export const InformationRequest: Story = {
  name: 'Information request (home page)',
  loaders: [async () => seedMockInformationRequest()],
  render: () => ({
    components: { InformationRequestNotice },
    setup: () => ({ PARTICIPANT_ID }),
    template: `<div class="max-w-3xl"><InformationRequestNotice :participant-id="PARTICIPANT_ID" /></div>`,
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

export const NoAccess: Story = {
  name: 'No access',
  render: () => ({
    components: { AppErrorView },
    template: `
      <div class="grid grid-cols-2 gap-6">
        <AppErrorView kind="no-access" brand="applicant.brand" participant="North Sea Logistics B.V." />
        <AppErrorView kind="no-access" brand="applicant.brand" participant="North Sea Logistics B.V." show-logout />
      </div>
    `,
  }),
}

/** The page behind an invitation link that no longer works: a signatory's in onboarding, and a colleague's. */
export const DeadInvitationLinks: Story = {
  name: 'Dead invitation links',
  render: () => ({
    components: { AppErrorView },
    template: `
      <div class="grid grid-cols-3 gap-6">
        <AppErrorView kind="invitation-expired" brand="applicant.brand" />
        <AppErrorView kind="invitation-ended" brand="applicant.brand" />
        <AppErrorView kind="user-invitation-ended" brand="applicant.brand" />
      </div>
    `,
  }),
}
