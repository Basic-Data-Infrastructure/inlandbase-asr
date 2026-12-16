import type { Meta, StoryObj } from '@storybook/vue3-vite'

import ActivityCard, { type ActivityCardItem } from '@/components/ActivityCard.vue'

const meta = { title: 'Shared/Activity card' } satisfies Meta
export default meta

const items: readonly ActivityCardItem[] = [
  { label: 'Request approved', date: '16 Nov 2026', actor: 'Anneke de Vries', dot: 'bg-status-approved' },
  { label: 'Authorisation checked', reason: 'The signed letter matches the contact person.', date: '15 Nov 2026', actor: 'Anneke de Vries', dot: 'bg-accent' },
  { label: 'Request submitted', date: '12 Nov 2026', dot: 'bg-line-strong' },
]

export const Variants: StoryObj<typeof meta> = {
  name: 'With and without activity',
  render: () => ({
    components: { ActivityCard },
    setup: () => ({ items }),
    template: `
      <div class="flex max-w-modal flex-col gap-4">
        <ActivityCard title="Activity" :items="items" empty-label="No activity yet." />
        <ActivityCard title="Activity" :items="[]" empty-label="No activity yet." />
      </div>`,
  }),
}
