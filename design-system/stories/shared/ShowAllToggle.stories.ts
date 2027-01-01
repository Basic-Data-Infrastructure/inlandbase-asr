import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { ref } from 'vue'

import ShowAllToggle from '@/components/ShowAllToggle.vue'

const meta = { title: 'Shared/Show all toggle' } satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

/** Under a card's first rows: opens the rest in place. Closed and open side by side; both work. */
export const States: Story = {
  render: () => ({
    components: { ShowAllToggle },
    setup: () => ({ closed: ref(false), open: ref(true) }),
    template: `
      <div class="flex flex-col gap-4 text-meta text-ink-secondary">
        <div class="flex items-center gap-4"><span class="w-24">Closed</span><ShowAllToggle v-model:expanded="closed" :count="7" /></div>
        <div class="flex items-center gap-4"><span class="w-24">Open</span><ShowAllToggle v-model:expanded="open" :count="7" /></div>
      </div>`,
  }),
}
