import type { Meta, StoryObj } from '@storybook/vue3-vite'

import ControlButton from '@/components/ControlButton.vue'
import StatusBanner, { type BannerLine } from '@/components/StatusBanner.vue'
import type { OnboardingStatus } from '@/data'
import { i18n } from '@/i18n'
import { presentationFor } from '@/lib/presentationFor'

/**
 * The one banner over a request's detail page. It shows the request's status (an open request under review has
 * none), and turns red when data could not be fetched. Every variant the page can show.
 */
const meta = { title: 'Shared/Details/Status banner' } satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const t = (key: string, values?: Record<string, unknown>) => i18n.global.t(key, values ?? {})
const DECIDED = 'Door Anneke Boekeloo-van der Smit op 17 nov 2026'

interface Variant {
  name: string
  status?: OnboardingStatus
  holderDeclined?: boolean
  line?: string
  lines?: () => BannerLine[]
  failed?: boolean
}

const VARIANTS: Variant[] = [
  { name: 'Created', status: 'Created' },
  { name: 'In progress', status: 'InProgress' },
  { name: 'Sent back, with the note', status: 'SentBack', line: `${DECIDED} · “Stuur een recent uittreksel uit het handelsregister mee.”` },
  { name: 'Approved', status: 'Approved', line: DECIDED },
  { name: 'Approved: participant and superseded requests', status: 'Approved', line: DECIDED, lines: () => [
    { text: 'Nordwind Fracht GmbH is now an active participant (99999999).', strong: true },
    { text: 'Other applications for the same register identifier were rejected: Rival Logistics B.V. (urn:iso6523:0106:68750110)' },
  ] },
  { name: 'Declined, with the note', status: 'Declined', line: `${DECIDED} · “Bedrijf staat niet ingeschreven in het register.”` },
  { name: 'Cancelled by the applicant', status: 'Cancelled', line: 'Door de aanvrager op 17 nov 2026' },
  { name: 'Not recognised by the account holder', status: 'Cancelled', holderDeclined: true },
  { name: 'Archived', status: 'Archived', line: DECIDED },
  {
    name: 'A long note, cut off on one line',
    status: 'SentBack',
    line: `${DECIDED} · “Het uittreksel is ouder dan drie maanden en de naam van de bestuurder wijkt af van de machtiging; stuur een nieuw uittreksel en een machtiging die door de huidige bestuurder is ondertekend.”`,
  },
  { name: 'Fetch failed: one source', failed: true, lines: () => [{ text: 'KvK: de dienst is niet bereikbaar.' }] },
  {
    name: 'Fetch failed: several sources',
    failed: true,
    lines: () => [{ text: 'KvK: de dienst is niet bereikbaar.' }, { text: 'GLEIF: geen antwoord binnen de tijd.' }],
  },
  { name: 'Fetch failed, no reason recorded', failed: true, lines: () => [{ text: t('details.enrichmentFailed') }] },
  { name: 'Fetch stopped by a conflict', failed: true, lines: () => [{ text: t('details.enrichmentConflict') }] },
]

function propsOf(variant: Variant) {
  if (variant.failed) {
    return {
      tint: 'bg-status-rejected-soft',
      titleClass: 'text-status-rejected',
      title: t('details.banner.fetchFailed.title'),
      lines: variant.lines?.() ?? [],
      alert: true,
    }
  }
  const banner = presentationFor(variant.status!, 'adminDetails', variant.holderDeclined ? 'HolderDeclined' : undefined).banner!
  return {
    tint: banner.soft,
    titleClass: banner.text,
    title: t(banner.titleKey),
    line: variant.line ?? t(banner.textKey),
    lines: variant.lines?.(),
  }
}

export const AllVariants: Story = {
  name: 'All variants',
  render: () => ({
    components: { ControlButton, StatusBanner },
    // Built in render, so the language button changes the copy.
    setup: () => ({ variants: VARIANTS.map((variant) => ({ name: variant.name, props: propsOf(variant) })) }),
    template: `
      <div class="flex max-w-4xl flex-col gap-6">
        <section v-for="variant in variants" :key="variant.name" class="flex flex-col gap-2">
          <h3 class="text-label font-semibold text-ink-secondary">{{ variant.name }}</h3>
          <StatusBanner v-bind="variant.props" />
        </section>
        <section class="flex flex-col gap-2">
          <h3 class="text-label font-semibold text-ink-secondary">Participant attention</h3>
          <StatusBanner
            tint="bg-status-review-soft" title-class="text-status-review"
            title="One item needs attention" line="Oldest verification: 23 July 2026"
          >
            <ControlButton variant="secondary" size="sm">Identification</ControlButton>
          </StatusBanner>
        </section>
        <section class="flex flex-col gap-2">
          <h3 class="text-label font-semibold text-ink-secondary">Title only</h3>
          <StatusBanner tint="bg-status-approved-soft" title-class="text-status-approved" title="Accepted" />
        </section>
      </div>`,
  }),
}
