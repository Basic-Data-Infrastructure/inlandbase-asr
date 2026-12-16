import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { ref } from 'vue'

import type { DocumentOption } from '@/components/ProofDocumentList.vue'
import type { DocumentTypeTag } from '@/components/DocumentTypeTags.vue'
import ProofDocumentList from '@/components/ProofDocumentList.vue'

const meta = { title: 'Admin/Proof per step' } satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const TYPES: DocumentTypeTag[] = [
  { id: 'register-extract', label: 'KvK-uittreksel', tone: 'sky', icon: 'building-2' },
  { id: 'shareholder-register', label: 'Aandeelhoudersregister', tone: 'brown', icon: 'users' },
  { id: 'articles', label: 'Statuten / oprichtingsakte', tone: 'teal', icon: 'book-open' },
  { id: 'identity', label: 'Identiteit', tone: 'indigo', icon: 'id-card' },
  { id: 'signing-authority', label: 'Tekenbevoegdheid', tone: 'plum', icon: 'gavel' },
  { id: 'other', label: 'Overig', tone: 'slate', icon: 'file' },
]

const doc = (id: string, title: string, kind: string | undefined, suggested = false): DocumentOption => ({
  id,
  title,
  meta: '',
  kind,
  suggested,
})

/** A step with four documents: the two whose kind counts for it start ticked. */
const FEW: DocumentOption[] = [
  doc('kvk', 'kvk-acme.pdf', 'register-extract', true),
  doc('articles', 'statuten-2019.pdf', 'articles', true),
  doc('mandate', 'volmacht-acme.pdf', undefined),
  doc('board', 'scan_0042.pdf', 'signing-authority'),
]

/** Fifteen documents, some with long names: the suggested ones in the row, the rest under "+ Document". */
const MANY: DocumentOption[] = [
  doc('m1', 'KvK-uittreksel_Rotterdam-Trade-Logistics-BV_2026-11-28_gewaarmerkt.pdf', 'register-extract', true),
  doc('m2', 'statuten-definitief-notariele-akte-2019.pdf', 'articles', true),
  doc('m3', 'id-kopie-arda-anya.jpg', 'identity'),
  doc('m4', 'bestuursbesluit-aansluiting.pdf', 'signing-authority'),
  ...Array.from({ length: 11 }, (_, i) => doc(`x${i}`, `scan_00${40 + i}.pdf`, 'other')),
]

/** Every look side by side. The box on a tag ticks or unticks it; a click on its name opens it on the page. */
export const AllStates: Story = {
  name: 'All states',
  render: () => ({
    components: { ProofDocumentList },
    setup: () => ({
      TYPES,
      FEW,
      MANY,
      few: ref<string[]>(['kvk', 'articles']),
      many: ref<string[]>(['m1', 'm2']),
      answered: ref<string[]>(['kvk', 'articles']),
    }),
    template: `
      <div class="flex max-w-xl flex-col gap-8 text-body">
        <section class="flex flex-col gap-2">
          <h3 class="text-label font-semibold text-ink-secondary">Four documents: the suggested ones start ticked</h3>
          <ProofDocumentList v-model="few" :documents="FEW" :kind-tags="TYPES" testid="few" />
        </section>
        <section class="flex flex-col gap-2">
          <h3 class="text-label font-semibold text-ink-secondary">Fifteen documents, long names: the rest under "+ Document"</h3>
          <ProofDocumentList v-model="many" :documents="MANY" :kind-tags="TYPES" testid="many" />
        </section>
        <section class="flex flex-col gap-2">
          <h3 class="text-label font-semibold text-ink-secondary">Answered: only the ticked documents, read only</h3>
          <ProofDocumentList v-model="answered" :documents="FEW" :kind-tags="TYPES" readonly testid="answered" />
        </section>
        <section class="flex flex-col gap-2">
          <h3 class="text-label font-semibold text-ink-secondary">Locked (the step waits on another)</h3>
          <ProofDocumentList v-model="few" :documents="FEW" :kind-tags="TYPES" disabled testid="locked" />
        </section>
      </div>
    `,
  }),
}
