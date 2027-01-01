import type { Meta, StoryObj } from '@storybook/vue3-vite'

import { onboardingDataSource } from '@/data'
import NotesCard from '@/views/admin/NotesCard.vue'
import NotesTab from '@/views/admin/NotesTab.vue'

/**
 * The administrators' notes: a field with "Notitie toevoegen" in it, and the notes below, newest first. Full on the
 * request's Notes tab; as a card with its heading under the review and in a reassessment; dense (no heading, a
 * two-line field) under a document. Reads and writes the portal's mock data,
 * so a note added here shows in the list.
 */
const meta = { title: 'Admin portal/Notes' } satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const GERMAN = '22222222-2222-2222-2222-222222222222'
/** A request of the mock's with nothing on it, for the empty list. */
const DUTCH = '11111111-1111-1111-1111-111111111111'

/** Two notes on the German request, written once per Storybook session (the mock keeps them in memory). */
async function withNotes() {
  if ((await onboardingDataSource.listNotes(GERMAN)).length > 0) return
  await onboardingDataSource.addNote(GERMAN, 'Handelsregisterauszug opgevraagd bij de aanvrager, nog niet ontvangen.')
  await onboardingDataSource.addNote(GERMAN, 'Aanvrager belde: uittreksel komt deze week.')
}

export const Full: Story = {
  name: 'Notes tab, with notes',
  loaders: [withNotes],
  render: () => ({
    components: { NotesTab },
    setup: () => ({ GERMAN }),
    template: `<div class="max-w-3xl rounded-card bg-white"><NotesTab :request-id="GERMAN" /></div>`,
  }),
}

export const Empty: Story = {
  name: 'Notes tab, no notes yet',
  render: () => ({
    components: { NotesTab },
    setup: () => ({ DUTCH }),
    template: `<div class="max-w-3xl rounded-card bg-white"><NotesTab :request-id="DUTCH" /></div>`,
  }),
}

export const Dense: Story = {
  name: 'Under a document (dense)',
  render: () => ({
    components: { NotesTab },
    setup: () => ({ GERMAN }),
    template: `<div class="max-w-lg rounded-card bg-canvas p-3"><NotesTab :request-id="GERMAN" document-id="any-document" dense /></div>`,
  }),
}

export const Card: Story = {
  name: 'Notes card (request review, reassessment)',
  loaders: [withNotes],
  render: () => ({
    components: { NotesCard },
    setup: () => ({ GERMAN }),
    template: `<div class="max-w-3xl bg-canvas p-4"><NotesCard :request-id="GERMAN" /></div>`,
  }),
}
