<script lang="ts">
import { ref as moduleRef } from 'vue'

import { emptyUserFilters, type UserFilters, type UserKpi } from '@/lib/userFilters'

/**
 * The filters live outside the component, so the way back from a participant's details keeps them as the admin left
 * them. The sort starts over, as on the other lists.
 */
const filters = moduleRef<UserFilters>(emptyUserFilters())
/** The KPI card switched on as a quick filter, and the filters it put aside, which come back when it goes off. */
const activeKpi = moduleRef<UserKpi | null>(null)
const filtersBeforeKpi = moduleRef<UserFilters | null>(null)
</script>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'

import DetailsModal from '@/components/DetailsModal.vue'
import EmptyStateCard from '@/components/EmptyStateCard.vue'
import DataTable from '@/components/table/DataTable.vue'
import DataTableActions from '@/components/table/DataTableActions.vue'
import DataTableHeader from '@/components/table/DataTableHeader.vue'
import DataTableMessage from '@/components/table/DataTableMessage.vue'
import DataTableRow from '@/components/table/DataTableRow.vue'
import DataTableRowLink from '@/components/table/DataTableRowLink.vue'
import ServiceUnavailable from '@/components/ServiceUnavailable.vue'
import AppToast from '@/components/Toast.vue'
import UserAccessMark from '@/components/users/UserAccessMark.vue'
import UserActionsMenu from '@/components/users/UserActionsMenu.vue'
import UserMfaCell from '@/components/users/UserMfaCell.vue'
import UserSignInCell from '@/components/users/UserSignInCell.vue'
import UserStatusCell from '@/components/users/UserStatusCell.vue'
import StatusChip from '@/components/StatusChip.vue'
import UserSupportDialog from '@/components/users/UserSupportDialog.vue'
import { useFilterMenus, useQuickFilterCards } from '@/composables/useListFilters'
import { useToasts } from '@/composables/useToasts'
import FilterButton from '@/components/filters/FilterButton.vue'
import FilterChips from '@/components/filters/FilterChips.vue'
import FilterOption from '@/components/filters/FilterOption.vue'
import KpiCard from '@/components/filters/KpiCard.vue'
import SearchableOptions from '@/components/filters/SearchableOptions.vue'
import SearchField from '@/components/filters/SearchField.vue'
import SortHeader from '@/components/filters/SortHeader.vue'
import RequestMarkers from '@/components/RequestMarkers.vue'
import type { FilterChip } from '@/components/filters/filterChip'
import { onboardingDataSource, USER_ROLES, USER_STATUSES, type UserListItem, type UserRole } from '@/data'
import { formatDateTime } from '@/lib/format'
import { sortRows, useListSort, type SortValue } from '@/lib/listSort'
import { participantOptions, toggleIn } from '@/lib/listFilters'
import {
  activeUserCount,
  cloneUserFilters,
  hasMfa,
  matchesUserSearch,
  passesUserFilters,
  USER_KPIS,
  USER_SIGNALS,
  userSignalMatches,
  userKpiMatches,
  shownMembership,
  userStatusRank,
  type UserFilterKey,
} from '@/lib/userFilters'
import { rolesText, userActivity, userChipStatus, userDisplayName, type UserSupportAction } from '@/lib/userPresentation'

/*
 * "Admin > Users": every user of every participant, to find one and help them with their account, with the request
 * list's search, filter bar and table style; only the filters differ. KPI cards above it count the users with an
 * access problem and switch those slices on as quick filters. Each row's ⋮ menu holds the support actions, each with a
 * confirm step in a modal.
 *
 * No endpoint lists users yet (a backend ask): the real seam answers `undefined`, and the page then keeps its
 * "coming soon" card. `?participant=<id>` opens the list on one participant's users, so a participant's page links
 * here.
 */

/** Where the one users read stands; `unavailable` is a stack without the users endpoint. */
type LoadStatus = 'loading' | 'ready' | 'error' | 'unavailable'

const { t, locale } = useI18n()
const route = useRoute()
const { push: pushToast } = useToasts()
const status = ref<LoadStatus>('loading')
const users = ref<UserListItem[]>([])

/** Reads the users; `quiet` keeps the table on screen while it refreshes after a support action. */
async function load({ quiet = false } = {}) {
  if (!quiet) status.value = 'loading'
  try {
    const listed = await onboardingDataSource.listAllUsers()
    users.value = listed ?? []
    status.value = listed ? 'ready' : 'unavailable'
  } catch {
    status.value = 'error'
  }
}

