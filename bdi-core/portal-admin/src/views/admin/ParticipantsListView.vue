<script lang="ts">
import { ref as moduleRef } from 'vue'

import { emptyParticipantFilters, type ParticipantFilters, type ParticipantKpi } from '@/lib/participantFilters'

/**
 * The list's filters, kept as the admin left them when they come back from a participant's details.
 *
 * @implNote They live outside the component, so an unmount and remount of this view keeps them. The sort starts
 * over, as on the request list.
 */
const filters = moduleRef<ParticipantFilters>(emptyParticipantFilters())
/** The KPI card switched on as a quick filter, and the filters it put aside, which come back when it goes off. */
const activeKpi = moduleRef<ParticipantKpi | null>(null)
const filtersBeforeKpi = moduleRef<ParticipantFilters | null>(null)
</script>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'

import CountryFlag from '@/components/CountryFlag.vue'
import EmptyStateCard from '@/components/EmptyStateCard.vue'
import HoverTip from '@/components/HoverTip.vue'
import LucideIcon, { type LucideIconName } from '@/components/icons/LucideIcon.vue'
import MoreActionsItem from '@/components/MoreActionsItem.vue'
import MoreActionsMenu from '@/components/MoreActionsMenu.vue'
import ParticipantStatusDialog, { type ParticipantStatusAction } from '@/components/participants/ParticipantStatusDialog.vue'
import TerminateParticipantDialog, { type ParticipantTerminationAction } from '@/components/participants/TerminateParticipantDialog.vue'
import RequestMarkers from '@/components/RequestMarkers.vue'
import ServiceUnavailable from '@/components/ServiceUnavailable.vue'
import StatusChip from '@/components/StatusChip.vue'
import DataTable from '@/components/table/DataTable.vue'
import DataTableActions from '@/components/table/DataTableActions.vue'
import DataTableHeader from '@/components/table/DataTableHeader.vue'
import DataTableMessage from '@/components/table/DataTableMessage.vue'
import DataTableRow from '@/components/table/DataTableRow.vue'
import DataTableRowLink from '@/components/table/DataTableRowLink.vue'
import { useFilterMenus, useQuickFilterCards } from '@/composables/useListFilters'
import DatePeriodOptions from '@/components/filters/DatePeriodOptions.vue'
import FilterButton from '@/components/filters/FilterButton.vue'
import FilterChips from '@/components/filters/FilterChips.vue'
import FilterOption from '@/components/filters/FilterOption.vue'
import KpiCard from '@/components/filters/KpiCard.vue'
import SearchField from '@/components/filters/SearchField.vue'
import SortHeader from '@/components/filters/SortHeader.vue'
import type { FilterChip } from '@/components/filters/filterChip'
import { periodChipText } from '@/components/filters/periodChip'
import { onboardingDataSource } from '@/data'
import { useToasts } from '@/composables/useToasts'
import type { ParticipantListItem, ParticipantShownStatus, ParticipantTermination } from '@/data'
import { formatDate, formatDateTime, regionName } from '@/lib/format'
import { sortRows, useListSort, type SortValue } from '@/lib/listSort'
import { countryOptions, toggleIn } from '@/lib/listFilters'
import { ANY_TIME } from '@/lib/datePeriod'
import {
  activeParticipantCount,
  admittedPerMonth,
  cloneParticipantFilters,
  matchesParticipantSearch,
  participantFactsOf,
  participantKpiMatches,
  participantSignalMatches,
  passesParticipantFilters,
  PARTICIPANT_KPIS,
  PARTICIPANT_SIGNALS,
  PARTICIPANT_STATUSES,
  systemCounts,
  type ParticipantFacts,
  type ParticipantFilterKey,
} from '@/lib/participantFilters'

/**
 * The admin Participants list: every participant in the register, with the request list's search, filters and table.
 * Its filters are Status, Signals, Country and Registered.
 * KPI cards show the register's growth and switch on the quick filters New, Suspended and No system yet.
 *
 * @implNote The participants come from GET /v1/participants; the Systems column counts GET /v1/systems per
 * participant. The primary identifier and the linked users are backend asks (`ParticipantListAsks`): without them the
 * identifier reads "Not known yet", the Users column a dash, and the search skips them. A failed participant read
 * shows the shared Service unavailable card with a working Retry. A failed systems read only leaves the Systems column
 * and its card without a count.
 */
