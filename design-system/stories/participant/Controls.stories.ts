import type { Meta, StoryObj } from '@storybook/vue3-vite'

import CredentialRow from '@/components/CredentialRow.vue'
import NavEntryIcon from '@/components/NavEntryIcon.vue'
import RegisterExtractUpload from '@/components/RegisterExtractUpload.vue'

const meta = { title: 'Participant portal/Controls' } satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const Credential: Story = {
  render: () => ({
    components: { CredentialRow },
    template: `
      <div class="flex max-w-xl flex-col gap-4">
        <CredentialRow label="Client ID" display-value="asr-acme-logistics" copy-value="asr-acme-logistics" copy-label="Copy" copy-test-id="copy-1" />
        <CredentialRow label="Client secret" :display-value="undefined" :copy-value="undefined" copy-label="Copy" copy-disabled-reason="Shown once, after it is created" copy-test-id="copy-2" />
      </div>`,
  }),
}

export const NavigationIcons: Story = {
  name: 'Navigation icons',
  render: () => ({
    components: { NavEntryIcon },
    setup: () => ({ icons: ['overview', 'organisation', 'systems'] as const }),
    template: `
      <div class="flex flex-col gap-3 text-ink">
        <div v-for="icon in icons" :key="icon" class="flex items-center gap-3">
          <NavEntryIcon :icon="icon" />
          <span class="font-mono text-meta text-ink-secondary">{{ icon }}</span>
        </div>
      </div>`,
  }),
}

export const RegisterExtract: Story = {
  name: 'Register extract upload',
  render: () => ({
    components: { RegisterExtractUpload },
    template: `
      <div class="flex max-w-xl flex-col gap-6">
        <RegisterExtractUpload />
        <RegisterExtractUpload uploading />
      </div>`,
  }),
}
