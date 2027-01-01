<script lang="ts">
import { ref as moduleRef } from 'vue'

import { emptySystemFilters, type SystemFilters, type SystemKpi } from '@/lib/systemFilters'

/**
 * The list's filters, kept outside the component so they outlive it. The sort starts over, as on the other lists.
 *
 * @implNote the way back from a participant's details unmounts and remounts this view; the filters stay as left.
 */
const filters = moduleRef<SystemFilters>(emptySystemFilters())
/** The KPI card switched on as a quick filter, and the filters it put aside, which come back when it goes off. */
const activeKpi = moduleRef<SystemKpi | null>(null)
const filtersBeforeKpi = moduleRef<SystemFilters | null>(null)
</script>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'

import EmptyStateCard from '@/components/EmptyStateCard.vue'
import HoverTip from '@/components/HoverTip.vue'
import ServiceUnavailable from '@/components/ServiceUnavailable.vue'
import StatusChip from '@/components/StatusChip.vue'
import SystemActionsMenu from '@/components/systems/SystemActionsMenu.vue'
import SystemDetailsModal from '@/components/systems/SystemDetailsModal.vue'
import SystemIdentityCell from '@/components/systems/SystemIdentityCell.vue'
import SystemSuspendDialog, { type SystemSuspendAction } from '@/components/systems/SystemSuspendDialog.vue'
import DataTable from '@/components/table/DataTable.vue'
import DataTableActions from '@/components/table/DataTableActions.vue'
import DataTableHeader from '@/components/table/DataTableHeader.vue'
import DataTableMessage from '@/components/table/DataTableMessage.vue'
import DataTableRow from '@/components/table/DataTableRow.vue'
import SystemMark from '@/components/systems/SystemMark.vue'
import AppToast from '@/components/Toast.vue'
import { useFilterMenus, useQuickFilterCards } from '@/composables/useListFilters'
import DatePeriodOptions from '@/components/filters/DatePeriodOptions.vue'
import FilterButton from '@/components/filters/FilterButton.vue'
import FilterChips from '@/components/filters/FilterChips.vue'
import FilterOption from '@/components/filters/FilterOption.vue'
import KpiCard from '@/components/filters/KpiCard.vue'
import SearchableOptions from '@/components/filters/SearchableOptions.vue'
import SearchField from '@/components/filters/SearchField.vue'
import SortHeader from '@/components/filters/SortHeader.vue'
import type { FilterChip } from '@/components/filters/filterChip'
import { periodChipText } from '@/components/filters/periodChip'
import { onboardingDataSource, SYSTEM_KINDS } from '@/data'
import type { SystemListItem } from '@/data'
import { ANY_TIME } from '@/lib/datePeriod'
import { formatDate, formatDateTime } from '@/lib/format'
import { sortRows, useListSort, type SortValue } from '@/lib/listSort'
import { toggleIn } from '@/lib/listFilters'
import { systemStatus } from '@/lib/systemPresentation'
import {
  activeSystemCount,
  cloneSystemFilters,
  matchesSystemSearch,
  participantOptions,
  passesSystemFilters,
  SYSTEM_KPIS,
  SYSTEM_OWNERS,
  SYSTEM_STATUSES,
  systemKpiMatches,
  systemOwner,
  type SystemFilterKey,
} from '@/lib/systemFilters'

/*
 * "Admin > Systems": every system in the register and the participant it acts for. It has the request list's search,
 * filter bar and table style, with filters of its own. KPI cards break the active systems down and work as quick
 * filters.
 *
 * The systems come from one unpaged read of GET /v1/systems without participantId; filtering is client-side. Owner
 * and kind are backend asks (`SystemListAsks`). `?participant=<id>` opens the list on one participant's systems, so a
 * participant's page can link here.
 */

/** Where the one systems read stands. */
type LoadStatus = 'loading' | 'ready' | 'error'

const { t, locale } = useI18n()
const route = useRoute()
const router = useRouter()
const status = ref<LoadStatus>('loading')
const systems = ref<SystemListItem[]>([])
/** The system whose details pop-up is open. */
const selectedSystem = ref<SystemListItem | undefined>()
/** A suspend or a lift waiting for its reason. */
const systemAction = ref<SystemSuspendAction | null>(null)

async function load() {
  status.value = 'loading'
  try {
    systems.value = await onboardingDataSource.listAllSystems()
    status.value = 'ready'
  } catch {
    status.value = 'error'
  }
}

