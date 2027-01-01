import type { Meta, StoryObj } from '@storybook/vue3-vite'

import ReviewProgressCard from '@/components/ReviewProgressCard.vue'

/** The card above the review's steps that counts down step 0's documents without a kind. */
const meta = { title: 'Admin portal/Review progress card' } satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

/** Not done (with its lead and bar), and done (green, the bar gone). */
export const States: Story = {
  render: () => ({
    components: { ReviewProgressCard },
    template: `
      <div class="flex max-w-xl flex-col gap-4">
        <ReviewProgressCard testid="sorting" mark="0" title="Documenten controleren" :done="1" :total="3" count="1 van 3 met soort"
          lead="Geef elk document een soort in het documentenpaneel." />
        <ReviewProgressCard testid="sorted" mark="0" title="Documenten controleren" :done="3" :total="3" count="3 van 3 met soort" />
      </div>`,
  }),
}
