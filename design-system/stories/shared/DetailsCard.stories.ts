import type { Meta, StoryObj } from '@storybook/vue3-vite'

import DetailsCard, { type DetailsCardRow } from '@/components/DetailsCard.vue'

const meta = { title: 'Shared/Details card', component: DetailsCard } satisfies Meta
export default meta

const rows: readonly DetailsCardRow[] = [
  { label: 'Name', value: 'Anneke de Vries' },
  { label: 'Role', value: 'Director' },
  { label: 'Email address', value: 'anneke@acme.example', breakAll: true },
  { label: 'Telephone', value: '—' },
]

export const ContactPerson: StoryObj<typeof meta> = {
  name: 'Contact person',
  args: { title: 'Contact person', rows },
  render: (args) => ({
    components: { DetailsCard },
    setup: () => ({ args }),
    template: '<DetailsCard v-bind="args" class="max-w-modal" />',
  }),
}

export const RowWithNote: StoryObj<typeof meta> = {
  ...ContactPerson,
  name: 'Row with a note',
  args: {
    title: 'General information',
    rows: [{ label: 'MFA', value: 'Not set up', note: 'No second sign-in step' }],
  },
}