/**
 * Opens the list on the participant a link names, whatever was on before.
 *
 * @implNote the link leaves the address once applied, so the way back from a participant's page keeps the filters.
 */
function applyParticipantLink(participant: unknown) {
  if (typeof participant !== 'string' || !participant) return
  activeKpi.value = null
  filtersBeforeKpi.value = null
  // A link from one system on a participant's page also searches for that system.
  const search = typeof route.query.search === 'string' ? route.query.search : ''
  filters.value = { ...emptySystemFilters(), search, participant: new Set([participant]) }
  const { participant: _applied, search: _searched, ...rest } = route.query
  void router.replace({ query: rest })
}

/** Reads the systems again after a suspend or lift, without the loading state, so the table stays put. */
async function systemActionDone() {
  systemAction.value = null
  try {
    systems.value = await onboardingDataSource.listAllSystems()
  } catch {
    status.value = 'error'
  }
}

onMounted(() => {
  applyParticipantLink(route.query.participant)
  return load()
})
// A link to this list with another participant, followed while the list is open.
watch(() => route.query.participant, applyParticipantLink)

const now = () => new Date()

// --- filters ---------------------------------------------------------------

const { openMenu, menus } = useFilterMenus<SystemFilterKey>(['owner', 'participant', 'status', 'kind', 'validFrom'])

/** The rows search and the KPI card leave, before the filter buttons narrow them. */
const searchedSystems = computed(() => {
  const kpi = activeKpi.value
  return systems.value.filter((system) => matchesSystemSearch(system, filters.value.search) && (!kpi || systemKpiMatches(system, kpi)))
})

/** How many rows an option would show: every other filter stays on, the option's own filter is set to it. */
function facet(skip: SystemFilterKey, test: (system: SystemListItem) => boolean): number {
  const at = now()
  return searchedSystems.value.filter((system) => passesSystemFilters(system, filters.value, at, skip) && test(system)).length
}

const participants = computed(() => participantOptions(systems.value, filters.value.participant, locale.value))
const participantName = (id: string) => participants.value.find((option) => option.participantId === id)?.name ?? id

const chips = computed<FilterChip[]>(() => {
  const f = filters.value
  const out: FilterChip[] = []
  if (activeKpi.value) {
    out.push({ key: 'kpi', name: t('filters.chip.kpiName'), values: [t(`systemsList.kpi.${activeKpi.value}`)], remove: () => toggleKpi(activeKpi.value!) })
  }
  if (f.owner.size) {
    out.push({ key: 'owner', name: t('systemsList.filters.owner'), values: [...f.owner].map((o) => t(`systemsList.owner.${o}`)), remove: () => (f.owner = new Set()) })
  }
  if (f.participant.size) {
    out.push({ key: 'participant', name: t('systemsList.filters.participant'), values: [...f.participant].map(participantName), remove: () => (f.participant = new Set()) })
  }
  if (f.status.size) {
    out.push({ key: 'status', name: t('systemsList.filters.status'), values: [...f.status].map((s) => t(`systemsList.status.${s}`)), remove: () => (f.status = new Set()) })
  }
  if (f.kind.size) {
    out.push({ key: 'kind', name: t('systemsList.filters.type'), values: [...f.kind].map((k) => t(`systemsList.kinds.${k}`)), remove: () => (f.kind = new Set()) })
  }
  if (activeSystemCount(f, 'validFrom')) {
    out.push({
      key: 'validFrom',
      name: t('systemsList.filters.validFrom'),
      values: [periodChipText(f.validFrom, t, locale.value)],
      remove: () => (f.validFrom = { ...ANY_TIME }),
    })
  }
  return out
})

const anythingOn = computed(() => chips.value.length > 0 || filters.value.search.trim() !== '')

const searchField = ref<InstanceType<typeof SearchField> | null>(null)

function clearAll() {
  activeKpi.value = null
  filtersBeforeKpi.value = null
  filters.value = emptySystemFilters()
  openMenu.value = null
  searchField.value?.focus()
}

const { toggleKpi } = useQuickFilterCards({ filters, activeKpi, filtersBeforeKpi }, emptySystemFilters, cloneSystemFilters)

const countWith = (test: (system: SystemListItem) => boolean) => systems.value.filter(test).length
const activeTotal = computed(() => countWith((system) => system.status === 'ACTIVE'))

