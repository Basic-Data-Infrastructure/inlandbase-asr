import type { Meta, StoryObj } from '@storybook/vue3-vite'

import ehLogo from '@/assets/logos/eherkenning.png'
import kvkLogo from '@/assets/logos/kvk.svg'
import ControlButton from '@/components/ControlButton.vue'
import DataCard, { type DataCardRow } from '@/components/DataCard.vue'
import FormField from '@/components/FormField.vue'
import SourceHead from '@/components/SourceHead.vue'
import { FIELD_CONTROL } from '@/lib/formField'

/**
 * The review's data card: what a source returned or the applicant entered, label and value, lined up with every other
 * card so two cards compare line by line. A source can head it: the register's extract (KvK) or eHerkenning.
 */
const meta = { title: 'Shared/Details/Data card' } satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const KVK_ROWS: DataCardRow[] = [
  { label: 'Statutaire naam', value: 'Acme Logistics B.V.' },
  { label: 'KvK-nummer', value: '68750110' },
  { label: 'Rechtsvorm', value: 'Besloten Vennootschap' },
  { label: 'Adres', value: 'Waalhaven Z.z. 12, 3089 JH Rotterdam', flag: 'Wijkt af van het adres in de aanvraag' },
  { label: 'Ingeschreven sinds', value: '14 jun 2011' },
]
/** The register's facts, as the request page shows them. */
const KVK_FACTS: DataCardRow[] = [
  { label: 'Statutaire naam', value: 'Acme Logistics B.V.' },
  { label: 'KvK-nummer', value: '68750110' },
  { label: 'Rechtsvorm', value: 'Besloten Vennootschap' },
  { label: 'Inschrijvingsstatus', value: 'Ingeschreven sinds 14 jun 2011' },
  { label: 'Vestigingsnummer', value: '000068750110' },
  { label: 'Adres', value: 'Waalhaven Z.z. 12, 3089 JH Rotterdam' },
]
const KVK_STRUCK_OFF: DataCardRow[] = KVK_FACTS.map((row) =>
  row.label === 'Inschrijvingsstatus' ? { ...row, value: 'Uitgeschreven per 30 sep 2026', strong: true } : row,
)
const EH_ROWS: DataCardRow[] = [
  { label: 'Contactpersoon', value: 'Anneke de Vries' },
  { label: 'E-mail', value: 'anneke@acme.example' },
  { label: 'eHerkenning', value: 'Anneke de Vries namens Acme Logistics B.V. · EH3' },
]
const APPLICANT_ROWS: DataCardRow[] = [
  { label: 'Handelsnaam', value: 'Acme Logistics B.V.' },
  { label: 'KvK-nummer', value: '68750110' },
  { label: 'Land', value: 'Nederland' },
  { label: 'Straat', value: 'Waalhaven Zuidzijde 12' },
  { label: 'Plaats', value: '3089 JH Rotterdam' },
]
const TERMS_ROWS: DataCardRow<string>[] = [
  { label: 'Versie', value: '3.0', opens: 'terms' },
  { label: 'Getekend door', value: 'Anneke de Vries · 12 nov 2026' },
]

const LOCKED_ROWS: DataCardRow[] = [
  { label: 'Statutaire naam', value: 'North Sea Logistics B.V.' },
  { label: 'Land', value: 'Nederland' },
]

const REGISTRATION_ROWS: DataCardRow[] = [
  { label: 'Deelnemer-ID', value: '00000000-00…000f01', fullValue: '00000000-0000-4000-8000-000000000f01', mono: true },
  { label: 'KvK-nummer', value: '54888085', status: { tone: 'good', label: 'Geverifieerd' } },
  { label: 'EUID', value: 'NLNHR.54888085', status: { tone: 'good', label: 'Geverifieerd' } },
  { label: 'LEI', value: '724500ABCD1234567833', status: { tone: 'rejected', label: 'Afgewezen' } },
  { label: 'Voorwaarden', value: 'Getekend op 12 mrt 2026' },
  { label: 'Website', value: 'https://a-long-organisation-name.example/organisation/details' },
]