type LoadStatus = 'loading' | 'ready' | 'error'

const { t, locale } = useI18n()
const status = ref<LoadStatus>('loading')
const participants = ref<ParticipantListItem[]>([])
/** Connected systems per participant; null while not read, or when the read failed. */
const systemsByParticipant = ref<Map<string, number> | null>(null)

async function load() {
  status.value = 'loading'
  systemsByParticipant.value = null
  const systems = onboardingDataSource.listAllSystems().then(
    (all) => systemCounts(all),
    () => null,
  )
  try {
    await readParticipants()
    status.value = 'ready'
  } catch {
    status.value = 'error'
    return
  }
  systemsByParticipant.value = await systems
}

const route = useRoute()

/**
 * `?signal=openAssessment` opens the list on the participants with that signal, whatever was on before; the dashboard
 * links here.
 *
 * @implNote the link leaves the address once applied, so the way back from a participant's page keeps the filters.
 */
function applySignalLink() {
  const signal = PARTICIPANT_SIGNALS.find((candidate) => candidate === route.query.signal)
  if (!signal) return
  activeKpi.value = null
  filtersBeforeKpi.value = null
  filters.value = { ...emptyParticipantFilters(), signals: new Set([signal]) }
  const { signal: _applied, ...rest } = route.query
  void router.replace({ query: rest })
}

onMounted(() => {
  applySignalLink()
  return load()
})

/** Scheduled and final terminations, by participant id. */
const terminations = ref(new Map<string, ParticipantTermination>())

/** The participants with their terminations: a terminated participant stays in the list, marked Terminated. */
async function readParticipants() {
  const [all, ended] = await Promise.all([onboardingDataSource.listAllParticipants(), onboardingDataSource.listParticipantTerminations()])
  terminations.value = new Map(ended.map((termination) => [termination.participantId, termination]))
  participants.value = all
}

function shownStatus(participant: ParticipantListItem): ParticipantShownStatus {
  return terminations.value.get(participant.participantId)?.state === 'terminated' ? 'Terminated' : participant.status
}

/** The date a final termination took effect, as its mark's text; null when there is none. */
function terminatedOn(participant: ParticipantListItem): string | null {
  const termination = terminations.value.get(participant.participantId)
  return termination?.state === 'terminated'
    ? t('participantsList.terminatedOn', { date: formatDate(termination.effectiveAt, locale.value) })
    : null
}

/** The planned date of a scheduled termination, as its mark's text; null when none is planned. */
function terminationPlanned(participant: ParticipantListItem): string | null {
  const termination = terminations.value.get(participant.participantId)
  return termination?.state === 'scheduled'
    ? t('participantsList.scheduledTermination', { date: formatDate(termination.effectiveAt, locale.value) })
    : null
}

/** The register card's count: a terminated participant stays in the list but is no longer in the register. */
const inRegister = computed(() => participants.value.filter((participant) => shownStatus(participant) !== 'Terminated').length)

/** A row menu's terminate, or the cancel of a scheduled one. */
const terminationAction = ref<ParticipantTerminationAction | null>(null)

function openTerminationAction(participant: ParticipantListItem, kind: ParticipantTerminationAction['kind']) {
  const status = participant.status
  if (status !== 'Active' && status !== 'Suspended') return
  terminationAction.value = { participantId: participant.participantId, name: participant.legalName ?? '', kind, status }
}

async function terminationActionDone() {
  terminationAction.value = null
  try {
    await readParticipants()
  } catch {
    status.value = 'error'
  }
}

/** A row menu's suspend or reactivate, waiting for its reason in the dialog. */
const statusAction = ref<ParticipantStatusAction | null>(null)

/** Only an Active or Suspended participant is reassessed, one reassessment at a time. */
const reassessable = (participant: ParticipantListItem) =>
  shownStatus(participant) !== 'Terminated' &&
  (participant.status === 'Active' || participant.status === 'Suspended') &&
  !participant.openAssessment

const router = useRouter()
const { push: pushToast } = useToasts()