/** A card's count, or null (a dash) while the list is not read. */
const kpiCount = (key: SystemKpi): number | null => (status.value === 'ready' ? countWith((system) => systemKpiMatches(system, key)) : null)

// --- rows -----------------------------------------------------------------

const filteredSystems = computed(() => {
  const at = now()
  return searchedSystems.value.filter((system) => passesSystemFilters(system, filters.value, at))
})

const COLUMNS = ['system', 'participant', 'type', 'status', 'validFrom'] as const
type Column = (typeof COLUMNS)[number]
/** Status first, so the live systems lead and the archived ones sink to the bottom; by name within a status. */
const { sortState, toggleSort, ariaSort } = useListSort<Column>({ key: 'status', direction: 'asc' })

const lower = (value: string | null | undefined) => (value ?? '').toLocaleLowerCase(locale.value)

function sortValue(system: SystemListItem, key: Column): SortValue {
  if (key === 'system') return lower(system.name)
  if (key === 'participant') return `${lower(system.participantName)}\u0000${lower(system.name)}`
  if (key === 'type') return lower(typeLabel(system))
  if (key === 'status') return `${SYSTEM_STATUSES.indexOf(system.status)}\u0000${lower(system.name)}`
  return system.validFrom
}

const rows = computed(() => sortRows(filteredSystems.value, sortState.value, sortValue))

/**
 * Returns the Type column's text: the system's kind once the backend sends one, else its relationship type.
 *
 * @implNote the relationship type reads "Own system" for every system today.
 */
const typeLabel = (system: SystemListItem) =>
  system.kind ? t(`systemsList.kinds.${system.kind}`) : t(`systemsList.relationshipTypes.${system.relationshipType}`)

/** The KPI card whose mark a system's kind wears. */
const KIND_MARK: Record<NonNullable<SystemListItem['kind']>, SystemKpi> = { CLIENT: 'client', GENERAL: 'general' }
/** A tooltip that only shows once the list is narrow, where the words it repeats are hidden. */
const NARROW_TIP = '@max-system-list/list:group-hover/tip:block @max-system-list/list:group-focus-visible/tip:block'

const dateOrDash = (iso: string | null) => (iso ? formatDate(iso, locale.value) : '—')

</script>