export const Variants: Story = {
  name: 'All variants',
  render: () => ({
    components: { ControlButton, DataCard, FormField, SourceHead },
    setup: () => ({ KVK_FACTS, KVK_STRUCK_OFF, KVK_ROWS, EH_ROWS, APPLICANT_ROWS, TERMS_ROWS, REGISTRATION_ROWS, LOCKED_ROWS, kvkLogo, ehLogo, control: FIELD_CONTROL }),
    template: `
      <div class="flex max-w-3xl flex-col gap-6 rounded-card bg-canvas p-5 pb-64">
        <section>
          <h3 class="text-label font-semibold text-ink-secondary">KvK: the register's extract heads its data</h3>
          <DataCard :rows="KVK_FACTS">
            <template #head>
              <SourceHead :logo="kvkLogo" title="Registeruittreksel" meta="Automatisch · 12 nov 2026" tone="toReview" />
            </template>
          </DataCard>
        </section>
        <section>
          <h3 class="text-label font-semibold text-ink-secondary">KvK: struck off the register, in bold</h3>
          <DataCard :rows="KVK_STRUCK_OFF">
            <template #head>
              <SourceHead :logo="kvkLogo" title="Registeruittreksel" meta="Automatisch · 12 nov 2026" tone="rejected" />
            </template>
          </DataCard>
        </section>
        <section>
          <h3 class="text-label font-semibold text-ink-secondary">Label and value rows, one flagged</h3>
          <DataCard :rows="KVK_ROWS">
            <template #head>
              <SourceHead :logo="kvkLogo" title="Registeruittreksel" meta="Automatisch · 12 nov 2026" tone="toReview" />
            </template>
          </DataCard>
        </section>
        <section>
          <h3 class="text-label font-semibold text-ink-secondary">KvK: fetch failed, the head alone</h3>
          <DataCard>
            <template #head>
              <SourceHead :logo="kvkLogo" title="Registeruittreksel" meta="Ophalen mislukt · 17 nov 2026" tone="rejected" tone-label="Mislukt" />
            </template>
          </DataCard>
        </section>
        <section>
          <h3 class="text-label font-semibold text-ink-secondary">eHerkenning heads the contact person's data</h3>
          <DataCard :rows="EH_ROWS">
            <template #head>
              <SourceHead :logo="ehLogo" title="eHerkenning" meta="Automatisch · 12 nov 2026 · niveau EH3" tone="good" />
            </template>
          </DataCard>
        </section>
        <section>
          <h3 class="text-label font-semibold text-ink-secondary">What the applicant entered</h3>
          <DataCard heading="Ingevuld door de aanvrager" :rows="APPLICANT_ROWS" />
        </section>
        <section>
          <h3 class="text-label font-semibold text-ink-secondary">A value that opens a document (the signed terms)</h3>
          <DataCard :rows="TERMS_ROWS" />
        </section>
        <section>
          <h3 class="text-label font-semibold text-ink-secondary">Compact: a narrower label column, for a narrow column (a person, a participant's details)</h3>
          <DataCard :rows="EH_ROWS" compact />
        </section>
        <section>
          <h3 class="text-label font-semibold text-ink-secondary">Rows with a status: the pills line up at the right edge; a long id shortened, whole on hover</h3>
          <DataCard :rows="REGISTRATION_ROWS" compact />
        </section>
        <section>
          <h3 class="text-label font-semibold text-ink-secondary">The same rows in a narrow card: a status is its icon only, its word on hover</h3>
          <div class="w-90"><DataCard :rows="REGISTRATION_ROWS" /></div>
        </section>
        <section>
          <h3 class="text-label font-semibold text-ink-secondary">Side by side with align-heads: the heads take the tallest height, the lines under them line up</h3>
          <div class="grid grid-cols-2 gap-x-5">
            <DataCard :rows="EH_ROWS" compact align-heads>
              <template #head><SourceHead title="Bedrijfsgegevens" /></template>
            </DataCard>
            <DataCard :rows="REGISTRATION_ROWS" compact align-heads>
              <template #head>
                <SourceHead :logo="kvkLogo" title="Registeruittreksel" meta="Opgehaald uit het register · 10 mrt 2026" tone="good" />
              </template>
            </DataCard>
          </div>
        </section>
        <section>
          <h3 class="text-label font-semibold text-ink-secondary">A number fetched elsewhere, with its own action</h3>
          <DataCard heading="Opgehaald uit het Europese ondernemingsregister">
            <dt class="self-center text-ink-muted">EUID</dt>
            <dd class="flex items-center justify-between gap-x-3 text-ink">
              NLNHR.68750110
              <ControlButton variant="secondary" size="sm">Opnieuw ophalen</ControlButton>
            </dd>
          </DataCard>
        </section>
        <section>
          <h3 class="text-label font-semibold text-ink-secondary">Editable: locked rows, then the fields a reader may change and the card's own buttons (after slot)</h3>
          <div class="max-w-md">
            <DataCard :rows="LOCKED_ROWS" compact>
              <template #head><SourceHead title="Bedrijfsgegevens" /></template>
              <template #after>
                <p class="text-hint text-ink-muted">Statutaire naam, land en identificatie wijzigt u via het registerteam.</p>
                <form class="mt-4 border-t border-line-soft pt-4" @submit.prevent>
                  <div class="grid grid-cols-2 gap-4">
                    <FormField label="Handelsnaam" optional class="col-span-2"><input :class="control" /></FormField>
                    <FormField label="Straat" class="col-span-2"><input :class="control" value="Havenkade" /></FormField>
                    <FormField label="Postcode" error="Vul een geldige postcode in (bijv. 1234 AB)."><input :class="control" aria-invalid="true" value="3011" /></FormField>
                    <FormField label="Plaats"><input :class="control" value="Rotterdam" /></FormField>
                  </div>
                  <div class="mt-5 flex justify-end gap-2">
                    <ControlButton size="md">Annuleren</ControlButton>
                    <ControlButton type="submit" variant="primary" size="md">Opslaan</ControlButton>
                  </div>
                </form>
              </template>
            </DataCard>
          </div>
        </section>
        <section>
          <h3 class="text-label font-semibold text-ink-secondary">Heading with no rows</h3>
          <DataCard heading="Empty" :rows="[]" />
        </section>
      </div>`,
  }),
}