/** Starts a reassessment from the row and opens it, as the participant page's Assessments card does. */
async function startReassessment(participant: ParticipantListItem) {
  try {
    const started = await onboardingDataSource.startReassessment(participant.participantId)
    await router.push({ name: 'admin-participant-assessment', params: { participantId: participant.participantId, assessmentId: started.id } })
  } catch {
    pushToast(t('assessment.card.startFailed'), 'error')
  }
}

function openStatusAction(participant: ParticipantListItem, kind: ParticipantStatusAction['kind']) {
  statusAction.value = { participantId: participant.participantId, name: participant.legalName ?? '', kind }
}

/** Reads the list again without the loading state, so the table stays put and the row shows its new status. */
async function statusActionDone() {
  statusAction.value = null
  try {
    await readParticipants()
  } catch {
    status.value = 'error'
  }
}

const now = () => new Date()

const allFacts = computed<ParticipantFacts[]>(() => {
  const at = now()
  return participants.value.map((participant) => participantFactsOf(participant, systemsByParticipant.value, at, shownStatus(participant)))
})

// --- filters ---------------------------------------------------------------

const { openMenu, menus } = useFilterMenus<ParticipantFilterKey>(['status', 'signals', 'country', 'registered'])

/** The rows search and the KPI card leave, before the filter buttons narrow them. */
const searchedFacts = computed(() => {
  const kpi = activeKpi.value
  return allFacts.value.filter(
    (facts) => matchesParticipantSearch(facts.participant, filters.value.search) && (!kpi || participantKpiMatches(facts, kpi)),
  )
})

/** How many rows an option would show: every other filter stays on, the option's own filter is set to it. */
function facet(skip: ParticipantFilterKey, test: (facts: ParticipantFacts) => boolean): number {
  const at = now()
  return searchedFacts.value.filter((facts) => passesParticipantFilters(facts, filters.value, at, skip) && test(facts)).length
}

/** The Country filter's options: the register's countries, and any still ticked, so a chip's country can be unticked. */
const countries = computed(() =>
  countryOptions(participants.value.map((participant) => participant.countryCode ?? ''), filters.value.country, locale.value),
)
const countryName = (code: string) => (code ? regionName(code, locale.value) : t('filters.country.unknown'))

const chips = computed<FilterChip[]>(() => {
  const f = filters.value
  const out: FilterChip[] = []
  if (activeKpi.value) {
    out.push({ key: 'kpi', name: t('filters.chip.kpiName'), values: [t(`participantsList.kpi.${activeKpi.value}`)], remove: () => toggleKpi(activeKpi.value!) })
  }
  if (f.status.size) {
    out.push({ key: 'status', name: t('participantsList.filters.status'), values: [...f.status].map((status) => t(`status.${status}`)), remove: () => (f.status = new Set()) })
  }
  if (f.signals.size) {
    out.push({
      key: 'signals',
      name: t('participantsList.filters.signals'),
      values: PARTICIPANT_SIGNALS.filter((signal) => f.signals.has(signal)).map((signal) => t(`participantsList.kpi.${signal}`)),
      remove: () => (f.signals = new Set()),
    })
  }
  if (f.country.size) {
    out.push({ key: 'country', name: t('participantsList.filters.country'), values: [...f.country].map(countryName), remove: () => (f.country = new Set()) })
  }
  if (activeParticipantCount(f, 'registered')) {
    out.push({
      key: 'registered',
      name: t('participantsList.filters.registered'),
      values: [periodChipText(f.registered, t, locale.value)],
      remove: () => (f.registered = { ...ANY_TIME }),
    })
  }
  return out
})

const anythingOn = computed(() => chips.value.length > 0 || filters.value.search.trim() !== '')

const searchField = ref<InstanceType<typeof SearchField> | null>(null)

function clearAll() {
  activeKpi.value = null
  filtersBeforeKpi.value = null
  filters.value = emptyParticipantFilters()
  openMenu.value = null
  searchField.value?.focus()
}

const { toggleKpi } = useQuickFilterCards({ filters, activeKpi, filtersBeforeKpi }, emptyParticipantFilters, cloneParticipantFilters)

/**
 * Each quick-filter card's text colour and icon: a filled glyph, or a Lucide icon.
 *
 * @implNote No system yet takes the nav's Systems icon; its rows wear the same one.
 */