<template>
  <div class="flex min-h-full flex-col px-10 pb-6 pt-9">
    <!-- A failed load shows the card alone: its own h1 is the page's one heading. -->
    <ServiceUnavailable v-if="status === 'error'" @retry="load" />

    <template v-else>
      <div class="mb-6">
        <h1 class="text-page-title font-bold tracking-title">{{ t('systemsList.title') }}</h1>
        <p class="mt-1 text-lead text-ink-secondary">{{ t('systemsList.lead') }}</p>
      </div>

      <!-- The active systems at a glance, then the same number broken down. Those three cards are quick filters: one at
           a time; a second click switches it off and brings the other filters back. -->
      <div class="mb-6 grid grid-cols-4 gap-3" data-testid="kpi-tiles">
        <div class="@container flex flex-col gap-1.5 rounded-card border border-line bg-white px-5 py-4" data-testid="kpi-active">
          <span class="whitespace-nowrap text-label text-ink-secondary">{{ t('systemsList.kpi.active') }}</span>
          <!-- What the active count leaves out, so the card accounts for every system in the register. A narrow card has no
               room for it; the Status filter's counts say the same. It sits beside the count, on its baseline. -->
          <div class="flex min-w-0 items-baseline gap-2.5">
            <span data-testid="kpi-value" class="text-detail-title font-bold tracking-title">{{ status === 'ready' ? activeTotal : '–' }}</span>
            <p
              v-if="status === 'ready' && systems.length > 0"
              class="hidden min-w-0 truncate whitespace-nowrap text-note text-ink-muted @kpi-split:block"
              data-testid="kpi-rest"
            >
              {{ t('systemsList.kpi.suspended', { count: countWith((system) => system.status === 'SUSPENDED') }) }} · {{ t('systemsList.kpi.archived', { count: countWith((system) => system.status === 'ARCHIVED') }) }}
            </p>
          </div>
        </div>
        <KpiCard
          v-for="key in SYSTEM_KPIS"
          :key="key"
          :data-testid="`kpi-tile-${key}`"
          :pressed="activeKpi === key"
          :value="kpiCount(key)"
          :disabled="systems.length === 0"
          @toggle="toggleKpi(key)"
        >
          <template #label>
            <SystemMark :mark="key" class="text-label text-ink-secondary">{{ t(`systemsList.kpi.${key}`) }}</SystemMark>
          </template>
        </KpiCard>
      </div>

      <EmptyStateCard
        v-if="status === 'ready' && systems.length === 0"
        data-testid="empty-state"
        :heading="t('systemsList.emptyTitle')"
        :body="t('systemsList.emptyState')"
      >
        <template #icon>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
            <rect x="3" y="4" width="18" height="12" rx="2" />
            <path d="M8 20h8M12 16v4" />
          </svg>
        </template>
      </EmptyStateCard>

      <template v-else>
        <!-- The filter bar: search, then one button per filter. Each button counts its active options. -->
        <div class="flex flex-wrap items-center gap-2" data-testid="filter-bar">
          <SearchField ref="searchField" v-model="filters.search" class="w-64" :placeholder="t('systemsList.searchPlaceholder')" :label="t('systemsList.searchLabel')" />

          <FilterButton
            v-model:open="menus.owner.value"
            :label="t('systemsList.filters.owner')"
            :count="activeSystemCount(filters, 'owner')"
            data-testid="filter-owner"
          >
            <FilterOption
              v-for="owner in SYSTEM_OWNERS"
              :key="owner"
              :checked="filters.owner.has(owner)"
              :count="facet('owner', (system) => systemOwner(system) === owner)"
              @change="filters.owner = toggleIn(filters.owner, owner, $event)"
            >
              {{ t(`systemsList.owner.${owner}`) }}
            </FilterOption>
          </FilterButton>

          <FilterButton
            v-model:open="menus.participant.value"
            :label="t('systemsList.filters.participant')"
            :count="activeSystemCount(filters, 'participant')"
            data-testid="filter-participant"
          >
            <SearchableOptions
              v-slot="{ item: option }"
              :items="participants"
              :name-of="(option) => option.name"
              :key-of="(option) => option.participantId"
              :placeholder="t('filters.optionSearch.participantPlaceholder')"
              :label="t('filters.optionSearch.participantPlaceholder')"
            >
              <FilterOption
                :checked="filters.participant.has(option.participantId)"
                :count="facet('participant', (system) => system.participantId === option.participantId)"
                @change="filters.participant = toggleIn(filters.participant, option.participantId, $event)"
              >
                <span class="truncate">{{ option.name }}</span>
              </FilterOption>
            </SearchableOptions>
          </FilterButton>

          <FilterButton
            v-model:open="menus.status.value"
            :label="t('systemsList.filters.status')"
            :count="activeSystemCount(filters, 'status')"
            data-testid="filter-status"
          >
            <FilterOption
              v-for="key in SYSTEM_STATUSES"
              :key="key"
              :checked="filters.status.has(key)"
              :count="facet('status', (system) => system.status === key)"
              @change="filters.status = toggleIn(filters.status, key, $event)"
            >
              {{ t(`systemsList.status.${key}`) }}
            </FilterOption>
          </FilterButton>

          <FilterButton
            v-model:open="menus.kind.value"
            :label="t('systemsList.filters.type')"
            :count="activeSystemCount(filters, 'kind')"
            data-testid="filter-type"
          >
            <FilterOption
              v-for="kind in SYSTEM_KINDS"
              :key="kind"
              :checked="filters.kind.has(kind)"
              :count="facet('kind', (system) => system.kind === kind)"
              @change="filters.kind = toggleIn(filters.kind, kind, $event)"
            >
              {{ t(`systemsList.kinds.${kind}`) }}
            </FilterOption>
          </FilterButton>

          <FilterButton
            v-model:open="menus.validFrom.value"
            :label="t('systemsList.filters.validFrom')"
            :count="activeSystemCount(filters, 'validFrom')"
            data-testid="filter-valid-from"
          >
            <DatePeriodOptions v-model="filters.validFrom" name="valid-from-preset" />
          </FilterButton>
        </div>

        <FilterChips
          :result-text="t('systemsList.resultCount', { count: rows.length }, rows.length)"
          :chips="chips"
          :clearable="anythingOn"
          @clear-all="clearAll"
        />

        <DataTable data-testid="systems-table" grid="grid-cols-(--system-list-cols) @max-system-list/list:grid-cols-(--system-list-cols-narrow) @max-system-list/list:gap-2">
          <DataTableHeader>
            <SortHeader
              v-for="column in COLUMNS"
              :key="column"
              :data-testid="`column-header-${column}`"
              :label="t(`systemsList.columns.${column}`)"
              :sort="ariaSort(column)"
              @toggle="toggleSort(column)"
            />
            <span role="columnheader" class="sr-only">{{ t('participantDetail.systems.columns.actions') }}</span>
          </DataTableHeader>
          <DataTableMessage v-if="status === 'loading'" kind="loading" data-testid="systems-loading">
            {{ t('systemsList.loading') }}
          </DataTableMessage>
          <DataTableMessage v-else-if="rows.length === 0" kind="empty" data-testid="no-results">
            {{ t('systemsList.noResults') }}
            <button v-if="anythingOn" type="button" class="cursor-pointer font-semibold text-accent hover:underline" @click="clearAll">
              {{ t('filters.clearAll') }}
            </button>
          </DataTableMessage>
          <DataTableRow
            v-for="system in rows"
            :key="system.id"
            openable
            data-testid="system-row"
            :data-system-id="system.id"
            :data-status="system.status"
          >
            <SystemIdentityCell
              :name="system.name"
              :client-id="system.clientId"
              :archived="system.status === 'ARCHIVED'"
              :open-label="t('participantDetail.systems.openDetails', { name: system.name || system.id })"
              @open="selectedSystem = system"
            />
            <span role="cell" data-testid="system-row-participant" class="relative z-10 flex min-w-0 items-center gap-1.5">
              <RouterLink
                :to="{ name: 'admin-participant-detail', params: { participantId: system.participantId } }"
                class="min-w-0 truncate text-meta text-ink hover:text-accent hover:underline focus-visible:rounded-mark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                :title="system.participantName ?? undefined"
              >
                <template v-if="system.participantName">{{ system.participantName }}</template>
                <!-- A participant with no legal name recorded yet is shown by its id. -->
                <span v-else class="font-mono text-note text-ink-muted">{{ system.participantId }}</span>
              </RouterLink>
              <span
                v-if="systemOwner(system) === 'association'"
                data-testid="system-row-association"
                class="group/tip relative shrink-0 rounded-pill border border-line bg-canvas px-2 py-px text-hint font-medium text-ink-secondary @max-system-list/list:px-1.5"
                tabindex="0"
                :aria-label="t('systemsList.associationTagTip')"
              >
                <SystemMark mark="association" collapsible>{{ t('systemsList.associationTag') }}</SystemMark>
                <HoverTip aria-hidden="true">{{ t('systemsList.associationTagTip') }}</HoverTip>
              </span>
            </span>
            <!-- The type wears its KPI card's mark; narrow, only the mark shows and the words are its tooltip. -->
            <span role="cell" class="group/tip relative flex min-w-0 text-meta text-ink-secondary" :tabindex="system.kind ? 0 : undefined">
              <span data-testid="system-row-type" class="flex min-w-0" :title="system.kind ? undefined : typeLabel(system)">
                <SystemMark v-if="system.kind" :mark="KIND_MARK[system.kind]" collapsible>{{ typeLabel(system) }}</SystemMark>
                <span v-else class="truncate">{{ typeLabel(system) }}</span>
              </span>
              <HoverTip v-if="system.kind" aria-hidden="true" :show="NARROW_TIP">{{ typeLabel(system) }}</HoverTip>
            </span>
            <span role="cell" data-testid="system-row-status" class="whitespace-nowrap"><StatusChip :status="systemStatus(system)" /></span>
            <span
              role="cell"
              data-testid="system-row-valid-from"
              class="whitespace-nowrap text-meta text-ink-muted"
              :title="formatDateTime(system.validFrom, locale)"
              >{{ dateOrDash(system.validFrom) }}</span
            >
            <DataTableActions>
              <SystemActionsMenu
                :system="system"
                @suspend="systemAction = { system: $event, kind: 'suspend' }"
                @lift="systemAction = { system: $event, kind: 'lift' }"
                @open="selectedSystem = $event"
              />
            </DataTableActions>
          </DataTableRow>
        </DataTable>
      </template>
    </template>

    <SystemDetailsModal v-if="selectedSystem" :system="selectedSystem" @close="selectedSystem = undefined" />
    <SystemSuspendDialog :action="systemAction" @cancel="systemAction = null" @done="systemActionDone" />
    <AppToast />
  </div>
</template>
