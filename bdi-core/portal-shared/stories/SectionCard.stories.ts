import type { Meta, StoryObj } from '@storybook/vue3-vite'

import ControlButton from '@/components/ControlButton.vue'
import SectionCard from '@/components/SectionCard.vue'

const meta = { title: 'Shared/Details/Section card' } satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const Blocks: Story = {
  name: 'Section card',
  render: () => ({
    components: { ControlButton, SectionCard },
    template: `
      <div class="flex max-w-2xl flex-col gap-5 bg-canvas p-5">
        <SectionCard title="Documents" count="3"><p class="text-body-sm text-ink-secondary">Body with padding.</p></SectionCard>
        <SectionCard title="Systems" count="3 active · 1 suspended">
          <template #actions><ControlButton variant="secondary" size="sm">Systems list</ControlButton></template>
          <p class="text-body-sm text-ink-secondary">No systems yet.</p>
        </SectionCard>
        <SectionCard title="Company details"><p class="text-meta">Read-only company details.</p></SectionCard>
        <SectionCard title="Contacts" count="2"><p class="text-meta">Two contacts</p></SectionCard>
        <SectionCard title="Documents">
          <template #actions><ControlButton variant="secondary" size="sm">View all</ControlButton></template>
          <p class="text-meta">No documents yet.</p>
        </SectionCard>
        <SectionCard title="Identification" flush><p class="px-5 py-3 text-body-sm text-ink-secondary">Flush: the content brings its own padding.</p></SectionCard>
      </div>`,
  }),
}
