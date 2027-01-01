import type { Meta, StoryObj } from '@storybook/vue3-vite'

import ToneMark from '@/components/ToneMark.vue'
import type { ReviewTone } from '@/lib/reviewTone'

const meta = { title: 'Shared/Details/Tone mark' } satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const TONES: { tone: ReviewTone; when: string }[] = [
  { tone: 'toReview', when: 'Open: waiting for the administrator' },
  { tone: 'good', when: 'Accepted' },
  { tone: 'rejected', when: 'Rejected' },
  { tone: 'waiting', when: 'Waiting on someone else (the applicant, a fetch)' },
  { tone: 'locked', when: 'Not decidable yet: an earlier step comes first' },
]

export const Marks: Story = {
  name: 'Round mark',
  render: () => ({
    components: { ToneMark },
    setup: () => ({ TONES }),
    template: `
      <div class="flex flex-col gap-3 text-body">
        <div class="flex items-center text-label font-semibold text-ink-secondary">
          <span class="w-20">Regular</span><span class="w-20">Small</span><span>When</span>
        </div>
        <div v-for="row in TONES" :key="row.tone" class="flex items-center">
          <span class="w-20"><ToneMark :tone="row.tone" /></span>
          <span class="w-20"><ToneMark :tone="row.tone" size="sm" /></span>
          <span class="text-ink-secondary">{{ row.when }}</span>
        </div>
      </div>`,
  }),
}