const KPI_LOOK: Record<ParticipantKpi, { tone: string; icon: { d: string } | { lucide: LucideIconName } }> = {
  new: { tone: 'text-status-approved', icon: { d: 'M12 2l2.6 6.9L22 11l-7.4 2.1L12 20l-2.6-6.9L2 11l7.4-2.1z' } },
  suspended: { tone: 'text-status-review', icon: { d: 'M7 4h3.5v16H7zM13.5 4H17v16h-3.5z' } },
  noSystems: { tone: 'text-ink-secondary', icon: { lucide: 'monitor' } },
}

/** A card's count; No system yet has none while the systems are not read. */
function kpiCount(key: ParticipantKpi): number | null {
  if (status.value !== 'ready') return null
  if (key === 'noSystems' && !systemsByParticipant.value) return null
  return allFacts.value.filter((facts) => participantKpiMatches(facts, key)).length
}

/** The register card's bars: admitted per month, the highest month full height. */
const growth = computed(() => {
  const months = admittedPerMonth(participants.value, now())
  const highest = Math.max(1, ...months.map((month) => month.count))
  return months.map(({ month, count }, index) => ({
    key: month.toISOString(),
    /** The month we are in is not over: its bar is lighter. */
    current: index === months.length - 1,
    count,
    name: month.toLocaleDateString(locale.value, { month: 'long', year: 'numeric' }),
    initial: month.toLocaleDateString(locale.value, { month: 'narrow' }),
    /** Share of the bar area, in percent; an empty month keeps a sliver, so it still reads as a month. */
    height: count === 0 ? 0 : Math.max(8, Math.round((count / highest) * 100)),
  }))
})

// --- rows -----------------------------------------------------------------

const filteredFacts = computed(() => {
  const at = now()
  return searchedFacts.value.filter((facts) => passesParticipantFilters(facts, filters.value, at))
})

const COLUMNS = ['organisation', 'signals', 'location', 'status', 'users', 'systems', 'registered', 'assessed'] as const
type Column = Exclude<(typeof COLUMNS)[number], 'signals'>
/** Signals is the one column without a sort, as on the request list. */
const isSortable = (column: (typeof COLUMNS)[number]): column is Column => column !== 'signals'
/** Newest first, so a participant admitted this week leads the list. */
const { sortState, toggleSort, ariaSort } = useListSort<Column>({ key: 'registered', direction: 'desc' })

/** Active before Suspended, so an ascending sort puts the participants that can use the network first. */
const STATUS_ORDER: readonly ParticipantShownStatus[] = ['Active', 'Suspended', 'Terminated']

function sortValue(facts: ParticipantFacts, key: Column): SortValue {
  const { participant } = facts
  if (key === 'organisation') return (participant.legalName ?? '').toLocaleLowerCase(locale.value)
  if (key === 'location') return participant.countryCode ? `${regionName(participant.countryCode, locale.value)} ${participant.city ?? ''}` : null
  if (key === 'status') return STATUS_ORDER.indexOf(facts.status)
  if (key === 'users') return participant.userNames ? participant.userNames.length : null
  if (key === 'systems') return facts.systemCount
  if (key === 'assessed') return lastAssessedAt(participant)
  return participant.createdAt
}

/** When the participant was last assessed: its last decided reassessment, else its admission. */
const lastAssessedAt = (participant: ParticipantListItem) => participant.lastAssessedAt ?? participant.createdAt

const rows = computed(() => sortRows(filteredFacts.value, sortState.value, sortValue))

/** A count cell, or a dash when the count is not known: a backend ask, or the systems read failed. */
const countOrDash = (count: number | null | undefined) => (count === null || count === undefined ? '–' : String(count))
</script>

