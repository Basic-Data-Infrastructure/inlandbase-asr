import type { Meta, StoryObj } from '@storybook/vue3-vite'

import DetailHeaderCard from '@/components/DetailHeaderCard.vue'
import MoreActionsMenu from '@/components/MoreActionsMenu.vue'
import StatusChip from '@/components/StatusChip.vue'

/** The head of a company's detail page: the same bar on the request page and the participant page. */
const meta = {
  title: 'Shared/Detail header',
  component: DetailHeaderCard,
} satisfies Meta<typeof DetailHeaderCard>

export default meta
type Story = StoryObj<typeof meta>

/** The bar with its status chip and ⋮ menu in the actions slot, as both pages fill it. */
const withActions = (status: string) => (args: Story['args']) => ({
  components: { DetailHeaderCard, MoreActionsMenu, StatusChip },
  setup: () => ({ args, status }),
  template: `
    <DetailHeaderCard v-bind="args">
      <template #actions>
        <StatusChip :status="status" size="large" />
        <MoreActionsMenu label="Meer acties" />
      </template>
    </DetailHeaderCard>`,
})

/** The participant page: register number, EUID, country, since when it is active, and the short summary. */
export const Participant: Story = {
  args: {
    title: 'North Sea Logistics B.V.',
    identifiers: ['KvK 54888085', 'EUID NLNHR.54888085'],
    countryCode: 'NL',
    countryName: 'Nederland',
    date: 'Actief sinds 12 mrt 2026',
    summary: ['Besloten Vennootschap', 'Rotterdam'],
  },
  render: withActions('Active'),
}

/** The request page: the same bar, with the day the request was made. */
export const Request: Story = {
  args: {
    title: 'Scheldt Bulk Terminals NV',
    identifiers: ['KBO 0776.123.456', 'EUID BEKBOBCE.0776.123.456'],
    countryCode: 'BE',
    countryName: 'België',
    date: 'Aangemaakt 30 nov 2026',
    summary: ['Naamloze Vennootschap', 'Antwerpen'],
  },
  render: withActions('NeedsReview'),
}

/** Before the register answered: no EUID and no summary yet; the bar keeps what it has. */
export const NothingFetchedYet: Story = {
  args: {
    title: 'Nordwind Fracht GmbH',
    identifiers: [null, null],
    countryCode: 'DE',
    countryName: 'Duitsland',
    date: 'Aangemaakt 30 nov 2026',
    summary: [],
  },
  render: withActions('NeedsReview'),
}
