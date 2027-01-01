import type { Meta, StoryObj } from '@storybook/vue3-vite'

import ehLogo from '@/assets/logos/eherkenning.png'
import euFlag from '@/assets/logos/eu-flag.svg'
import kvkLogo from '@/assets/logos/kvk.svg'
import DataCard, { type DataCardRow } from '@/components/DataCard.vue'
import ReviewDocumentCard from '@/components/ReviewDocumentCard.vue'
import SourceHead from '@/components/SourceHead.vue'
import type { Evidence } from '@/data'

/** Every data card the request page uses, one story each, in the order the review shows them. */
const meta = { title: 'Shared/Data card' } satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const evidence = (validationStatus: Evidence['validationStatus']): Evidence => ({
  id: 'story-extract',
  type: 'RegisterExtract',
  validationStatus,
  source: 'Automatic',
  reason: null,
  reasonCode: null,
  details: {},
  createdAt: '2026-12-04T09:00:00Z',
  createdBy: null,
  updatedAt: null,
  supersededAt: null,
  supersededByEvidenceId: null,
})

const REFETCH_BUTTON = `
  <button
    type="button"
    class="h-8 shrink-0 cursor-pointer rounded-control border border-line-strong bg-white px-3 text-label font-medium text-ink hover:bg-canvas"
  >
    <span aria-hidden="true">↻</span>
    Opnieuw ophalen
  </button>`

/** Step 1: the register's extract heads what it returned. */
export const RegisterExtract: Story = {
  name: 'Register extract',
  render: () => ({
    components: { DataCard, ReviewDocumentCard },
    setup: () => ({
      kvkLogo,
      extract: evidence('Pending'),
      rows: [
        { label: 'Statutaire naam', value: 'Rotterdam Trade B.V.' },
        { label: 'KvK-nummer', value: '11223344' },
        { label: 'Rechtsvorm', value: 'Besloten Vennootschap' },
        { label: 'Inschrijvingsstatus', value: 'Ingeschreven sinds 13 okt 2007' },
        { label: 'Vestigingsnummer', value: '000011223344' },
        { label: 'Adres', value: 'Wilhelminakade 909, 3072 AP Rotterdam' },
      ] satisfies DataCardRow[],
    }),
    template: `
      <div class="max-w-2xl">
        <DataCard :rows="rows">
          <template #head>
            <ReviewDocumentCard
              :evidence="extract"
              title="Registeruittreksel"
              meta="Automatisch · 4 dec 2026"
              :logo="kvkLogo"
              :status="{ tone: 'toReview', label: 'In beoordeling' }"
              head-only
              status-marker
            >
              <template #actions>${REFETCH_BUTTON}</template>
            </ReviewDocumentCard>
          </template>
        </DataCard>
      </div>
    `,
  }),
}

/** Step 1, no extract came in: the same head, in red, with fetching again; no rows. */
export const RegisterFailed: Story = {
  name: 'Register extract, fetch failed',
  render: () => ({
    components: { DataCard, ReviewDocumentCard },
    setup: () => ({ kvkLogo, extract: evidence('Rejected') }),
    template: `
      <div class="max-w-2xl">
        <DataCard>
          <template #head>
            <ReviewDocumentCard
              :evidence="extract"
              title="Registeruittreksel"
              meta="Ophalen mislukt · 4 dec 2026"
              :logo="kvkLogo"
              :status="{ tone: 'rejected', label: 'Mislukt' }"
              head-only
              status-marker
            >
              <template #actions>${REFETCH_BUTTON}</template>
            </ReviewDocumentCard>
          </template>
        </DataCard>
      </div>
    `,
  }),
}

/** Step 1: what the applicant entered, under the extract, so the two compare line by line. */
export const EnteredByApplicant: Story = {
  name: 'Entered by the applicant',
  render: () => ({
    components: { DataCard },
    template: `
      <div class="max-w-2xl">
        <DataCard>
          <h4 class="col-span-2 text-label font-semibold text-ink-secondary">Ingevuld door de aanvrager</h4>
          <dt class="text-ink-muted">Land</dt><dd class="text-ink">Nederland</dd>
          <dt class="text-ink-muted">Handelsnaam</dt><dd class="text-ink">Rotterdam Trade</dd>
          <dt class="text-ink-muted">Adres</dt><dd class="text-ink">Wilhelminakade 909, 3072 AP Rotterdam</dd>
          <dt class="text-ink-muted">Website</dt>
          <dd class="break-all text-ink"><a class="text-accent hover:underline" href="#">https://www.rotterdamtrade.example</a></dd>
          <h4 class="col-span-2 mt-3 text-label font-semibold text-ink-secondary">Contactpersoon</h4>
          <dt class="text-ink-muted">Naam</dt><dd class="text-ink">Arda Yilmaz</dd>
          <dt class="text-ink-muted">Functie</dt><dd class="text-ink">Operations Director</dd>
          <dt class="text-ink-muted">E-mail</dt><dd class="text-ink">arda@rotterdamtrade.example</dd>
          <dt class="text-ink-muted">Telefoonnummer</dt><dd class="text-ink">+31 10 214 5500</dd>
        </DataCard>
      </div>
    `,
  }),
}

