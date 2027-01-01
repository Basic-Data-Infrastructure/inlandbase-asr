import type { Meta, StoryObj } from '@storybook/vue3-vite'

import { computed, ref } from 'vue'

import ActivityCard, { type ActivityCardItem } from '@/components/ActivityCard.vue'
import ShowAllToggle from '@/components/ShowAllToggle.vue'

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

const checks: readonly ActivityCardItem[] = [
  { label: 'We found your details in the KvK register', reason: 'Rotterdam Trade B.V. · Wilhelminakade 909, 3072 AP Rotterdam', date: '23 Dec 2026 · 10:42', dot: 'bg-status-approved', opens: true },
  { label: 'The KvK register has a different address from the one you entered', reason: 'Waalhaven Z.z. 12, 3089 JH Rotterdam', date: '23 Dec 2026 · 10:01', dot: 'bg-status-review', opens: true },
  { label: 'The KvK register has a different name and address from the ones you entered', reason: 'Rotterdam Holding B.V. · Stationsplein 45, 3013 AK Rotterdam', date: '22 Dec 2026 · 16:20', dot: 'bg-status-review', opens: true },
  { label: 'According to the KvK register, your organisation is no longer registered', reason: 'Since 24 Oct 2026', date: '22 Dec 2026 · 11:05', dot: 'bg-status-review', opens: true },
  { label: 'We could not get your details from the KvK register', date: '23 Dec 2026 · 09:12', dot: 'bg-line-strong' },
]

export const OpeningLines: StoryObj<typeof meta> = {
  name: 'Lines that open, and a list that starts short',
  render: () => ({
    components: { ActivityCard, ShowAllToggle },
    setup: () => {
      const expanded = ref(false)
      return { checks, expanded, shown: computed(() => (expanded.value ? checks : checks.slice(0, 2))) }
    },
    template: `
      <div class="max-w-modal">
        <ActivityCard title="Activity" :items="shown" empty-label="No activity yet.">
          <template #footer><ShowAllToggle v-model:expanded="expanded" class="self-start" :count="checks.length" /></template>
        </ActivityCard>
      </div>`,
  }),
}
