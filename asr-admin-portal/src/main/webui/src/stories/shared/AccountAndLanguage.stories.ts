import type { Meta, StoryObj } from '@storybook/vue3-vite'

import AccountMenu from '@/components/AccountMenu.vue'
import LocaleSelector from '@/components/LocaleSelector.vue'

const meta = { title: 'Shared/Account and language' } satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const Account: Story = {
  render: () => ({
    components: { AccountMenu },
    template: `<div class="w-72"><AccountMenu name="Anneke de Vries" email="anneke@example.org" /></div>`,
  }),
}

export const AccountWithoutEmail: Story = {
  name: 'Account, no email',
  render: () => ({
    components: { AccountMenu },
    template: `<div class="w-72"><AccountMenu name="Arda Yilmaz" /></div>`,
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
