import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { ref } from 'vue'
import StatusGuidePanel from '@/components/StatusGuidePanel.vue'
import SystemDetailsModal from '@/components/systems/SystemDetailsModal.vue'
import UserSupportDialog from '@/components/users/UserSupportDialog.vue'
import ReviewGuideDrawer from '@/views/admin/ReviewGuideDrawer.vue'
import UploadDocumentDialog from '@/views/admin/UploadDocumentDialog.vue'
import CheckEvidenceModal from '@/views/admin/CheckEvidenceModal.vue'
import TermsAndConditionsTab from '@/views/admin/TermsAndConditionsTab.vue'
import { onboardingDataSource } from '@/data'
import { buildOnboardingRequestFixtures } from '@/data/mock/fixtures'
import { applyReviewScenario } from '@/data/mock/reviewScenarios'

const meta = { title: 'Admin portal/Modals/Other dialogs' } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>
type DialogStory = StoryObj<{ state?: string }>
const REQUEST = '22222222-2222-2222-2222-222222222222'

// Each story mounts the real dialog and lets the reader close and reopen it.
function dialog(component: object, tag: string): DialogStory {
  return { render: (args) => ({
    components: { PreviewDialog: component },
    setup: () => ({ args, open: ref(true), requestId: REQUEST }),
    template: `<button class="rounded-control border border-line-strong px-4 py-2" @click="open = true">Open dialog</button><PreviewDialog ${tag} />`,
  }) }
}
export const StatusGuide = dialog(StatusGuidePanel, ':open="open" @close="open = false"')
export const ReviewGuide = dialog(ReviewGuideDrawer, ':open="open" @close="open = false"')
export const UploadTermsVersion = dialog(TermsAndConditionsTab, 'v-model:upload-open="open"')
export const UploadDocument = dialog(UploadDocumentDialog, 'v-model:open="open" :request-id="requestId"')
/** A system's details and activity: the pop-up the systems list and a participant's page open. */
export const SystemDetails: DialogStory = {
  render: (args) => ({
    components: { SystemDetailsModal },
    setup: () => {
      const open = ref(true)
      const base = {
        participantId: 'p-1', participantName: 'North Sea Logistics B.V.', clientId: 'system-00000000-0000-4000-8000-000000000c01',
        keycloakClientId: null, note: null, relationshipType: 'OWN', validUntil: null, suspendedByAssociation: false,
        validFrom: '2026-07-30T09:00:00Z', kind: 'CLIENT', lastActivityAt: '2026-11-20T14:12:00Z',
      }
      const system = () => args.state === 'Empty'
        ? { ...base, id: 'storybook-empty', name: 'New system', status: 'ACTIVE', archived: false, suspended: false, lastActivityAt: null }
        : args.state === 'Suspended'
          ? { ...base, id: '00000000-0000-4000-8000-000000000c01', name: 'Logiflow', status: 'SUSPENDED', archived: false, suspended: true }
          : { ...base, id: '00000000-0000-4000-8000-000000000c01', name: 'Logiflow', status: 'ACTIVE', archived: false, suspended: false }
      return { args, open, system }
    },
    template: `<button class="rounded-control border border-line-strong px-4 py-2" @click="open = true">Open dialog</button>
      <SystemDetailsModal v-if="open" :key="args.state" :system="system()" @close="open = false" />`,
  }),
  args: { state: 'With activity' },
  argTypes: {
    state: { name: 'State', options: ['With activity', 'Suspended', 'Empty'], control: 'inline-radio' },
  },
}
export const CheckEvidence: Story = {
  loaders: [async () => ({ evaluation: await onboardingDataSource.getEvaluation(REQUEST) })],
  render: (_args, { loaded }) => ({
    components: { CheckEvidenceModal },
    setup: () => {
      const now = Date.now()
      const request = buildOnboardingRequestFixtures(now).find((entry) => entry.id === REQUEST)!
      applyReviewScenario(request, 'no-auto-check', now)
      return { open: ref(true), requestId: REQUEST, identifiers: request.identifiers, checks: loaded.evaluation?.attributeRequirements?.flatMap((requirement: { checks?: unknown[] }) => requirement.checks ?? []) ?? [], evidence: request.identifiers?.flatMap((identifier) => identifier.evidences ?? []) ?? [] }
    },
    template: `<button @click="open = true">Open check evidence</button><CheckEvidenceModal v-if="open" :request-id="requestId" label="Authority to represent" review-state="pending" :checks="checks" :identifiers="identifiers" :evidence-pool="evidence" :representative="{ name: 'Klaus Bauer', role: 'Director' }" @close="open = false" />`,
  }),
}

export const UserSupport: StoryObj<{ action: 'passwordReset' | 'credentialsReset' | 'revokeAccess' }> = {
  args: { action: 'passwordReset' },
  argTypes: {
    action: { name: 'Action', options: ['passwordReset', 'credentialsReset', 'revokeAccess'], control: 'inline-radio' },
  },
  loaders: [async () => ({ users: await onboardingDataSource.listAllUsers() })],
  render: (args, { loaded }) => ({
    components: { UserSupportDialog },
    setup: () => ({ args, open: ref(true), user: loaded.users?.[0] }),
    template: `<button class="rounded-control border border-line-strong px-4 py-2" @click="open = true">Open dialog</button>
      <UserSupportDialog :user="open ? user : undefined" :action="args.action"
        :participant-id="user?.memberships[0]?.participantId" :participant-name="user?.memberships[0]?.participantName"
        @close="open = false" @done="open = false" />`,
  }),
}