/** One row per status a fetched identifier can have; hovering a pill shows its one-line tip. */
const IDENTIFIER_ROWS: DataCardRow[] = [
  {
    label: 'EUID',
    value: 'NLNHR.24123456',
    status: { tone: 'good', label: 'Geverifieerd', tip: 'Bron: Europees ondernemingsregister' },
  },
  {
    label: 'LEI',
    value: '724500VKKSH9QOLTFR81',
    status: { tone: 'waiting', label: 'In afwachting', tip: 'Nog niet bevestigd door GLEIF' },
  },
  {
    label: 'Btw-nummer',
    value: 'NL001234567B01',
    status: { tone: 'rejected', label: 'Ongeldig', tip: 'Niet geldig volgens VIES' },
  },
  {
    label: 'KBO-nummer',
    value: '—',
    status: { tone: 'locked', label: 'Niet gevonden', tip: 'Niets gevonden bij KBO' },
  },
]

/** Step 1: the identifiers card, with the EU logo, its date line, its own "fetch again", and all four pill states. */
export const IdentifierStates: Story = {
  name: 'Identifiers, all pill states',
  render: () => ({
    components: { DataCard, SourceHead },
    setup: () => ({ euFlag, rows: IDENTIFIER_ROWS }),
    template: `
      <div class="max-w-2xl">
        <DataCard :rows="rows">
          <template #head>
            <SourceHead :logo="euFlag" title="Opgehaalde identifiers" meta="Automatisch · 4 dec 2026">
              <template #actions>${REFETCH_BUTTON}</template>
            </SourceHead>
          </template>
        </DataCard>
      </div>
    `,
  }),
}

/** Step 2: eHerkenning heads the contact person it confirmed. */
export const Eherkenning: Story = {
  name: 'eHerkenning',
  render: () => ({
    components: { DataCard, SourceHead },
    setup: () => ({
      ehLogo,
      rows: [
        { label: 'Tekenbevoegde', value: 'Anneke de Vries' },
        { label: 'E-mail', value: 'anneke@acme.example' },
        { label: 'eHerkenning', value: 'Anneke de Vries namens Acme Logistics B.V. · EH3' },
      ] satisfies DataCardRow[],
    }),
    template: `
      <div class="max-w-2xl">
        <DataCard :rows="rows">
          <template #head>
            <SourceHead :logo="ehLogo" title="eHerkenning" meta="Automatisch · 29 nov 2026 · niveau EH3" tone="good" />
          </template>
        </DataCard>
      </div>
    `,
  }),
}

/** Step 3: the same head on its own, as proof that eHerkenning confirmed the signatory's authority. */
export const EherkenningHeadOnly: Story = {
  name: 'eHerkenning, head only',
  render: () => ({
    components: { DataCard, SourceHead },
    setup: () => ({ ehLogo }),
    template: `
      <div class="max-w-2xl">
        <DataCard>
          <template #head>
            <SourceHead :logo="ehLogo" title="eHerkenning" meta="Automatisch · 29 nov 2026 · niveau EH3" tone="good" />
          </template>
        </DataCard>
      </div>
    `,
  }),
}

/** Step 3: the signed terms. The version opens the signed document. */
export const SignedTerms: Story = {
  name: 'Signed terms',
  render: () => ({
    components: { DataCard },
    setup: () => ({
      rows: [
        { label: 'Versie', value: '3.0', opens: 'terms' },
        { label: 'Getekend door', value: 'Anneke de Vries · 29 nov 2026' },
      ] satisfies DataCardRow<string>[],
    }),
    template: `
      <div class="max-w-2xl">
        <DataCard :rows="rows" />
      </div>
    `,
  }),
}

/** A reassessment: a changed value (orange), one that fails (red), one that got better (green), an override, a new check. */
export const ReassessmentChanges: Story = {
  name: 'Reassessment, changed values',
  render: () => ({
    components: { DataCard },
    setup: () => ({
      rows: [
        { label: 'Statutaire naam', value: 'North Sea Logistics B.V.' },
        { label: 'KvK-nummer', value: '54888085' },
        {
          label: 'Adres',
          value: 'Havenweg 40, 3089 JB Rotterdam',
          change: { previous: 'Havenweg 12 B, 3089 JB Rotterdam', source: 'KvK', date: '15 sep 2026' },
        },
        {
          label: 'LEI',
          value: '724500ABCD1234567833',
          status: { tone: 'good', label: 'Geverifieerd' },
          change: { previous: 'Ongeldig', source: 'GLEIF', date: '15 sep 2026', tone: 'improved', override: 'Overschreven door Anneke Boekeloo-van der Smit · “LEI wordt vernieuwd bij GLEIF; geen bezwaar voor toelating.”' },
        },
        {
          label: 'EUID',
          value: 'NLNHR.54888085',
          status: { tone: 'rejected', label: 'Ongeldig' },
          change: { previous: 'Geverifieerd', source: 'EUID', date: '15 sep 2026', tone: 'rejected' },
        },
        {
          label: 'LEI (niet gewijzigd)',
          value: '724500ABCD1234567833',
          status: { tone: 'rejected', label: 'Ongeldig' },
          change: { override: 'Overschreven door Anneke Boekeloo-van der Smit · “LEI wordt vernieuwd bij GLEIF; geen bezwaar voor toelating.”' },
        },
        { label: 'btw', value: 'NL001234567B01', tag: 'Nieuw', status: { tone: 'good', label: 'Geverifieerd' } },
      ] satisfies DataCardRow[],
    }),
    template: `<div class="max-w-2xl"><DataCard :rows="rows" /></div>`,
  }),
}