/** Opens the list on the participant a link names, whatever was on before. */
function applyParticipantLink(participant: unknown) {
  if (typeof participant !== 'string' || !participant) return
  activeKpi.value = null
  filtersBeforeKpi.value = null
  filters.value = { ...emptyUserFilters(), participant: new Set([participant]) }
}

onMounted(() => {
  applyParticipantLink(route.query.participant)
  return load()
})
// A link to this list with another participant, followed while the list is open.
watch(() => route.query.participant, applyParticipantLink)

// --- filters ---------------------------------------------------------------

const { openMenu, menus } = useFilterMenus<UserFilterKey>(['participant', 'role', 'status', 'signals'])

/** The rows search and the KPI card leave, before the filter buttons narrow them. */
const searchedUsers = computed(() => {
  const kpi = activeKpi.value
  return users.value.filter((user) => matchesUserSearch(user, filters.value.search) && (!kpi || userKpiMatches(user, kpi)))
})

/** How many rows an option would show: every other filter stays on, the option's own filter is set to it. */
function facet(skip: UserFilterKey, test: (user: UserListItem) => boolean): number {
  return searchedUsers.value.filter((user) => passesUserFilters(user, filters.value, skip) && test(user)).length
}

/** A role's count holds it to the same membership as the Participant filter, as the filter itself does. */
const roleFacet = (role: UserRole) => facet('role', (user) => passesUserFilters(user, { ...filters.value, role: new Set([role]) }))

const participants = computed(() => participantOptions(users.value.flatMap((user) => user.memberships), filters.value.participant, locale.value))
const participantName = (id: string) => participants.value.find((option) => option.participantId === id)?.name ?? id

const chips = computed<FilterChip[]>(() => {
  const f = filters.value
  const out: FilterChip[] = []
  if (activeKpi.value) {
    out.push({ key: 'kpi', name: t('filters.chip.kpiName'), values: [t(`usersList.kpi.${activeKpi.value}`)], remove: () => toggleKpi(activeKpi.value!) })
  }
  if (f.participant.size) {
    out.push({ key: 'participant', name: t('usersList.filters.participant'), values: [...f.participant].map(participantName), remove: () => (f.participant = new Set()) })
  }
  if (f.role.size) {
    out.push({ key: 'role', name: t('usersList.filters.role'), values: [...f.role].map((role) => t(`usersList.roles.${role}`)), remove: () => (f.role = new Set()) })
  }
  if (f.status.size) {
    out.push({ key: 'status', name: t('usersList.filters.status'), values: [...f.status].map((s) => t(`usersList.status.${s}`)), remove: () => (f.status = new Set()) })
  }
  if (f.signals.size) {
    out.push({
      key: 'signals',
      name: t('usersList.filters.signals'),
      values: USER_SIGNALS.filter((signal) => f.signals.has(signal)).map((signal) => t(`usersList.signals.${signal}`)),
      remove: () => (f.signals = new Set()),
    })
  }
  return out
})

const anythingOn = computed(() => chips.value.length > 0 || filters.value.search.trim() !== '')

const searchField = ref<InstanceType<typeof SearchField> | null>(null)

function clearAll() {
  activeKpi.value = null
  filtersBeforeKpi.value = null
  filters.value = emptyUserFilters()
  openMenu.value = null
  searchField.value?.focus()
}

const { toggleKpi } = useQuickFilterCards({ filters, activeKpi, filtersBeforeKpi }, emptyUserFilters, cloneUserFilters)

const countWith = (test: (user: UserListItem) => boolean) => users.value.filter(test).length

/** A card's count, or null (a dash) while the list is not read. */
const kpiCount = (key: UserKpi): number | null => (status.value === 'ready' ? countWith((user) => userKpiMatches(user, key)) : null)

// --- rows -----------------------------------------------------------------

const filteredUsers = computed(() => searchedUsers.value.filter((user) => passesUserFilters(user, filters.value)))

const COLUMNS = ['user', 'signals', 'participant', 'status', 'mfa', 'lastSignIn'] as const
type Column = Exclude<(typeof COLUMNS)[number], 'signals'>
/** Signals is the one column without a sort, as on the other lists. */
const isSortable = (column: (typeof COLUMNS)[number]): column is Column => column !== 'signals'
/** By name, so a user is found where the alphabet puts them; the other columns sort on a click. */
const { sortState, toggleSort, ariaSort } = useListSort<Column>({ key: 'user', direction: 'asc' })

const lower = (value: string | null | undefined) => (value ?? '').toLocaleLowerCase(locale.value)

