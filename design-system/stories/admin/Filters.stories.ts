import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { ref } from 'vue'

import FilterButton from '@/components/filters/FilterButton.vue'
import FilterOption from '@/components/filters/FilterOption.vue'
import KpiCard from '@/components/filters/KpiCard.vue'
import RequestMarkers from '@/components/RequestMarkers.vue'
import RequestOwnerLabel from '@/components/RequestOwnerLabel.vue'
import StatusChip from '@/components/StatusChip.vue'

const meta = { title: 'Admin portal/Filters' } satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

/** What the list's own filters put in an option: the same labels and markers as in the rows. */
export const MenuWithListLabels: Story = {
  name: 'Filter menu — owners and markers',
  render: () => ({
    components: { FilterButton, FilterOption, RequestOwnerLabel, RequestMarkers },
    setup: () => ({ owners: ref(true), markers: ref(true) }),
    template: `
      <div class="flex gap-80 pb-56">
        <FilterButton v-model:open="owners" label="Action with">
          <FilterOption :checked="false" :count="12"><RequestOwnerLabel owner="admin" /></FilterOption>
          <FilterOption :checked="false" :count="9"><RequestOwnerLabel owner="applicant" /></FilterOption>
        </FilterButton>
        <FilterButton v-model:open="markers" label="Markers">
          <FilterOption :checked="false" :count="3"><RequestMarkers decorative overdue /> Overdue</FilterOption>
          <FilterOption :checked="false" :count="2"><RequestMarkers decorative :overdue="false" flagged-reason="Flagged" /> Flagged</FilterOption>
          <FilterOption :checked="false" :count="3"><RequestMarkers decorative :overdue="false" is-new /> New</FilterOption>
        </FilterButton>
      </div>`,
  }),
}

/** One card is on at a time; a dash while the list is still loading. */
export const Kpis: Story = {
  name: 'KPI cards',
  render: () => ({
    components: { KpiCard, StatusChip },
    setup: () => ({ on: ref('NeedsReview') }),
    template: `
      <div class="grid max-w-5xl grid-cols-4 gap-3">
        <KpiCard v-for="[status, value] in [['NeedsReview', 12], ['Created', 4], ['InProgress', 3], ['SentBack', null]]" :key="status"
          :pressed="on === status" :value="value" @toggle="on = on === status ? null : status">
          <template #label><StatusChip :status="status" class="self-start" /></template>
        </KpiCard>
      </div>`,
  }),
}

export const ReadOnlyKpis: Story = {
  name: 'Register KPI cards',
  render: () => ({
    components: { KpiCard },
    template: `
      <div class="grid max-w-4xl grid-cols-3 gap-4">
        <KpiCard display :value="12480"><template #label>Tokens exchanged</template>Today</KpiCard>
        <KpiCard display loading :value="null"><template #label>Tokens exchanged</template>Today</KpiCard>
        <KpiCard display :value="null"><template #label>Tokens exchanged</template>Could not load</KpiCard>
      </div>`,
  }),
}
