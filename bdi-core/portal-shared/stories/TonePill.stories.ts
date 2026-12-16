import type { Meta, StoryObj } from '@storybook/vue3-vite'

import TonePill from '@/components/TonePill.vue'
import type { ReviewTone } from '@/lib/reviewTone'

const meta = { title: 'Shared/Details/Tone pill' } satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const TONES: { tone: ReviewTone; when: string }[] = [
  { tone: 'toReview', when: 'Open: waiting for the administrator' },
  { tone: 'good', when: 'Accepted' },
  { tone: 'rejected', when: 'Rejected' },
  { tone: 'waiting', when: 'Waiting on someone else (the applicant, a fetch)' },
  { tone: 'locked', when: 'Not decidable yet: an earlier step comes first' },
]

export const Pills: Story = {
  name: 'Status pill',
  render: () => ({
    components: { TonePill },
    setup: () => ({ TONES }),
    template: `
      <div class="flex flex-col items-start gap-3">
        <TonePill v-for="row in TONES" :key="row.tone" :tone="row.tone" />
        <p class="mt-2 text-label text-ink-secondary">With a word of its own (an expired extract):</p>
        <TonePill tone="rejected" label="Verlopen" />
      </div>`,
  }),
}