function sortValue(user: UserListItem, key: Column): SortValue {
  const name = lower(userDisplayName(user))
  if (key === 'user') return name
  if (key === 'participant') return `${lower(shownOf(user)?.participantName)}\u0000${name}`
  if (key === 'status') return `${userStatusRank(user.status)}\u0000${name}`
  if (key === 'mfa') return `${mfaRank(user)}\u0000${name}`
  return user.lastSignInAt
}

const rows = computed(() => sortRows(filteredUsers.value, sortState.value, sortValue))

/** MFA sorts the active accounts without it first, then those with it, then the rest (a dash). */
const mfaRank = (user: UserListItem) => (user.status !== 'ACTIVE' ? 2 : hasMfa(user) ? 1 : 0)

/** The membership a row shows: the one the Participant and Role filters ask for, else the first. */
const shownOf = (user: UserListItem) => shownMembership(user, filters.value)
/** The user's other participants, each with the roles there: "Bolt BV (Signatory)". */
const othersText = (user: UserListItem) =>
  user.memberships
    .filter((membership) => membership !== shownOf(user))
    .map((membership) => `${membership.participantName ?? membership.participantId} (${rolesText(membership.roles, t)})`)
    .join(', ')

// --- details ------------------------------------------------------------------

const router = useRouter()

/** The open user's details, in the URL (`?user=<id>`), as on the participant portal's users page. */
const openUserId = computed(() => (typeof route.query.user === 'string' ? route.query.user : null))
const openUser = computed(() => (openUserId.value ? users.value.find((user) => user.id === openUserId.value) : undefined))

function openDetails(user: UserListItem) {
  void router.replace({ query: { ...route.query, user: user.id } })
}

function closeDetails() {
  const query = { ...route.query }
  delete query.user
  void router.replace({ query })
}

/** The read-only details of a listed user: the roles at the participant the row shows, and the dated events the list carries. */
const details = computed(() => {
  const user = openUser.value
  if (!user) return undefined
  const name = user.fullName ?? t('usersList.noName')
  return {
    title: name,
    subtitle: user.email,
    status: userChipStatus(user),
    rows: [
      { label: t('participant.users.details.name'), value: name },
      { label: t('participant.users.details.email'), value: user.email, breakAll: true },
      { label: t('participant.users.details.role'), value: rolesText(shownOf(user)?.roles ?? [], t) },
      { label: t('participant.users.details.status'), value: t(`usersList.status.${user.status}`) },
    ],
    activity: {
      title: t('participant.users.details.history'),
      items: userActivity(user, t, locale.value),
      emptyLabel: t('participant.users.details.noActivity'),
    },
  }
})

// --- support actions --------------------------------------------------------

/** The user and action whose confirm step is open. */
const support = ref<{ user: UserListItem; action: UserSupportAction } | null>(null)

async function supportDone(message: string) {
  support.value = null
  pushToast(message)
  await load({ quiet: true })
}
</script>

