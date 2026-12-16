import type { Meta, StoryObj } from '@storybook/vue3-vite'

import AccountMenu from '@/components/AccountMenu.vue'
import LocaleSelector from '@/components/LocaleSelector.vue'

const meta = { title: 'Shared/Account and language' } satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const Account: StoryObj<{ email: string }> = {
  args: { email: 'With email' },
  argTypes: {
    email: { name: 'Email', options: ['With email', 'No email'], control: 'inline-radio' },
  },
  render: (args) => ({
    components: { AccountMenu },
    setup: () => ({ args }),
    template: `<div class="w-72"><AccountMenu name="Anneke de Vries" :email="args.email === 'With email' ? 'anneke@example.org' : undefined" /></div>`,
  }),
}

export const Language: Story = {
  render: () => ({
    components: { LocaleSelector },
    template: `<div class="w-48"><LocaleSelector /></div>`,
  }),
}

export const LanguageOnSidebar: Story = {
  name: 'Language, on the sidebar',
  render: () => ({
    components: { LocaleSelector },
    template: `<div class="w-64 bg-sidebar p-4"><LocaleSelector sidebar /></div>`,
  }),
}
