import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { spyOn } from 'storybook/test'
import { ref } from 'vue'
import DocumentPreviewModal from '@/components/DocumentPreviewModal.vue'
import EvidenceDetailsModal from '@/components/EvidenceDetailsModal.vue'
import { onboardingDataSource } from '@/data'
import { buildOnboardingRequestFixtures } from '@/data/mock/fixtures'
import { mockPdf } from '@/data/mock/mockPdf'

// The portal-shared dialogs that show a stored document or a piece of evidence; both portals open them.
const meta = { title: 'Shared/Modals/Document and evidence' } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>
type DialogStory = StoryObj<{ state?: string }>

// Each story mounts the real dialog and lets the reader close and reopen it.
function dialog(component: object, tag: string): DialogStory {
  return { render: (args) => ({
    components: { PreviewDialog: component },
    setup: () => ({ args, open: ref(true) }),
    template: `<button class="rounded-control border border-line-strong px-4 py-2" @click="open = true">Open dialog</button><PreviewDialog ${tag} />`,
  }) }
}
const MISSING_DOCUMENT_ID = 'storybook-missing-document'
const AVAILABLE_DOCUMENT_ID = 'storybook-available-document'

export const DocumentPreview: DialogStory = {
  ...dialog(DocumentPreviewModal, `v-if="open" :key="args.state" @close="open = false"
    :document-id="args.state === 'Unavailable' ? '${MISSING_DOCUMENT_ID}' : '${AVAILABLE_DOCUMENT_ID}'"
    :file-name="args.state === 'Unavailable' ? 'missing.pdf' : 'vollmacht.pdf'"`),
  args: { state: 'Available' },
  argTypes: {
    state: { name: 'State', options: ['Available', 'Unavailable'], control: 'inline-radio' },
  },
  beforeEach: () => {
    const download = onboardingDataSource.downloadDocument.bind(onboardingDataSource)
    const mock = spyOn(onboardingDataSource, 'downloadDocument').mockImplementation(async (id) => {
      if (id === MISSING_DOCUMENT_ID) throw new Error('Document unavailable')
      if (id === AVAILABLE_DOCUMENT_ID) return mockPdf('Sample authorisation', ['Acme Logistics B.V.', 'Illustrative document for the preview.'])
      return download(id)
    })
    return () => { mock.mockRestore() }
  },
}
export const EvidenceDetails: Story = {
  render: () => ({
    components: { EvidenceDetailsModal },
    setup: () => {
      const request = buildOnboardingRequestFixtures(Date.now())[0]!
      const evidence = request.identifiers?.flatMap((identifier) => identifier.evidences ?? []).find((entry) => entry.type === 'RegisterExtract')
      return { open: ref(true), evidence }
    },
    template: `<button @click="open = true">Open evidence details</button><EvidenceDetailsModal v-if="open && evidence" :evidence="evidence" @close="open = false" />`,
  }),
}
/** For the applicant: the register and the date head it, without the badge and the source. */
export const EvidenceDetailsWithHeading: Story = {
  render: () => ({
    components: { EvidenceDetailsModal },
    setup: () => {
      const request = buildOnboardingRequestFixtures(Date.now())[0]!
      const evidence = request.identifiers?.flatMap((identifier) => identifier.evidences ?? []).find((entry) => entry.type === 'RegisterExtract')
      return { open: ref(true), evidence }
    },
    template: `<button @click="open = true">Open evidence details</button><EvidenceDetailsModal v-if="open && evidence" :evidence="evidence" heading="Details from the KvK register" @close="open = false" />`,
  }),
}
