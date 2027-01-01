import type { Meta, StoryObj } from '@storybook/vue3-vite'

import type { DocumentOption } from '@/components/ProofDocumentList.vue'
import ReasonVerdict from '@/components/ReasonVerdict.vue'

/**
 * The answer box under a check or a step: the administrator's reason, with Reject and Accept inside the box. Once
 * answered it stays in place, tinted green or red, with when and who. Where the request has documents, the step's
 * evidence list sits above it.
 */
const meta = { title: 'Admin portal/Answer box' } satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const DOCUMENTS: DocumentOption[] = [
  { id: 'a', title: 'Handelsregisterauszug.pdf', meta: 'Applicant · 12 Nov 2026', suggested: true },
  { id: 'b', title: 'Vollmacht.pdf', meta: 'Applicant · 12 Nov 2026' },
]

const submit = async () => {
  await new Promise((resolve) => setTimeout(resolve, 600))
  return true
}

const STATES = [
  { title: 'Open', props: {} },
  { title: 'Accept only (all checks good)', props: { acceptOnly: true, acceptLabel: 'Stap goedkeuren' } },
  { title: 'Accept not possible yet', props: { acceptDisabled: true } },
  {
    title: 'Accepted',
    props: { answer: 'accepted', savedReason: 'Uittreksel gecontroleerd, gegevens kloppen.', savedAt: '17 nov 2026 · 11:03', savedBy: 'Anneke Boekeloo-van der Smit' },
  },
  {
    title: 'Accepted, with linked documents',
    props: {
      answer: 'accepted',
      savedReason: 'Handelsregisterauszug gecontroleerd.',
      savedAt: '17 nov 2026 · 11:03',
      savedBy: 'Anneke Boekeloo-van der Smit',
      documents: DOCUMENTS,
      linkedDocuments: ['a', 'b'],
    },
  },
  {
    title: 'Rejected',
    props: { answer: 'rejected', savedReason: 'Machtiging is niet ondertekend.', savedAt: '17 nov 2026 · 11:05', savedBy: 'Anneke Boekeloo-van der Smit' },
  },
  { title: 'The step has a document of a kind that counts (ticked to start with)', props: { documents: DOCUMENTS, documentsRequired: true } },
  { title: 'No document of a kind that counts yet (Accept stays off)', props: { documents: [], documentsRequired: true } },
  { title: 'Error after pressing a button', props: { error: 'Opslaan is mislukt. Probeer het opnieuw.' } },
  { title: 'Disabled (step locked, or request decided)', props: { disabled: true } },
]

export const AllStates: Story = {
  name: 'All states',
  render: () => ({
    components: { ReasonVerdict },
    setup: () => ({ STATES, submit }),
    template: `
      <div class="flex max-w-xl flex-col gap-8 pb-64">
        <section v-for="(state, i) in STATES" :key="i" class="flex flex-col gap-2">
          <h3 class="text-label font-semibold text-ink-secondary">{{ state.title }}</h3>
          <ReasonVerdict
            v-bind="state.props"
            :accept-testid="'accept-' + i"
            :reject-testid="'reject-' + i"
            :field-testid="'box-' + i"
            :submit="submit"
          />
        </section>
      </div>`,
  }),
}
