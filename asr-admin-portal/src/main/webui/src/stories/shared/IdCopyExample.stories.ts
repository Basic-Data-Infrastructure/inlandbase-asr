import type { Meta, StoryObj } from '@storybook/vue3-vite'

import IdCopyExample from '@/components/IdCopyExample.vue'

const meta = { title: 'Shared/ID copy example' } satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

/** The drawn ID card the wizard shows in the "Hoe doe ik dat?" tooltip: on its own, and in the dark tooltip. */
export const AllStates: Story = {
  name: 'All states',
  render: () => ({
    components: { IdCopyExample },
    template: `
      <div class="flex flex-wrap items-start gap-8 p-6">
        <IdCopyExample class="w-60" bsn-label="BSN" strip-label="BSN in de strook" />
        <span class="w-max max-w-64 rounded-icon bg-ink px-2 py-1 text-hint font-medium text-white">
          <IdCopyExample class="mb-1.5 w-60" bsn-label="BSN" strip-label="BSN in de strook" />
          Gebruik bijvoorbeeld de app KopieID van de Rijksoverheid. Die dekt uw BSN af en zet "kopie" op de afbeelding.
        </span>
      </div>
    `,
  }),
}