<template>
  <div class="flex min-h-full flex-col px-10 pb-6 pt-9">
    <!-- A failed load shows the card alone: its own h1 is the page's one heading. -->
    <ServiceUnavailable v-if="status === 'error'" @retry="load" />

    <template v-else>
      <div class="mb-6">
        <h1 class="text-page-title font-bold tracking-title">{{ t('participantsList.title') }}</h1>
        <p class="mt-1 text-lead text-ink-secondary">{{ t('participantsList.lead') }}</p>
      </div>

      <!-- The register at a glance, then three cards that are quick filters: one at a time; a second click switches
           it off and brings the other filters back. -->
      <div class="mb-6 grid grid-cols-4 gap-3" data-testid="kpi-tiles">
        <div class="flex justify-between gap-4 rounded-card border border-line bg-white px-5 py-4" data-testid="kpi-register">
          <div class="flex flex-col gap-1.5">
            <span class="whitespace-nowrap text-label text-ink-secondary">{{ t('participantsList.kpi.register') }}</span>
            <span data-testid="kpi-value" class="text-detail-title font-bold tracking-title">{{
              status === 'ready' ? inRegister : '–'
            }}</span>
          </div>
          <!-- Admitted per month: one bar a month, the newest on the right. The list says it in words too. -->
          <ul
            v-if="status === 'ready' && participants.length > 0"
            class="flex items-end gap-0.5 self-stretch"
            :aria-label="t('participantsList.kpi.growth')"
            data-testid="kpi-growth"
          >
            <li v-for="month in growth" :key="month.key" class="group/tip relative flex h-full w-2 flex-col items-center justify-end gap-1">
              <span class="flex w-full flex-1 items-end" aria-hidden="true">
                <span
                  class="w-full"
                  :class="month.count === 0 ? 'h-px bg-line-strong' : ['rounded-t-mark', month.current ? 'bg-accent/40' : 'bg-accent']"
                  :style="month.count ? { height: `${month.height}%` } : undefined"
                ></span>
              </span>
              <span class="text-hint leading-none text-ink-muted" aria-hidden="true">{{ month.initial }}</span>
              <span class="sr-only">{{ t('participantsList.kpi.growthBar', { month: month.name, count: month.count }) }}</span>
              <HoverTip aria-hidden="true">{{ t('participantsList.kpi.growthBar', { month: month.name, count: month.count }) }}</HoverTip>
            </li>
          </ul>
        </div>
        <KpiCard
          v-for="key in PARTICIPANT_KPIS"
          :key="key"
          :data-testid="`kpi-tile-${key}`"
          :pressed="activeKpi === key"
          :value="kpiCount(key)"
          :disabled="participants.length === 0 || kpiCount(key) === null"
          @toggle="toggleKpi(key)"
        >
          <template #label>
            <span class="inline-flex items-baseline gap-1.5 text-label" :class="KPI_LOOK[key].tone">
              <LucideIcon v-if="'lucide' in KPI_LOOK[key].icon" :name="KPI_LOOK[key].icon.lucide" class="translate-y-0.5" />
              <svg v-else width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" class="shrink-0 translate-y-0.5">
                <path :d="KPI_LOOK[key].icon.d" />
              </svg>
              {{ t(`participantsList.kpi.${key}`) }}
            </span>
          </template>
        </KpiCard>
      </div>

      <EmptyStateCard
        v-if="status === 'ready' && participants.length === 0"
        data-testid="empty-state"
        :heading="t('participantsList.emptyTitle')"
        :body="t('participantsList.emptyState')"
      >
        <template #icon>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
            <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
            <circle cx="9" cy="7" r="4" />
            <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
          </svg>
        </template>
      </EmptyStateCard>

      <template v-else>
        <!-- The filter bar: search, then one button per filter. Each button counts its active options. -->
        <div class="flex flex-wrap items-center gap-2" data-testid="filter-bar">
          <SearchField
            ref="searchField"
            v-model="filters.search"
            class="w-72"
            :placeholder="t('participantsList.searchPlaceholder')"
            :label="t('participantsList.searchLabel')"
          />

          <FilterButton
            v-model:open="menus.status.value"
            :label="t('participantsList.filters.status')"
            :count="activeParticipantCount(filters, 'status')"
            data-testid="filter-status"
          >
            <FilterOption
              v-for="value in PARTICIPANT_STATUSES"
              :key="value"
              :checked="filters.status.has(value)"
              :count="facet('status', (facts) => facts.status === value)"
              @change="filters.status = toggleIn(filters.status, value, $event)"
            >
              <StatusChip :status="value" />
            </FilterOption>
          </FilterButton>

          <FilterButton
            v-model:open="menus.signals.value"
            :label="t('participantsList.filters.signals')"
            :count="activeParticipantCount(filters, 'signals')"
            data-testid="filter-signals"
          >
            <FilterOption
              v-for="signal in PARTICIPANT_SIGNALS"
              :key="signal"
              :checked="filters.signals.has(signal)"
              :count="facet('signals', (facts) => participantSignalMatches(facts, signal))"
              @change="filters.signals = toggleIn(filters.signals, signal, $event)"
            >
              <RequestMarkers decorative :overdue="false" :is-new="signal === 'new'" :no-system="signal === 'noSystems'" :open-assessment="signal === 'openAssessment' ? t('participantsList.kpi.openAssessment') : null" />
              {{ t(`participantsList.kpi.${signal}`) }}
            </FilterOption>
          </FilterButton>

          <FilterButton
            v-model:open="menus.country.value"
            :label="t('participantsList.filters.country')"
            :count="activeParticipantCount(filters, 'country')"
            data-testid="filter-country"
          >
            <FilterOption
              v-for="code in countries"
              :key="code"
              :checked="filters.country.has(code)"
              :count="facet('country', (facts) => (facts.participant.countryCode ?? '') === code)"
              @change="filters.country = toggleIn(filters.country, code, $event)"
            >
              <CountryFlag v-if="code" :code="code" decorative />
              <span v-else class="w-5 shrink-0" aria-hidden="true"></span>
              {{ countryName(code) }}
            </FilterOption>
          </FilterButton>

          <FilterButton
            v-model:open="menus.registered.value"
            :label="t('participantsList.filters.registered')"
            :count="activeParticipantCount(filters, 'registered')"
            data-testid="filter-registered"
          >
            <DatePeriodOptions v-model="filters.registered" name="registered-preset" />
          </FilterButton>
        </div>

        <FilterChips
          :result-text="t('participantsList.resultCount', { count: rows.length }, rows.length)"
          :chips="chips"
          :clearable="anythingOn"
          @clear-all="clearAll"
        />

        <DataTable data-testid="participants-table" grid="grid-cols-(--participant-list-cols) @max-participant-list/list:grid-cols-(--participant-list-cols-narrow) @max-participant-list/list:gap-2">
          <DataTableHeader>
            <template v-for="column in COLUMNS" :key="column">
              <SortHeader
                v-if="isSortable(column)"
                :data-testid="`column-header-${column}`"
                :label="t(`participantsList.columns.${column}`)"
                :sort="ariaSort(column)"
                @toggle="toggleSort(column)"
              />
              <div v-else role="columnheader" :data-testid="`column-header-${column}`">{{ t(`participantsList.columns.${column}`) }}</div>
            </template>
            <span role="columnheader" class="sr-only">{{ t('requests.rowMenu.trigger') }}</span>
          </DataTableHeader>
          <DataTableMessage v-if="status === 'loading'" kind="loading" data-testid="participants-loading">
            {{ t('participantsList.loading') }}
          </DataTableMessage>
          <DataTableMessage v-else-if="rows.length === 0" kind="empty" data-testid="no-results">
            {{ t('participantsList.noResults') }}
            <button v-if="anythingOn" type="button" class="cursor-pointer font-semibold text-accent hover:underline" @click="clearAll">
              {{ t('filters.clearAll') }}
            </button>
          </DataTableMessage>
          <DataTableRow
            v-for="{ participant, systemCount, isNew } in rows"
            :key="participant.participantId"
            data-testid="participant-row"
            openable
          >
            <span role="cell" class="flex min-w-0 flex-col">
              <DataTableRowLink
                :to="{ name: 'admin-participant-detail', params: { participantId: participant.participantId } }"
                data-testid="participant-link"
                :title="participant.legalName ?? undefined"
                >{{ participant.legalName }}</DataTableRowLink
              >
              <span data-testid="participant-identifier" class="truncate text-note text-ink-muted">{{
                participant.primaryIdentifier ?? t('participantsList.notGiven')
              }}</span>
            </span>
            <!-- The marks the Signals filter names: Open reassessment, New, and No system yet. -->
            <span role="cell" class="relative z-10 flex items-center justify-self-start">
              <RequestMarkers
                data-testid="participant-signals"
                :overdue="false"
                :is-new="isNew"
                :new-tooltip="t('participantsList.newTooltip')"
                :no-system="systemCount === 0"
                :open-assessment="participant.openAssessment ? t('participantsList.kpi.openAssessment') : null"
                :termination-planned="terminationPlanned(participant)"
                :terminated-on="terminatedOn(participant)"
              />
            </span>
            <!-- Narrow, only the flag: the city stays for screen readers and on hover. -->
            <span role="cell" data-testid="participant-location" class="relative z-10 flex min-w-0 items-center gap-2 justify-self-start" :title="participant.city ?? undefined">
              <CountryFlag :code="participant.countryCode" />
              <span class="truncate text-meta text-ink-secondary @max-participant-list/list:sr-only">{{ participant.city }}</span>
            </span>
            <span role="cell" class="whitespace-nowrap">
              <StatusChip :status="shownStatus(participant)" data-testid="participant-status-chip" />
            </span>
            <span
              role="cell"
              data-testid="participant-users"
              class="relative z-10 justify-self-start text-meta tabular-nums text-ink"
              :title="participant.userNames?.length ? t('participantsList.usersOf', { names: participant.userNames.join(', ') }) : undefined"
              >{{ countOrDash(participant.userNames?.length) }}</span
            >
            <span
              role="cell"
              data-testid="participant-systems"
              class="text-meta tabular-nums"
              :class="systemCount === 0 ? 'text-ink-muted' : 'text-ink'"
              >{{ countOrDash(systemCount) }}</span
            >
            <span
              role="cell"
              data-testid="participant-registered-since"
              class="truncate whitespace-nowrap text-meta text-ink-muted"
              :title="formatDateTime(participant.createdAt, locale)"
              >{{ formatDate(participant.createdAt, locale) }}</span
            >
            <span
              role="cell"
              data-testid="participant-last-assessed"
              class="truncate whitespace-nowrap text-meta text-ink-muted"
              :title="formatDateTime(lastAssessedAt(participant), locale)"
              >{{ formatDate(lastAssessedAt(participant), locale) }}</span
            >
            <DataTableActions>
              <MoreActionsMenu
                v-if="shownStatus(participant) !== 'Terminated'"
                variant="queue-row"
                :label="t('participantsList.actions.trigger', { name: participant.legalName ?? '' })"
                trigger-testid="participant-row-menu-trigger"
                menu-testid="participant-row-menu"
              >
                <MoreActionsItem
                  v-if="reassessable(participant)"
                  data-testid="participant-row-menu-reassess"
                  @select="startReassessment(participant)"
                >
                  {{ t('assessment.card.start') }}
                </MoreActionsItem>
                <MoreActionsItem
                  v-if="participant.status === 'Active'"
                  data-testid="participant-row-menu-suspend"
                  tone="caution"
                  @select="openStatusAction(participant, 'suspend')"
                >
                  {{ t('participantDetail.menu.suspend') }}
                </MoreActionsItem>
                <MoreActionsItem
                  v-else
                  data-testid="participant-row-menu-reactivate"
                  tone="accent"
                  @select="openStatusAction(participant, 'reactivate')"
                >
                  {{ t('participantDetail.menu.reactivate') }}
                </MoreActionsItem>
                <MoreActionsItem
                  v-if="terminationPlanned(participant)"
                  data-testid="participant-row-menu-cancel-termination"
                  @select="openTerminationAction(participant, 'cancel')"
                >
                  {{ t('participantDetail.menu.cancelTermination') }}
                </MoreActionsItem>
                <MoreActionsItem
                  v-else
                  data-testid="participant-row-menu-terminate"
                  tone="destructive"
                  @select="openTerminationAction(participant, 'terminate')"
                >
                  {{ t('participantDetail.menu.terminate') }}
                </MoreActionsItem>
              </MoreActionsMenu>
            </DataTableActions>
          </DataTableRow>
        </DataTable>
      </template>
    </template>

    <ParticipantStatusDialog :action="statusAction" @cancel="statusAction = null" @done="statusActionDone" />
    <TerminateParticipantDialog :action="terminationAction" @cancel="terminationAction = null" @done="terminationActionDone" />
  </div>
</template>
