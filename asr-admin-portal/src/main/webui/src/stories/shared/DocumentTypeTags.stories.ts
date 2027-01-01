import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { ref } from 'vue'

import DocumentTagRow from '@/components/DocumentTagRow.vue'
import DocumentTypeTags, { type DocumentTypeTag } from '@/components/DocumentTypeTags.vue'

const meta = { title: 'Shared/Document type tags' } satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

/** The placeholder types of the review (NL), until the backend's catalogue exists; the wizard has no ID copy. */
const TYPES: DocumentTypeTag[] = [
  { id: 'register-extract', label: 'KvK-uittreksel', tone: 'sky', icon: 'building-2' },
  { id: 'shareholder-register', label: 'Aandeelhoudersregister', tone: 'brown', icon: 'users' },
  { id: 'articles', label: 'Statuten', tone: 'teal', icon: 'book-open' },
  { id: 'identity', label: 'Identiteit', tone: 'indigo', icon: 'id-card' },
  { id: 'signing-authority', label: 'Tekenbevoegdheid', tone: 'plum', icon: 'gavel' },
  { id: 'other', label: 'Overig', tone: 'slate', icon: 'file' },
]

/** The administrator's note on "Overig", shown as the tag's tooltip. */
const NOTES = { other: 'Eén pdf met statuten, KvK-uittreksel en bestuursbesluit' }

/** Every look side by side. Click a tag to pick or unpick it. */
export const AllStates: Story = {
  name: 'All states',
  render: () => ({
    components: { DocumentTypeTags },
    setup: () => ({
      TYPES,
      none: ref<string[]>([]),
      one: ref<string[]>(['register-extract']),
      board: ref<string[]>(['signing-authority']),
      identity: ref<string[]>(['identity']),
      other: ref<string[]>(['other']),
      NOTES,
      missing: ref<string[]>([]),
      readonly: ref<string[]>(['register-extract']),
    }),
    template: `
      <div class="flex max-w-xl flex-col gap-6 text-body">
        <section class="flex flex-col gap-2">
          <h3 class="text-label font-semibold text-ink-secondary">Nothing picked yet</h3>
          <DocumentTypeTags v-model="none" :options="TYPES" aria-label="What is this document?" />
        </section>
        <section class="flex flex-col gap-2">
          <h3 class="text-label font-semibold text-ink-secondary">One picked: a click on another tag moves the pick there</h3>
          <DocumentTypeTags v-model="one" :options="TYPES" aria-label="What is this document?" />
        </section>
        <section class="flex flex-col gap-2">
          <h3 class="text-label font-semibold text-ink-secondary">Other colours</h3>
          <DocumentTypeTags v-model="board" :options="TYPES" aria-label="What is this document?" />
          <DocumentTypeTags v-model="identity" :options="TYPES" aria-label="What is this document?" />
        </section>
        <section class="flex flex-col gap-2">
          <h3 class="text-label font-semibold text-ink-secondary">Overig with a note: hover or focus the tag for the tooltip</h3>
          <DocumentTypeTags v-model="other" :options="TYPES" :notes="NOTES" aria-label="What is this document?" />
          <DocumentTypeTags v-model="other" :options="TYPES" :notes="NOTES" readonly aria-label="Document type" />
        </section>
        <section class="flex flex-col gap-2">
          <h3 class="text-label font-semibold text-ink-secondary">Required, none picked (Next was pressed)</h3>
          <DocumentTypeTags v-model="missing" :options="TYPES" invalid aria-label="What is this document?" />
        </section>
        <section class="flex flex-col gap-2">
          <h3 class="text-label font-semibold text-ink-secondary">Read-only: only the picked tag</h3>
          <DocumentTypeTags v-model="readonly" :options="TYPES" readonly aria-label="Document type" />
        </section>
        <section class="flex flex-col gap-2">
          <h3 class="text-label font-semibold text-ink-secondary">Read-only and openable: hover darkens the border, a click opens the document</h3>
          <DocumentTypeTags v-model="readonly" :options="TYPES" readonly openable aria-label="Document type" />
        </section>
      </div>`,
  }),
}

/** An upload its sender says the type of: in the application wizard, and in the answer to the register administrator. */
export const UploadRow: Story = {
  name: 'Uploaded document row',
  render: () => ({
    components: { DocumentTagRow },
    setup: () => ({ TYPES, none: ref<string[]>([]), one: ref<string[]>(['other']), missing: ref<string[]>([]), flagged: ref<string[]>(['articles']) }),
    template: `
      <div class="flex max-w-xl flex-col gap-2">
        <DocumentTagRow v-model="none" :options="TYPES" name="huurovereenkomst-havenweg-40.pdf" />
        <DocumentTagRow v-model="one" :options="TYPES" name="huurovereenkomst-havenweg-40.pdf" why="Why this document gets a type." />
        <DocumentTagRow v-model="missing" :options="TYPES" name="huurovereenkomst-havenweg-40.pdf" attempted />
        <DocumentTagRow v-model="flagged" :options="TYPES" name="statuten-2019.pdf" flagged />
      </div>`,
  }),
}