<template>
  <div class="flex min-h-full flex-col px-10 pb-6 pt-9">
    <!-- A failed load shows the card alone: its own h1 is the page's one heading. -->
    <ServiceUnavailable v-if="status === 'error'" @retry="load()" />

    <!-- No users endpoint on this stack yet: the page stays what it was, so the nav item lands somewhere honest. -->
    <template v-else-if="status === 'unavailable'">
      <h1 class="text-page-title font-bold tracking-title">{{ t('users.title') }}</h1>
      <EmptyStateCard class="mt-8" data-testid="users-empty-state" :heading="t('users.comingSoon')" :body="t('users.comingSoonDetail')">
        <template #icon>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
            <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
            <circle cx="12" cy="7" r="4" />
          </svg>
        </template>
      </EmptyStateCard>
    </template>

    <template v-else>
      <div class="mb-6">
        <h1 class="text-page-title font-bold tracking-title">{{ t('usersList.title') }}</h1>
        <p class="mt-1 text-lead text-ink-secondary">{{ t('usersList.lead') }}</p>
      </div>

      <!-- The active users at a glance, then the users with an access problem an admin can help with. Those three cards
           are quick filters: one at a time; a second click switches it off and brings the other filters back. -->
      <div class="mb-6 grid grid-cols-4 gap-3" data-testid="kpi-tiles">
        <div class="@container flex flex-col gap-1.5 rounded-card border border-line bg-white px-5 py-4" data-testid="kpi-active">
          <span class="whitespace-nowrap text-label text-ink-secondary">{{ t('usersList.kpi.active') }}</span>
          <!-- What the active count leaves out, so the card accounts for every user. A narrow card has no room for it. It sits beside the count, on two lines when it needs them. -->
          <div class="flex min-w-0 items-center gap-2.5">
            <span data-testid="kpi-value" class="text-detail-title font-bold tracking-title">{{
                status === 'ready' ? countWith((user) => user.status === 'ACTIVE') : '–'
              }}</span>
            <p
              v-if="status === 'ready' && users.length > 0"
              class="hidden min-w-0 text-note leading-tight text-ink-muted @kpi-split:block"
              data-testid="kpi-rest"
            >
              <span class="whitespace-nowrap">{{ t('usersList.kpi.invitedCount', { count: countWith((user) => user.status === 'INVITED') }) }}</span> · <template v-if="countWith((user) => user.status === 'EXPIRED') > 0"><span class="whitespace-nowrap">{{ t('usersList.kpi.expiredCount', { count: countWith((user) => user.status === 'EXPIRED') }) }}</span> · </template><span class="whitespace-nowrap">{{ t('usersList.kpi.inactiveCount', { count: countWith((user) => user.status === 'INACTIVE') }) }}</span>
            </p>
          </div>
        </div>
        <KpiCard
          v-for="key in USER_KPIS"
          :key="key"
          :data-testid="`kpi-tile-${key}`"
          :pressed="activeKpi === key"
          :value="kpiCount(key)"
          :disabled="users.length === 0"
          @toggle="toggleKpi(key)"
        >
          <template #label>
            <UserAccessMark :mark="key">{{ t(`usersList.kpi.${key}`) }}</UserAccessMark>
          </template>
        </KpiCard>
      </div>

      <EmptyStateCard
        v-if="status === 'ready' && users.length === 0"
        data-testid="empty-state"
        :heading="t('usersList.emptyTitle')"
        :body="t('usersList.emptyState')"
      >
        <template #icon>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
            <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
            <circle cx="12" cy="7" r="4" />
          </svg>
        </template>
      </EmptyStateCard>

      <template v-else>
        <!-- The filter bar: search, then one button per filter. Each button counts its active options. -->
        <div class="flex flex-wrap items-center gap-2" data-testid="filter-bar">
          <SearchField ref="searchField" v-model="filters.search" class="w-64" :placeholder="t('usersList.searchPlaceholder')" :label="t('usersList.searchLabel')" />

          <FilterButton
            v-model:open="menus.participant.value"
            :label="t('usersList.filters.participant')"
            :count="activeUserCount(filters, 'participant')"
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
                :count="facet('participant', (user) => user.memberships.some((m) => m.participantId === option.participantId))"
                @change="filters.participant = toggleIn(filters.participant, option.participantId, $event)"
              >
                <span class="truncate">{{ option.name }}</span>
              </FilterOption>
            </SearchableOptions>
          </FilterButton>

          <FilterButton v-model:open="menus.role.value" :label="t('usersList.filters.role')" :count="activeUserCount(filters, 'role')" data-testid="filter-role">
            <FilterOption
              v-for="role in USER_ROLES"
              :key="role"
              :checked="filters.role.has(role)"
              :count="roleFacet(role)"
              @change="filters.role = toggleIn(filters.role, role, $event)"
            >
              {{ t(`usersList.roles.${role}`) }}
            </FilterOption>
          </FilterButton>

          <FilterButton
            v-model:open="menus.status.value"
            :label="t('usersList.filters.status')"
            :count="activeUserCount(filters, 'status')"
            data-testid="filter-status"
          >
            <FilterOption
              v-for="key in USER_STATUSES"
              :key="key"
              :checked="filters.status.has(key)"
              :count="facet('status', (user) => user.status === key)"
              @change="filters.status = toggleIn(filters.status, key, $event)"
            >
              <StatusChip :status="userChipStatus({ status: key })" />
            </FilterOption>
          </FilterButton>

          <FilterButton
            v-model:open="menus.signals.value"
            :label="t('usersList.filters.signals')"
            :count="activeUserCount(filters, 'signals')"
            data-testid="filter-signals"
          >
            <FilterOption
              v-for="signal in USER_SIGNALS"
              :key="signal"
              :checked="filters.signals.has(signal)"
              :count="facet('signals', (user) => userSignalMatches(user, signal))"
              @change="filters.signals = toggleIn(filters.signals, signal, $event)"
            >
              <RequestMarkers
                decorative
                :overdue="false"
                :reset-pending="signal === 'resetPending'"
                :more-participants="signal === 'moreParticipants' ? 1 : 0"
              />
              {{ t(`usersList.signals.${signal}`) }}
            </FilterOption>
          </FilterButton>
        </div>

        <FilterChips
          :result-text="t('usersList.resultCount', { count: rows.length }, rows.length)"
          :chips="chips"
          :clearable="anythingOn"
          @clear-all="clearAll"
        />

        <DataTable data-testid="users-table" grid="grid-cols-(--user-list-cols) @max-user-list/list:grid-cols-(--user-list-cols-narrow) @max-user-list/list:gap-2">
          <DataTableHeader>
            <template v-for="column in COLUMNS" :key="column">
              <SortHeader
                v-if="isSortable(column)"
                :data-testid="`column-header-${column}`"
                :label="t(`usersList.columns.${column}`)"
                :sort="ariaSort(column)"
                @toggle="toggleSort(column)"
              />
              <div v-else role="columnheader" :data-testid="`column-header-${column}`">{{ t(`usersList.columns.${column}`) }}</div>
            </template>
            <span role="columnheader" class="sr-only">{{ t('usersList.columns.actions') }}</span>
          </DataTableHeader>
          <DataTableMessage v-if="status === 'loading'" kind="loading" data-testid="users-loading">
            {{ t('usersList.loading') }}
          </DataTableMessage>
          <DataTableMessage v-else-if="rows.length === 0" kind="empty" data-testid="no-results">
            {{ t('usersList.noResults') }}
            <button v-if="anythingOn" type="button" class="cursor-pointer font-semibold text-accent hover:underline" @click="clearAll">
              {{ t('filters.clearAll') }}
            </button>
          </DataTableMessage>
          <DataTableRow v-for="user in rows" :key="user.id" openable data-testid="user-row" :data-user-id="user.id" :data-status="user.status">
            <span role="cell" class="flex min-w-0 flex-col">
              <DataTableRowLink
                data-testid="user-row-name"
                :muted="user.status === 'INACTIVE'"
                :title="userDisplayName(user)"
                :label="t('participant.users.details.open', { name: userDisplayName(user) })"
                @open="openDetails(user)"
                >{{ user.fullName ?? t('usersList.noName') }}</DataTableRowLink
              >
              <span data-testid="user-row-email" class="truncate text-note text-ink-muted" :title="user.email">{{ user.email }}</span>
            </span>

            <!-- The marks the Signals filter names: an open password reset, and how many more participants the user is at
                 (the others named to a screen reader). -->
            <span role="cell" class="relative z-10 flex items-center">
              <RequestMarkers
                class="relative z-10"
                data-testid="user-row-signals"
                :overdue="false"
                :reset-pending="userSignalMatches(user, 'resetPending')"
                :more-participants="user.memberships.length - 1"
                :more-participants-label="t('usersList.moreParticipantsLabel', { names: othersText(user) })"
              />
            </span>

            <!-- One participant and the roles there, the one the filters ask for; the Signals cell says when there are more. -->
            <span role="cell" data-testid="user-row-participant" class="relative z-10 flex min-w-0 flex-col">
              <RouterLink
                v-if="shownOf(user)"
                :to="{ name: 'admin-participant-detail', params: { participantId: shownOf(user)!.participantId }}"
                class="relative z-10 min-w-0 self-start truncate text-meta text-ink hover:text-accent hover:underline focus-visible:rounded-mark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                :title="shownOf(user)!.participantName ?? undefined"
              >
                <template v-if="shownOf(user)!.participantName">{{ shownOf(user)!.participantName }}</template>
                <span v-else class="font-mono text-note text-ink-muted">{{ shownOf(user)!.participantId }}</span>
              </RouterLink>
              <span data-testid="user-row-roles" class="truncate text-note text-ink-muted">{{ rolesText(shownOf(user)?.roles ?? [], t) }}</span>
            </span>

            <UserStatusCell role="cell" data-testid="user-row-status" :user="user" />
            <UserMfaCell role="cell" data-testid="user-row-mfa" class="relative z-10" :user="user" />
            <UserSignInCell role="cell" data-testid="user-row-last-sign-in" class="relative z-10" :user="user" />

            <DataTableActions>
              <UserActionsMenu :user="user" @action="support = { user, action: $event }" />
            </DataTableActions>
          </DataTableRow>
        </DataTable>
      </template>
    </template>

    <DetailsModal v-if="details" test-id="user-details" v-bind="details" @close="closeDetails" />
    <UserSupportDialog :user="support?.user" :action="support?.action" @close="support = null" @done="supportDone" />
    <AppToast />
  </div>
</template>
