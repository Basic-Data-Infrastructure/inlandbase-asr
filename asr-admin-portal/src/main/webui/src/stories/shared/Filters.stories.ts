import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { ref } from 'vue'

import FilterButton from '@/components/filters/FilterButton.vue'
import FilterChip from '@/components/filters/FilterChip.vue'
import FilterChips from '@/components/filters/FilterChips.vue'
import FilterGroup from '@/components/filters/FilterGroup.vue'
import FilterOption from '@/components/filters/FilterOption.vue'
import SearchField from '@/components/filters/SearchField.vue'
import SortHeader from '@/components/filters/SortHeader.vue'
import StatusChip from '@/components/StatusChip.vue'

const meta = { title: 'Shared/Filters' } satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

/** Empty and filled. Text shows a cross that empties the field; Tab reaches it, and Escape does the same. */
export const Search: Story = {
  name: 'Search field',
  render: () => ({
    components: { SearchField },
    setup: () => ({ empty: ref(''), filled: ref('Rotterdam') }),
    template: `
      <div class="flex w-64 flex-col gap-3">
        <SearchField v-model="empty" placeholder="Search organisation, contact person" label="Search" />
        <SearchField v-model="filled" placeholder="Search organisation, contact person" label="Search" />
      </div>`,
  }),
}

export const Buttons: Story = {
  name: 'Filter button',
  render: () => ({
    components: { FilterButton },
    template: `
      <div class="flex flex-wrap items-center gap-2">
        <FilterButton label="Status" />
        <FilterButton label="Status" :count="2" />
      </div>`,
  }),
}

/** Checkboxes with counts; a grey option would leave nothing. A group can carry a one-click action. */
export const MenuWithCheckboxes: Story = {
  name: 'Filter menu — checkboxes',
  render: () => ({
    components: { FilterButton, FilterGroup, FilterOption, StatusChip },
    setup: () => ({ open: ref(true), on: ref(new Set(['NeedsReview'])) }),
    template: `
      <div class="pb-72">
        <FilterButton v-model:open="open" label="Status" :count="on.size">
          <FilterGroup title="In review" action="Only these">
            <FilterOption :checked="on.has('NeedsReview')" :count="12" @change="on.has('NeedsReview') ? on.delete('NeedsReview') : on.add('NeedsReview')">
              <StatusChip status="NeedsReview" />
            </FilterOption>
          </FilterGroup>
          <FilterGroup title="Open" action="Only these">
            <FilterOption :checked="false" :count="4"><StatusChip status="Created" /></FilterOption>
            <FilterOption :checked="false" :count="3"><StatusChip status="InProgress" /></FilterOption>
            <FilterOption :checked="false" :count="0"><StatusChip status="SentBack" /></FilterOption>
          </FilterGroup>
        </FilterButton>
      </div>`,
  }),
}

/** A filter that takes one choice uses radios. */
export const MenuWithRadios: Story = {
  name: 'Filter menu — radios',
  render: () => ({
    components: { FilterButton, FilterOption },
    setup: () => ({ open: ref(true), choice: ref('recent') }),
    template: `
      <div class="pb-56">
        <FilterButton v-model:open="open" label="Reminder" :count="choice ? 1 : 0">
          <FilterOption v-for="c in ['sent', 'recent', 'older', 'never']" :key="c" type="radio" name="reminder" :checked="choice === c" :count="3" @change="choice = c">
            {{ { sent: 'Ever sent', recent: 'In the last 7 days', older: 'Over 7 days ago', never: 'Never sent' }[c] }}
          </FilterOption>
        </FilterButton>
      </div>`,
  }),
}

/** One chip. With more than one value, hover or focus it to see them all. */
export const Chip: Story = {
  name: 'Filter chip',
  render: () => ({
    components: { FilterChip },
    template: `
      <div class="flex flex-wrap items-center gap-2 pb-24">
        <FilterChip name="Status" :values="['In review']" />
        <FilterChip name="Country" :values="['Netherlands', 'Belgium', 'Germany']" />
      </div>`,
  }),
}

/** The line under a filter bar: the count, a chip per active filter, and Clear all. Nothing on: only the count. */
export const Chips: Story = {
  name: 'Active filters line',
  render: () => ({
    components: { FilterChips },
    setup: () => ({
      chips: [
        { key: 'status', name: 'Status', values: ['In review'], remove: () => {} },
        { key: 'country', name: 'Country', values: ['Netherlands', 'Belgium', 'Germany'], remove: () => {} },
      ],
    }),
    template: `
      <div class="flex flex-col gap-2 pb-24">
        <FilterChips result-text="42 requests" :chips="[]" :clearable="false" />
        <FilterChips result-text="27 requests" :chips="chips" :clearable="true" />
      </div>`,
  }),
}

/** A list's sortable column header: no sort, ascending, descending. Clicking it toggles the direction. */
export const Sort: Story = {
  name: 'Sortable column header',
  render: () => ({
    components: { SortHeader },
    template: `
      <div class="flex gap-10 rounded-t-card border border-line bg-canvas px-5 py-3 font-mono text-mono-table-header font-medium uppercase tracking-mono-sm text-ink-muted">
        <SortHeader label="Name" sort="none" />
        <SortHeader label="Name" sort="ascending" />
        <SortHeader label="Joined" sort="descending" />
        <div class="w-24"><SortHeader label="Geldig vanaf" sort="ascending" /></div>
      </div>`,
  }),
}
