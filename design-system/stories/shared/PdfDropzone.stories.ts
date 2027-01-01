import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { ref } from 'vue'

import PdfDropzone from '@/components/PdfDropzone.vue'

const meta = { title: 'Shared/PDF drop card' } satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

/** A small stand-in PDF, so the "chosen" state has a real name and size. */
const samplePdf = () => new File([new Uint8Array(232_448)], 'algemene-voorwaarden-2026.pdf', { type: 'application/pdf' })

/**
 * Every look of the card, side by side: one PDF (the Settings terms dialog, the request's document upload) and several
 * at once (the participant's verification step). Drop or choose files to try the error and the "added" list.
 */
export const AllStates: Story = {
  name: 'All states',
  render: () => ({
    components: { PdfDropzone },
    setup: () => {
      const added = ref<string[]>([])
      return {
        empty: ref<File | null>(null),
        chosen: ref<File | null>(samplePdf()),
        missing: ref<File | null>(null),
        idCopy: ref<File | null>(samplePdf()),
        added,
        add: (file: File) => (added.value = [...added.value, file.name]),
      }
    },
    template: `
      <div class="flex max-w-xl flex-col gap-6 text-body">
        <section class="flex flex-col gap-2">
          <h3 class="text-label font-semibold text-ink-secondary">One PDF: empty</h3>
          <PdfDropzone v-model="empty" title="Algemene voorwaarden" testid-prefix="empty" />
        </section>
        <section class="flex flex-col gap-2">
          <h3 class="text-label font-semibold text-ink-secondary">One PDF: chosen</h3>
          <PdfDropzone v-model="chosen" title="Algemene voorwaarden" testid-prefix="chosen" />
        </section>
        <section class="flex flex-col gap-2">
          <h3 class="text-label font-semibold text-ink-secondary">One PDF: sent without a file</h3>
          <PdfDropzone v-model="missing" title="Algemene voorwaarden" missing testid-prefix="missing" />
        </section>
        <section class="flex flex-col gap-2">
          <h3 class="text-label font-semibold text-ink-secondary">One PDF: chosen, own heading (participant's ID copy)</h3>
          <PdfDropzone
            v-model="idCopy"
            title="ID-kopie toevoegen"
            chosen-title="Kopie van uw ID"
            hint="Paspoort of ID-kaart · PDF · max 10 MB"
            testid-prefix="id-copy"
          />
        </section>
        <section class="flex flex-col gap-2">
          <h3 class="text-label font-semibold text-ink-secondary">Several at once (participant's verification step)</h3>
          <PdfDropzone
            multiple
            title="Documenten toevoegen"
            hint="PDF · max. 10 MB per bestand · uittreksels niet ouder dan drie maanden"
            drop-here="Zet de pdf's hier neer"
            choose-label="Bestanden kiezen"
            testid-prefix="multiple"
            @add="add"
          />
          <ul v-if="added.length" class="list-disc pl-5 text-meta text-ink-muted">
            <li v-for="name in added" :key="name">Added: {{ name }}</li>
          </ul>
        </section>
        <section class="flex flex-col gap-2">
          <h3 class="text-label font-semibold text-ink-secondary">Several at once: disabled (uploading, or no identifier yet)</h3>
          <PdfDropzone
            multiple
            disabled
            title="Documenten toevoegen"
            hint="PDF · max. 10 MB per bestand · uittreksels niet ouder dan drie maanden"
            choose-label="Bestanden kiezen"
            testid-prefix="disabled"
          />
        </section>
      </div>`,
  }),
}
