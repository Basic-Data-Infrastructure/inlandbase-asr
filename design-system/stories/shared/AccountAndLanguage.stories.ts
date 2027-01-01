import type { Meta, StoryObj } from '@storybook/vue3-vite'

import AccountMenu from '@/components/AccountMenu.vue'
import LocaleSelector from '@/components/LocaleSelector.vue'

const meta = { title: 'Shared/Account and language' } satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const VERSIONS: Record<string, { frontend: string; backend?: string }> = {
  SemVer: { frontend: '1.1.0+482', backend: '1.1.0+517' },
  'Commit hash': { frontend: '6d73e02ae', backend: '3bdcd3812' },
  'Frontend only': { frontend: '1.1.0+482' },
}

export const Account: StoryObj<{ email: string; versions: string }> = {
  args: { email: 'With email', versions: 'SemVer' },
  argTypes: {
    email: { name: 'Email', options: ['With email', 'No email'], control: 'inline-radio' },
    versions: { name: 'Versions', options: ['SemVer', 'Commit hash', 'Frontend only'], control: 'inline-radio' },
  },
  render: (args) => ({
    components: { AccountMenu },
    setup: () => ({ args, versions: VERSIONS }),
    template: `<div class="w-72"><AccountMenu name="Anneke de Vries" :email="args.email === 'With email' ? 'anneke@example.org' : undefined" :versions="versions[args.versions]" /></div>`,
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
