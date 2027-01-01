<script lang="ts">
import { ref as moduleRef } from 'vue'

import { startFilters, type RequestFilters } from '@/lib/requestFilters'

/**
 * The filters live outside the component, so the back-link from a request's details (an unmount and remount of this
 * view) returns to the list as the admin left it.
 */
const filters = moduleRef<RequestFilters>(startFilters())
/** Keep the result scope on return from a request's details, along with the list it temporarily replaced. */
const skippedReminderScope = moduleRef<{
  ids: Set<string>
  filters: RequestFilters
} | null>(null)
/** The list as the admin left it before opening a dashboard link. */
let listBeforeDashboard: { query: string; filters: RequestFilters } | null = null

/** The list as the admin left it before an import link opened it unfiltered; it comes back when the link is left. */
const listBeforeImport = moduleRef<{
  /** The import link that is open now; another one clears the filters again. */
  importId: string
  filters: RequestFilters
} | null>(null)
</script>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import Dialog from 'primevue/dialog'
import ActionNotice from '@/components/ActionNotice.vue'
import ConfirmModal from '@/components/ConfirmModal.vue'

import EmptyStateCard from '@/components/EmptyStateCard.vue'
import MoreActionsItem from '@/components/MoreActionsItem.vue'
import MoreActionsMenu from '@/components/MoreActionsMenu.vue'
import QueueLoadError from '@/components/QueueLoadError.vue'
import RequestOwnerLabel from '@/components/RequestOwnerLabel.vue'
import CountryFlag from '@/components/CountryFlag.vue'
import Checkbox from '@/components/Checkbox.vue'
import ControlButton from '@/components/ControlButton.vue'
import FilterButton from '@/components/filters/FilterButton.vue'
import SearchField from '@/components/filters/SearchField.vue'
import FilterGroup from '@/components/filters/FilterGroup.vue'
import FilterOption from '@/components/filters/FilterOption.vue'
import DatePeriodOptions from '@/components/filters/DatePeriodOptions.vue'
import FilterChips from '@/components/filters/FilterChips.vue'
import KpiCard from '@/components/filters/KpiCard.vue'
import SortHeader from '@/components/filters/SortHeader.vue'
import type { FilterChip } from '@/components/filters/filterChip'
import { periodChipText } from '@/components/filters/periodChip'
import { sortRows, useListSort } from '@/lib/listSort'
import { countryOptions, toggleIn } from '@/lib/listFilters'
import { useRoute, useRouter } from 'vue-router'
import { useImportTask } from '@/composables/useImportTask'
import { importResultOf } from '@/lib/bulkImportOutcome'
import RequestReminderCell from '@/components/RequestReminderCell.vue'
import { useRequestReminder } from '@/composables/useRequestReminder'
import RequestMarkers from '@/components/RequestMarkers.vue'
import StatusChip from '@/components/StatusChip.vue'
import DataTable from '@/components/table/DataTable.vue'
import DataTableActions from '@/components/table/DataTableActions.vue'
import DataTableHeader from '@/components/table/DataTableHeader.vue'
import DataTableMessage from '@/components/table/DataTableMessage.vue'
import DataTableRow from '@/components/table/DataTableRow.vue'
import DataTableRowLink from '@/components/table/DataTableRowLink.vue'
import StatusGuidePanel from '@/components/StatusGuidePanel.vue'
import { useOnboardingRequestsStore } from '@/stores/onboardingRequests'
import { useSettingsStore } from '@/stores/settings'
import { applyQueueSearch } from '@/lib/queueSearch'
import { lastActivity } from '@/lib/queueSort'
import {
  activeCount,
  cloneFilters,
  DATE_FIELDS,
  datePeriodOf,
  emptyFilters,
  factsOf,
  passes,
  REMINDER_CHOICES,
  canGetReminder,
  reminderMatches,
  isRemindable,
  isInList,
  isClosedStatus,
  REMINDER_RECENT_DAYS,
  MARKERS,
  markerMatches,
  STATUS_GROUPS,
  REQUEST_OWNERS,
  requestWork,
  primaryRequestIdentifier,
  REQUEST_KPI_STATUSES,
  type FilterKey,
  type RequestFacts,
  type RequestOwner,
} from '@/lib/requestFilters'
import {
  isArchivable,
  isDeletable,
  isSendBackEligible,
} from '@/lib/requestMarkers'
import { formatDateTime, regionName } from '@/lib/format'
import { useActivityTime } from '@/lib/useActivityTime'
import { isMarkerAlreadyApplied, markerErrorMessage, type MarkerVerb } from '@/lib/markerErrors'
import { errorMessage } from '@/lib/errorTranslations'
import { isMockBuild, type AdminOnboardingRequest, type OnboardingStatus } from '@/data'
import type { BulkResult } from '@/stores/onboardingRequests'

/**
 * The onboarding request list: one list with a filter bar. It opens unfiltered. The responsibility
 * column shows who must act, derived from status alone.
 */
const { t, te, locale } = useI18n()
const requests = useOnboardingRequestsStore()
const settings = useSettingsStore()
const activityTime = useActivityTime()

const route = useRoute()
const router = useRouter()
const importTask = useImportTask()

// The import filter needs the background-task list; the notice waits for it so an import that is merely not read
// yet is not reported as unknown.
const importTasksRead = ref(false)

onMounted(() => {
  requests.load({ force: true })
  settings.load()
})

/** The route's `?import=<taskId>`, mapped to a filter below; it follows the route, so leaving the query leaves the filter. */
const importId = computed(() => {
  const raw = route.query.import
  const id = Array.isArray(raw) ? raw[0] : raw
  return id ? id : null
})

watch(
  importId,
  (id, previous) => {
    if (!id) {
      restoreListAfterImport()
      return
    }
    openImportUnfiltered(id)
    if (previous !== undefined) requests.load({ force: true })
    importTasksRead.value = false
    void importTask.load().finally(() => {
      if (importId.value === id) importTasksRead.value = true
    })
  },
  { immediate: true },
)

/**
 * An import link shows every request the import created. Most of them wait on the applicant, so the list's own
 * filters could hide them: they are put aside while the link is open.
 */
function openImportUnfiltered(id: string) {
  const before = listBeforeImport.value
  if (before?.importId === id) return
  clearSkippedReminderScope()
  listBeforeImport.value = before ? { ...before, importId: id } : {
    importId: id,
    filters: cloneFilters(filters.value),
  }
  filters.value = emptyFilters()
}

function restoreListAfterImport() {
  const before = listBeforeImport.value
  if (!before) return
  filters.value = before.filters
  listBeforeImport.value = null
}

/** The ids a succeeded import created; null when no import is asked for or it did not succeed (or is not known). */
const importCreatedIds = computed<Set<string> | null>(() => {
  if (!importId.value) return null
  const task = importTask.taskById(importId.value)
  const result = task ? importResultOf(task) : null
  return result ? new Set(result.created) : null
})

const queueLoading = computed(() => {
  if (requests.firstLoadPending) return true
  if (!importId.value) return false
  if (requests.loading) return true
  return !importCreatedIds.value && !importTasksRead.value
})

const importNotice = computed<'loading' | 'filtered' | 'unknown' | null>(() => {
  if (!importId.value) return null
  if (queueLoading.value) return 'loading'
  if (importCreatedIds.value) return 'filtered'
  return 'unknown'
})

function showAllRequests() {
  const query = { ...route.query }
  delete query.import
  void router.replace({ path: route.path, query })
}

const dashboardWork = computed(() => {
  if (!isMockBuild(import.meta.env)) return null
  const work = route.query.work
  return work === 'admin' || work === 'applicant' ? work : null
})
const dashboardQuery = computed(() => dashboardWork.value ? route.fullPath : null)

function clearDashboardWork() {
  listBeforeDashboard = null
  const query = { ...route.query }
  delete query.work
  delete query.reminder
  delete query.status
  void router.replace({ path: route.path, query })
}

/**
 * The requests the list shows, and counts over: every request still in onboarding. An Approved request is a
 * participant and lives under Participants. Empty until a full list read has completed.
 */
const queueRequests = computed(() =>
  requests.loaded ? requests.requests.filter(isInList) : [],
)

const now = () => new Date()

const allFacts = computed<RequestFacts[]>(() => {
  const at = now()
  return queueRequests.value.map((request) => factsOf(request, at, settings.overdueThresholdDaysFor))
})
/** The import's created requests that are still in the list; one since deleted is simply absent. */
const importedRequests = computed(() => {
  const created = importCreatedIds.value
  return created ? queueRequests.value.filter((request) => request.id !== undefined && created.has(request.id)) : null
})

// --- filters ---------------------------------------------------------------

/** Which filter's menu is open; one at a time. */
const openMenu = ref<FilterKey | null>(null)
const menuOpen = (key: FilterKey) => ({
  get: () => openMenu.value === key,
  set: (value: boolean) => (openMenu.value = value ? key : openMenu.value === key ? null : openMenu.value),
})
const menus = {
  owner: computed(menuOpen('owner')),
  status: computed(menuOpen('status')),
  markers: computed(menuOpen('markers')),
  country: computed(menuOpen('country')),
  date: computed(menuOpen('date')),
  reminder: computed(menuOpen('reminder')),
}

/**
 * The rows an import link and search leave, before the filter buttons narrow them. The import is
 * applied here, so the filter menus count only the import's requests too.
 */
const searchedFacts = computed(() => {
  const created = importCreatedIds.value
  const found = new Set(applyQueueSearch(queueRequests.value, filters.value.search).map((request) => request.id))
  return allFacts.value.filter(
    (facts) =>
      (!created || created.has(facts.request.id!)) &&
      (!dashboardWork.value || requestWork(facts) === dashboardWork.value) &&
      found.has(facts.request.id),
  ).filter(
    (facts) => !skippedReminderScope.value || skippedReminderScope.value.ids.has(facts.request.id!),
  )
})

/** How many rows an option would show: every other filter stays on, the option's own filter is set to it. */
function facet(skip: FilterKey, test: (facts: RequestFacts) => boolean, on: RequestFilters = filters.value): number {
  const at = now()
  return searchedFacts.value.filter((facts) => passes(facts, on, at, skip) && test(facts)).length
}

/** Ticking a closed status switches Responsibility off (see `setStatuses`), so its count leaves Responsibility out too. */
function statusFacet(status: OnboardingStatus): number {
  const on = isClosedStatus(status) ? { ...filters.value, owner: new Set<RequestOwner>() } : filters.value
  return facet('status', (facts) => facts.request.status === status, on)
}

function setOwner(owner: RequestOwner, on: boolean) {
  filters.value.owner = toggleIn(filters.value.owner, owner, on)
}
/**
 * A closed request waits on nobody, so Responsibility would hide every closed status the admin ticks. Ticking one switches
 * Responsibility off; its chip goes, so the admin sees why the list changed.
 */
function setStatuses(next: Set<OnboardingStatus>) {
  filters.value.status = next
  if ([...next].some(isClosedStatus)) filters.value.owner = new Set()
}
function setStatus(status: OnboardingStatus, on: boolean) {
  setStatuses(toggleIn(filters.value.status, status, on))
}
const sameSet = <T,>(set: Set<T>, values: readonly T[]) => set.size === values.length && values.every((value) => set.has(value))
/** Cards are shortcuts to the Status filter, with no independent KPI filter state. */
function toggleStatusCard(status: OnboardingStatus) {
  clearSkippedReminderScope()
  const selected = sameSet(filters.value.status, [status])
  filters.value.owner = new Set()
  setStatuses(selected ? new Set() : new Set([status]))
  openMenu.value = null
}

/** Counts reflect the current scope and other filters; a card replaces Status and clears Action with. */
function statusCardCount(status: OnboardingStatus): number | null {
  if (queueLoading.value || !requests.loaded) return null
  return facet('status', (facts) => facts.request.status === status, { ...filters.value, owner: new Set() })
}

function onlyStatus(group: readonly OnboardingStatus[]) {
  setStatuses(sameSet(filters.value.status, group) ? new Set() : new Set(group))
}

/** The Country filter's options: the countries the list holds, and any still ticked. */
const countries = computed(() =>
  countryOptions(queueRequests.value.map((request) => request.intakeCountry ?? ''), filters.value.country, locale.value),
)
const countryName = (code: string) => (code ? regionName(code, locale.value) : t('filters.country.unknown'))

/** The Date filter's period, as the shared Period options edit it; the request list keeps it in three fields. */
const datePeriod = computed({
  get: () => datePeriodOf(filters.value),
  set: (period) => Object.assign(filters.value, { datePreset: period.preset, dateFrom: period.from, dateTo: period.to }),
})

const STATUS_ORDER: readonly OnboardingStatus[] = STATUS_GROUPS.flatMap(([, statuses]) => statuses)

/** One removable chip per active filter, below the bar. */
const chips = computed<FilterChip[]>(() => {
  const f = filters.value
  const out: FilterChip[] = []
  const chip = (key: string, name: string, values: string[], remove: () => void) => {
    if (values.length) out.push({ key, name, values, remove })
  }
  if (dashboardWork.value) {
    chip('work', t('dashboard.title'), [t(dashboardWork.value === 'admin' ? 'dashboard.openTasks' : 'dashboard.waiting')], clearDashboardWork)
  }
  if (skippedReminderScope.value) {
    chip('missing-email', t('requests.filters.reminder.label'), [t('requests.notice.missingEmail')], clearSkippedReminderScope)
  }
  chip('owner', t('requests.filters.owner.label'), REQUEST_OWNERS.filter((owner) => f.owner.has(owner)).map((owner) => t(`requests.owner.${owner}`)), () => (f.owner = new Set()))
  const group = STATUS_GROUPS.find(([, statuses]) => statuses.length > 1 && sameSet(f.status, statuses))
  chip(
    'status',
    t('requests.filters.status.label'),
    group ? [t(`requests.filters.status.group.${group[0]}`)] : STATUS_ORDER.filter((status) => f.status.has(status)).map((status) => t(`status.${status}`)),
    () => (f.status = new Set()),
  )
  chip('markers', t('requests.filters.markers.label'), MARKERS.filter((marker) => f.markers.has(marker)).map((marker) => t(`requests.filters.markers.${marker}`)), () => (f.markers = new Set()))
  chip('country', t('requests.filters.country.label'), [...f.country].map(countryName), () => (f.country = new Set()))
  if (f.reminder) chip('reminder', t('requests.filters.reminder.label'), [t(`requests.filters.reminder.${f.reminder}`, { days: REMINDER_RECENT_DAYS })], () => (f.reminder = null))
  if (activeCount(f, 'date')) {
    chip('date', t(`requests.filters.date.field.${f.dateField}`), [periodChipText(datePeriod.value, t, locale.value)], () => Object.assign(f, { datePreset: 'all', dateFrom: '', dateTo: '' }))
  }
  return out
})

const anythingOn = computed(() => chips.value.length > 0 || filters.value.search.trim() !== '')

function resetFilters() {
  skippedReminderScope.value = null
  filters.value = emptyFilters()
  openMenu.value = null
}

const searchField = ref<InstanceType<typeof SearchField> | null>(null)

function clearAll() {
  resetFilters()
  if (dashboardWork.value) clearDashboardWork()
  searchField.value?.focus()
}

watch(
  dashboardQuery,
  (query) => {
    if (!query) {
      if (listBeforeDashboard) filters.value = listBeforeDashboard.filters
      listBeforeDashboard = null
      return
    }
    if (query === listBeforeDashboard?.query) return
    listBeforeDashboard = { query, filters: listBeforeDashboard?.filters ?? cloneFilters(filters.value) }
    resetFilters()
    const reminder = route.query.reminder
    if (reminder === 'never' || reminder === 'recent' || reminder === 'older') filters.value.reminder = reminder
    if (route.query.status === 'Created') filters.value.status.add('Created')
  },
  { immediate: true },
)

// --- rows -----------------------------------------------------------------

/** The rows on screen. */
const filteredFacts = computed(() => {
  const at = now()
  return searchedFacts.value.filter((facts) => passes(facts, filters.value, at))
})

/** Sortable columns: first click ascending, second descending; null keeps the server's order. */
type SortColumn = 'organisation' | 'owner' | 'country' | 'status' | 'reminder' | 'updated'
const { sortState, toggleSort, ariaSort } = useListSort<SortColumn>()

function sortValue(facts: RequestFacts, key: SortColumn): string | number | null {
  const request = facts.request
  if (key === 'organisation') return (request.legalName ?? '').toLocaleLowerCase(locale.value)
  if (key === 'owner') return facts.owner ? REQUEST_OWNERS.indexOf(facts.owner) : null
  if (key === 'country') return request.intakeCountry ? regionName(request.intakeCountry, locale.value) : null
  if (key === 'status') return request.status ? STATUS_ORDER.indexOf(request.status) : null
  if (key === 'reminder') return facts.reminderDays
  const last = lastActivity(request)
  return last ? -new Date(last).getTime() : null
}

const sortedFacts = computed(() => sortRows(filteredFacts.value, sortState.value, sortValue))
const rows = computed(() => sortedFacts.value.map((facts) => facts.request))

/** The Status guide side panel. */
const guideOpen = ref(false)

/** The table's columns after the checkbox, in order; every one but Markers sorts. */
const COLUMNS = ['organisation', 'markers', 'owner', 'country', 'status', 'reminder', 'updated'] as const
const isSortable = (column: (typeof COLUMNS)[number]): column is SortColumn => column !== 'markers'

// COMP-417: sendBack is a status transition, not a marker verb (mirrors
// RequestDetailsView's own Decision/MARKER_VERBS split) — its note
// travels through the same compact confirm dialog as flag's.
type RowDecision = MarkerVerb | 'sendBack'
const modal = ref<{ decision: RowDecision; request: AdminOnboardingRequest } | null>(null)
const actionError = ref<string | null>(null)
const reminder = useRequestReminder()
const showsNote = computed(
  () => modal.value?.decision === 'flag' || modal.value?.decision === 'sendBack',
)
const noteRequired = computed(
  () => modal.value?.decision === 'flag',
)
const noteText = ref('')
const confirmDisabled = computed(() => noteRequired.value && noteText.value.trim() === '')

function openModal(request: AdminOnboardingRequest, decision: RowDecision) {
  noteText.value = ''
  modal.value = { decision, request }
}

/**
 * The confirmation naming key per successful row action (2026-08-31 admin-portal
 * drop): every `RowDecision` this modal handles maps to one `requests.toast.*` key,
 * so a future verb added to `RowDecision` shows as a missing translation rather than
 * silently surfacing no confirmation at all.
 */
const ROW_DECISION_TOAST_KEY: Record<Exclude<RowDecision, 'remind'>, string> = {
  flag: 'requests.toast.flagged',
  unflag: 'requests.toast.unflagged',
  archive: 'requests.toast.archived',
  delete: 'requests.toast.deleted',
  sendBack: 'requests.toast.sentBack',
}

async function confirmModal() {
  const current = modal.value
  const requestId = current?.request.id
  if (!current || !requestId) return
  const { decision, request } = current
  actionError.value = null
  if (decision === 'remind') {
    await reminder.send(request, showNotice, (message) => (actionError.value = message))
    modal.value = null
    return
  }
  try {
    if (decision === 'archive') await requests.archive(requestId)
    if (decision === 'delete') await requests.deleteRequest(requestId)
    if (decision === 'flag') await requests.flag(requestId, noteText.value.trim())
    if (decision === 'unflag') await requests.unflag(requestId)
    if (decision === 'sendBack') await requests.sendBack(requestId, noteText.value.trim() || undefined)
    showNotice(t(ROW_DECISION_TOAST_KEY[decision], { name: request.legalName }))
  } catch (error) {
    // sendBack is a status transition, not a marker verb — it refuses with a
    // plain ApiError message, the same fallback RequestDetailsView uses for
    // its own non-marker decisions (approve/reject/sendBack).
    actionError.value =
      decision === 'sendBack' ? errorMessage(t, te, error) : markerErrorMessage(t, te, error, decision)
    // Already applied means nothing changed on THIS call, but another admin may
    // have applied it first — the row and queue are stale, so refresh them. A
    // not-applicable refusal changed nothing to refresh for.
    if (isMarkerAlreadyApplied(error)) await requests.load({ force: true })
  }
  modal.value = null
}

// COMP-415/417: row selection drives the bulk Send reminder / Archive /
// Delete actions, offered alongside the per-row ones. Selection is keyed by
// request id so it survives a queue refresh (a stale id simply drops out of
// `rows`) and a sort change (sorting only reorders `rows`, it never narrows
// them, so `selectedIds` is untouched by it). Any row is selectable — the
// three bulk actions each run only over the selected rows that are legal for
// them; an ineligible row surfaces its own per-row failure rather than
// blocking the rest (mirrors `runBulk`).
//
// A filter or a search DOES narrow
// `rows` — and selection is pruned to match, below. Without that prune a
// bulk action could reach a row the admin can no longer see (and, before
// COMP-494, no longer even remembers selecting).
const selectedIds = ref<Set<string>>(new Set())
const allRowsSelected = computed(
  () => rows.value.length > 0 && rows.value.every((request) => selectedIds.value.has(request.id!)),
)
/** The select-all checkbox's indeterminate state (2026-08-31 admin-portal drop): some, but not
 *  all, of the currently visible rows are selected. */
const someRowsSelected = computed(
  () => !allRowsSelected.value && rows.value.some((request) => selectedIds.value.has(request.id!)),
)

// COMP-495: prune `selectedIds` down to whatever is currently visible in
// `rows` whenever that set changes — a filter or a search narrowing,
// or the rows landing from an async refetch. Intersecting (not clearing)
// means an id that stays visible across the change survives the prune.
const visibleRequestIds = computed(() => new Set(rows.value.map((request) => request.id!)))
watch(visibleRequestIds, (visible) => {
  if (selectedIds.value.size === 0) return
  const pruned = new Set([...selectedIds.value].filter((id) => visible.has(id)))
  if (pruned.size !== selectedIds.value.size) {
    selectedIds.value = pruned
  }
})

function toggleRowSelection(requestId: string) {
  const next = new Set(selectedIds.value)
  if (next.has(requestId)) {
    next.delete(requestId)
  } else {
    next.add(requestId)
  }
  selectedIds.value = next
}

function clearSelection() {
  selectedIds.value = new Set()
}

function toggleSelectAll() {
  selectedIds.value = allRowsSelected.value
    ? new Set()
    : new Set(rows.value.map((request) => request.id!))
}

// COMP-494: each bulk button is disabled unless at least one SELECTED row is
// legal for that action — selection itself stays unrestricted (every row is
// selectable), the legality gate moves to the action bar instead of the row
// checkbox. Mirrors the same predicates the row menu already gates its own
// per-row actions with.
const selectedRequests = computed(() =>
  rows.value.filter((request) => selectedIds.value.has(request.id!)),
)
/**
 * How many of the selected rows each bulk action really acts on. Fewer than all is shown on the button, and the
 * confirmations name this number. Zero disables Archive and Delete; see `bulkReminderSkipped` for Send reminder.
 */
const bulkCounts = computed(() => ({
  reminder: selectedRequests.value.filter(isRemindable).length,
  archive: selectedRequests.value.filter(isArchivable).length,
  delete: selectedRequests.value.filter(isDeletable).length,
}))

/**
 * The bar's width follows its content, so rolling from the bulk actions to the shorter notice narrows it smoothly
 * instead of in one jump. A width of 0 is the moment between the two, when neither is mounted; the bar keeps its size.
 */
const barContent = ref<HTMLElement | null>(null)
const barWidth = ref<number | null>(null)
const barAvailableWidth = ref<number | null>(null)
let barObserver: ResizeObserver | undefined
watch(barContent, (el) => {
  barObserver?.disconnect()
  if (!el) {
    barWidth.value = null
    return
  }
  const space = el.parentElement?.parentElement
  barObserver = new ResizeObserver(() => {
    if (space) barAvailableWidth.value = space.clientWidth
    if (el.offsetWidth > 0) barWidth.value = el.offsetWidth
  })
  barObserver.observe(el)
  if (space) barObserver.observe(space)
})
onUnmounted(() => barObserver?.disconnect())

/**
 * What the bottom bar says after an action, in place of the selection: what happened, and to how many. It rolls in
 * where the selection was, holds, then the bar drops away. A failure holds longer, so it can be read.
 */
const notice = ref<{ text: string; ok: boolean; skipped: AdminOnboardingRequest[] } | null>(null)
let noticeTimer: ReturnType<typeof setTimeout> | undefined
function showNotice(text: string, ok = true, skipped: AdminOnboardingRequest[] = []) {
  clearTimeout(noticeTimer)
  notice.value = { text, ok, skipped }
  // An actionable result stays reachable until dismissed or opened in the table.
  if (!skipped.length) noticeTimer = setTimeout(() => (notice.value = null), ok ? 2600 : 6000)
}
onUnmounted(() => clearTimeout(noticeTimer))

function clearSkippedReminderScope() {
  const before = skippedReminderScope.value
  if (!before) return
  filters.value = before.filters
  skippedReminderScope.value = null
}

async function viewSkippedReminders(skipped: AdminOnboardingRequest[] = notice.value?.skipped ?? []) {
  if (!skipped.length) return
  const before = skippedReminderScope.value
  skippedReminderScope.value = {
    ids: new Set(skipped.map((request) => request.id!)),
    filters: before?.filters ?? cloneFilters(filters.value),
  }
  filters.value = emptyFilters()
  openMenu.value = null
  selectedIds.value = new Set()
  notice.value = null
  await nextTick()
  const chip = document.querySelector<HTMLElement>('[data-filter-key="missing-email"]')
  chip?.focus({ preventScroll: true })
  chip?.scrollIntoView({ block: 'center' })
}

/** Keep the skipped requests with the result, since the selection clears after the action. */
type BulkKind = 'reminder' | 'archive' | 'delete'

function bulkNotice(kind: BulkKind, results: BulkResult[], skipped: AdminOnboardingRequest[] = []) {
  const done = results.filter((result) => result.ok).length
  const failed = results.length - done
  const parts = [t(`requests.notice.bulk.${kind}`, { count: done }, done)]
  if (failed) parts.push(t('requests.notice.bulk.failed', { count: failed }, failed))
  if (skipped.length) parts.push(t('requests.notice.bulk.noEmail', { count: skipped.length }, skipped.length))
  showNotice(parts.join(' · '), failed === 0 && skipped.length === 0, skipped)
}
const bulkInFlight = ref(false)
const bulkDeleteModalOpen = ref(false)
const bulkReminderModalOpen = ref(false)

/**
 * The selected requests a reminder is for, but that have no email address to send it to. Send reminder stays on for
 * them, so its confirmation can name them before anything goes out.
 */
const bulkReminderSkipped = computed(() =>
  selectedRequests.value.filter((request) => canGetReminder(request) && !isRemindable(request)),
)
/** The confirmation names this many skipped requests and counts the rest, so a long selection keeps it short. */
const SKIPPED_NAMES_SHOWN = 5

async function runBulkSelection(
  kind: BulkKind,
  action: (ids: string[]) => Promise<BulkResult[]>,
  eligible: (request: AdminOnboardingRequest) => boolean = () => true,
): Promise<void> {
  // Derived from `selectedRequests` (visible rows ∩ selectedIds), not
  // `selectedIds` directly (COMP-515): the COMP-495 pruning watcher runs on
  // `visibleRequestIds` and is not guaranteed to have flushed before this
  // click handler does, so `selectedIds` alone could still name a row that
  // has already left the visible set. `selectedRequests` is the same gate
  // scope `bulkCounts` above already uses, so the buttons'
  // legality and the ids actually submitted can never diverge.
  const ids = selectedRequests.value.filter(eligible).map((request) => request.id!)
  const skipped = kind === 'reminder'
    ? selectedRequests.value.filter((request) => canGetReminder(request) && !isRemindable(request)).map((request) => ({ ...request }))
    : []
  bulkInFlight.value = true
  try {
    // The notice is set before the selection clears, so the bar rolls over in place and never drops away between.
    bulkNotice(kind, ids.length ? await action(ids) : [], skipped)
  } finally {
    bulkInFlight.value = false
    selectedIds.value = new Set()
  }
}

/** The row's bell: the confirmation, or, with no email to send to, the bar says so and nothing is sent. */
function remindFromRow(request: AdminOnboardingRequest) {
  reminder.open(request, (target) => openModal(target, 'remind'), (message) => showNotice(message, false, [{ ...request }]))
}

function openBulkReminderModal() {
  if (selectedIds.value.size === 0) return
  bulkReminderModalOpen.value = true
}

async function confirmBulkReminder() {
  bulkReminderModalOpen.value = false
  await runBulkSelection('reminder', (ids) => requests.sendReminderBulk(ids), isRemindable)
}

/** None of the selection can get a reminder: the confirmation offers the skipped requests in the table instead. */
async function viewBulkReminderSkipped() {
  const skipped = bulkReminderSkipped.value.map((request) => ({ ...request }))
  bulkReminderModalOpen.value = false
  await viewSkippedReminders(skipped)
}

async function bulkArchive() {
  if (selectedIds.value.size === 0) return
  await runBulkSelection('archive', (ids) => requests.archiveBulk(ids), isArchivable)
}

// COMP-417: bulk Delete is confirmed separately from bulk Archive, worded as
// permanent — exactly like the single-row modal's own delete/archive split.
function openBulkDeleteModal() {
  if (selectedIds.value.size === 0) return
  bulkDeleteModalOpen.value = true
}

async function confirmBulkDelete() {
  bulkDeleteModalOpen.value = false
  await runBulkSelection('delete', (ids) => requests.deleteBulk(ids), isDeletable)
}
</script>

<template>
  <div class="flex min-h-full flex-col px-10 pb-6 pt-9">
    <div class="mb-6 flex items-start justify-between">
      <div>
        <h1 class="text-page-title font-bold tracking-title">{{ t('requests.title') }}</h1>
        <p data-testid="requests-lead" class="mt-1 text-lead text-ink-secondary">
          {{ t('requests.lead') }}
          <button
            type="button"
            data-testid="status-guide-open"
            class="cursor-pointer font-semibold text-accent"
            @click="guideOpen = true"
          >
            {{ t('requests.statusGuideButton') }}
          </button>
        </p>
        <QueueLoadError class="mt-3" />
      </div>
      <RouterLink v-slot="{ href, navigate }" to="/admin/requests/new" custom>
        <ControlButton as="a" :href="href" variant="primary" size="md" icon="plus" data-testid="new-request" @click="navigate">
          {{ t('requests.newRequest') }}
        </ControlButton>
      </RouterLink>
    </div>

    <div class="mb-6 grid grid-cols-4 gap-3" data-testid="kpi-tiles">
      <KpiCard
        v-for="status in REQUEST_KPI_STATUSES"
        :key="status"
        :data-testid="`kpi-tile-${status}`"
        :pressed="sameSet(filters.status, [status])"
        :value="statusCardCount(status)"
        :disabled="queueLoading || !requests.loaded || queueRequests.length === 0"
        @toggle="toggleStatusCard(status)"
      >
        <template #label>
          <StatusChip :status="status" class="self-start" />
        </template>
      </KpiCard>
    </div>

    <EmptyStateCard
      v-if="requests.loaded && queueRequests.length === 0"
      data-testid="no-requests"
      :heading="t('requests.noRequests.heading')"
      :body="t('requests.noRequests.body')"
    >
      <template #icon>
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true">
          <path d="M3 13h5l1.5 2.5h5L16 13h5" />
          <path d="M5.5 5h13L21 13v6H3v-6z" />
        </svg>
      </template>
      <template #action>
        <RouterLink v-slot="{ href, navigate }" to="/admin/requests/new" custom>
          <ControlButton as="a" :href="href" variant="primary" size="md" icon="plus" data-testid="no-requests-new-request" @click="navigate">
            {{ t('requests.newRequest') }}
          </ControlButton>
        </RouterLink>
      </template>
    </EmptyStateCard>

    <template v-else>
      <!-- The filter bar: search, then one button per filter. Each button counts its active options. -->
      <div class="flex flex-wrap items-center gap-2" data-testid="filter-bar">
        <SearchField
          ref="searchField"
          v-model="filters.search"
          class="w-64"
          :placeholder="t('requests.filter.searchPlaceholder')"
          :label="t('requests.filter.searchLabel')"
        />

        <FilterButton
          v-model:open="menus.status.value"
          :label="t('requests.filters.status.label')"
          :count="activeCount(filters, 'status')"
          data-testid="filter-status"
        >
          <FilterGroup
            v-for="[group, statuses] in STATUS_GROUPS"
            :key="group"
            :title="t(`requests.filters.status.group.${group}`)"
            :action="sameSet(filters.status, statuses) ? t('requests.filters.off') : t('requests.filters.onlyThese')"
            @action="onlyStatus(statuses)"
          >
            <FilterOption
              v-for="status in statuses"
              :key="status"
              :checked="filters.status.has(status)"
              :count="statusFacet(status)"
              @change="setStatus(status, $event)"
            >
              <StatusChip :status="status" />
            </FilterOption>
          </FilterGroup>
        </FilterButton>

        <FilterButton
          v-model:open="menus.owner.value"
          :label="t('requests.filters.owner.label')"
          :count="activeCount(filters, 'owner')"
          data-testid="filter-owner"
        >
          <FilterOption
            v-for="owner in REQUEST_OWNERS"
            :key="owner"
            :checked="filters.owner.has(owner)"
            :count="facet('owner', (facts) => facts.owner === owner)"
            @change="setOwner(owner, $event)"
          >
            <RequestOwnerLabel :owner="owner" />
          </FilterOption>
        </FilterButton>

        <FilterButton
          v-model:open="menus.markers.value"
          :label="t('requests.filters.markers.label')"
          :count="activeCount(filters, 'markers')"
          data-testid="filter-markers"
        >
          <FilterOption
            v-for="marker in MARKERS"
            :key="marker"
            :checked="filters.markers.has(marker)"
            :count="facet('markers', (facts) => markerMatches(facts, marker))"
            @change="filters.markers = toggleIn(filters.markers, marker, $event)"
          >
            <RequestMarkers
              decorative
              :overdue="marker === 'overdue'"
              :is-new="marker === 'new'"
              :flagged-reason="marker === 'flagged' ? t('requests.filters.markers.flagged') : null"
            />
            {{ t(`requests.filters.markers.${marker}`) }}
          </FilterOption>
        </FilterButton>

        <FilterButton
          v-model:open="menus.country.value"
          :label="t('requests.filters.country.label')"
          :count="activeCount(filters, 'country')"
          data-testid="filter-country"
        >
          <FilterOption
            v-for="code in countries"
            :key="code"
            :checked="filters.country.has(code)"
            :count="facet('country', (facts) => (facts.request.intakeCountry ?? '') === code)"
            @change="filters.country = toggleIn(filters.country, code, $event)"
          >
            <CountryFlag v-if="code" :code="code" decorative />
            <span v-else class="w-5 shrink-0" aria-hidden="true"></span>
            {{ countryName(code) }}
          </FilterOption>
        </FilterButton>

        <FilterButton
          v-model:open="menus.date.value"
          :label="t('requests.filters.date.label')"
          :count="activeCount(filters, 'date')"
          data-testid="filter-date"
        >
          <FilterGroup :title="t('requests.filters.date.fieldTitle')">
            <FilterOption
              v-for="field in DATE_FIELDS"
              :key="field"
              type="radio"
              name="date-field"
              :checked="filters.dateField === field"
              @change="filters.dateField = field"
            >
              {{ t(`requests.filters.date.field.${field}`) }}
            </FilterOption>
          </FilterGroup>
          <DatePeriodOptions v-model="datePeriod" name="date-preset" />
        </FilterButton>

        <FilterButton
          v-model:open="menus.reminder.value"
          :label="t('requests.filters.reminder.label')"
          :count="activeCount(filters, 'reminder')"
          data-testid="filter-reminder"
        >
          <p class="px-2 pb-1.5 pt-0.5 text-note text-ink-muted">{{ t('requests.filters.reminder.note') }}</p>
          <!-- One choice at a time; ticking the chosen one again switches the filter off. -->
          <FilterOption
            v-for="choice in REMINDER_CHOICES"
            :key="choice"
            :checked="filters.reminder === choice"
            :count="facet('reminder', (facts) => reminderMatches(facts, choice))"
            @change="filters.reminder = $event ? choice : null"
          >
            {{ t(`requests.filters.reminder.${choice}`, { days: REMINDER_RECENT_DAYS }) }}
          </FilterOption>
        </FilterButton>
      </div>

      <!-- How many rows, one removable chip per active filter, and a way to clear them all. -->
      <FilterChips
        :result-text="t('requests.filters.resultCount', { count: rows.length }, rows.length)"
        :chips="chips"
        :clearable="anythingOn"
        @clear-all="clearAll"
      />
    <p
      v-if="importNotice"
      data-testid="import-filter-notice"
      class="mb-3 flex items-center gap-3 rounded-control border border-line bg-white px-3 py-2.5 text-label text-ink-secondary"
    >
      <span>{{
        importNotice === 'loading'
          ? t('requests.importFilter.loading')
          : importNotice === 'filtered'
            ? t('requests.importFilter.showing', { count: rows.length }, rows.length)
            : t('requests.importFilter.unknown')
      }}</span>
      <button
        type="button"
        data-testid="import-filter-clear"
        class="cursor-pointer font-semibold text-accent"
        @click="showAllRequests"
      >
        {{ t('requests.importFilter.showAll') }}
      </button>
    </p>

    <p
      v-if="actionError"
      data-testid="row-action-error"
      class="mb-3 rounded-control border border-status-rejected/30 bg-status-rejected-soft px-3.25 py-2.5 text-label font-medium text-status-rejected"
      role="alert"
    >
      {{ actionError }}
    </p>

    <DataTable data-testid="applications-table" grid="grid-cols-(--request-list-cols) @max-request-list/list:grid-cols-(--request-list-cols-narrow) @max-request-list/list:gap-2">
      <DataTableHeader>
        <span role="columnheader" class="contents">
          <Checkbox
            data-testid="select-all-rows"
            :model-value="allRowsSelected"
            :indeterminate="someRowsSelected"
            :disabled="rows.length === 0"
            @update:model-value="toggleSelectAll"
          />
        </span>
        <template v-for="column in COLUMNS" :key="column">
          <SortHeader
            v-if="isSortable(column)"
            :data-testid="`column-header-${column}`"
            :label="t(`requests.columns.${column}`)"
            :sort="ariaSort(column)"
            @toggle="toggleSort(column)"
          />
          <div v-else role="columnheader">{{ t(`requests.columns.${column}`) }}</div>
        </template>
        <span role="columnheader" class="sr-only">{{ t('requests.rowMenu.trigger') }}</span>
      </DataTableHeader>
      <DataTableMessage v-if="queueLoading && rows.length === 0" kind="loading" data-testid="queue-loading">
        {{ t('requests.loadingState') }}
      </DataTableMessage>
      <DataTableMessage v-else-if="requests.loaded && rows.length === 0" kind="empty" data-testid="empty-state">
        {{ importedRequests?.length === 0 ? t('requests.emptyState.imported') : t('requests.emptyState.filtered') }}
        <button
          v-if="importedRequests?.length !== 0 && anythingOn"
          type="button"
          class="cursor-pointer font-semibold text-accent hover:underline"
          @click="clearAll"
        >
          {{ t('filters.clearAll') }}
        </button>
      </DataTableMessage>
      <DataTableRow
        v-for="{ request, owner, isNew, overdue, reminderDays } in sortedFacts"
        :key="request.id"
        data-testid="request-list-row"
        openable
        :selected="selectedIds.has(request.id!)"
      >
        <span role="cell" class="contents">
          <Checkbox
            class="relative z-10"
            data-testid="row-select"
            :data-request-id="request.id"
            :model-value="selectedIds.has(request.id!)"
            @update:model-value="toggleRowSelection(request.id!)"
          />
        </span>
        <span role="cell" class="flex min-w-0 flex-col">
          <DataTableRowLink :to="`/admin/requests/${request.id}`" data-testid="request-row" :title="request.legalName ?? undefined">
            <span data-testid="request-name">{{ request.legalName }}</span>
          </DataTableRowLink>
          <span data-testid="request-ref" class="truncate text-note text-ink-muted">{{ primaryRequestIdentifier(request) }}</span>
        </span>
        <span role="cell" class="relative z-10 flex items-center justify-self-start">
          <RequestMarkers
            data-testid="request-markers"
            :overdue="overdue"
            :overdue-threshold-days="settings.overdueThresholdDaysFor(request.status)"
            :flagged-reason="request.flaggedReason"
            :is-new="isNew"
          />
        </span>
        <span role="cell" data-testid="request-owner">
          <RequestOwnerLabel v-if="owner" :owner="owner" />
          <span v-else class="text-meta text-ink-secondary">–</span>
        </span>
        <span role="cell" class="flex items-center"><CountryFlag :code="request.intakeCountry" /></span>
        <span role="cell" data-testid="request-status-cell" class="whitespace-nowrap">
          <StatusChip v-if="request.status" :status="request.status" />
        </span>
        <RequestReminderCell :request="request" :reminder-days="reminderDays" @remind="remindFromRow(request)" />
        <span
          role="cell"
          class="relative z-10 justify-self-start truncate whitespace-nowrap text-meta text-ink-muted"
          :title="lastActivity(request) ? formatDateTime(lastActivity(request)!, locale) : undefined"
          >{{ activityTime(lastActivity(request)) }}</span
        >
        <DataTableActions>
          <MoreActionsMenu
            variant="queue-row"
            :label="t('requests.rowMenu.trigger')"
            trigger-testid="row-menu-trigger"
            menu-testid="row-menu"
          >
            <MoreActionsItem
              v-if="isArchivable(request)"
              data-testid="row-menu-archive"
              @select="openModal(request, 'archive')"
            >
              {{ t('requests.rowMenu.archive') }}
            </MoreActionsItem>
            <MoreActionsItem
              v-if="isSendBackEligible(request)"
              data-testid="row-menu-send-back"
              @select="openModal(request, 'sendBack')"
            >
              {{ t('requests.rowMenu.sendBack') }}
            </MoreActionsItem>
            <MoreActionsItem v-if="!request.flaggedAt" data-testid="row-menu-flag" @select="openModal(request, 'flag')">
              {{ t('requests.rowMenu.flag') }}
            </MoreActionsItem>
            <MoreActionsItem v-else data-testid="row-menu-unflag" @select="openModal(request, 'unflag')">
              {{ t('requests.rowMenu.unflag') }}
            </MoreActionsItem>
            <MoreActionsItem
              v-if="isDeletable(request)"
              data-testid="row-menu-delete"
              tone="destructive"
              @select="openModal(request, 'delete')"
            >
              {{ t('requests.rowMenu.delete') }}
            </MoreActionsItem>
          </MoreActionsMenu>
        </DataTableActions>
      </DataTableRow>
    </DataTable>
    </template>

    <!-- The bottom bar: always at the bottom of the screen (this view fills the scrolling content pane, and the
         bar sticks to its bottom edge), centred on the content. It holds the selection's bulk actions; after an
         action the same bar rolls over to say what happened, then drops away. -->
    <!-- The room for the bar is always kept, bar or not: otherwise the page gets shorter the moment the bar leaves,
         and a list scrolled to the bottom jumps. The room reaches the bottom edge of the screen and clips what goes
         past it, so the bar slides out of sight without making the page taller: a page that is taller for a moment
         gets a scrollbar for a moment, and the whole page twitches sideways. -->
    <div class="pointer-events-none sticky bottom-0 z-25 -mb-6 mt-auto flex h-25 justify-center overflow-hidden py-6">
      <Transition name="bar">
        <div
          v-if="selectedIds.size > 0 || notice || bulkInFlight"
          data-testid="bulk-action-bar"
          class="bar-size pointer-events-auto max-w-full overflow-hidden rounded-card bg-sidebar shadow-modal"
          :style="barWidth ? { width: `${barWidth}px` } : undefined"
        >
          <div ref="barContent" class="w-max" :style="barAvailableWidth ? { maxWidth: `${barAvailableWidth}px` } : undefined">
          <Transition name="roll" mode="out-in">
            <ActionNotice
              v-if="notice"
              key="notice"
              :text="notice.text"
              :ok="notice.ok"
              :action-label="notice.skipped.length ? t('requests.notice.viewRequests') : undefined"
              :dismiss-label="t('requests.notice.dismiss')"
              @action="viewSkippedReminders()"
              @dismiss="notice = null"
            />
            <div
              v-else
              key="selection"
              role="toolbar"
              :aria-label="t('requests.bulk.toolbar')"
              class="flex h-13 items-center gap-1.5 pl-4.5 pr-2.5"
            >
          <span
            data-testid="bulk-selection-count"
            class="mr-2 whitespace-nowrap text-meta font-medium text-sidebar-ink-active"
            >{{ t('requests.bulk.selected', { count: selectedIds.size, total: rows.length }) }}</span
          >
          <button
            type="button"
            data-testid="bulk-send-reminder"
            class="inline-flex h-9 cursor-pointer items-center gap-1.75 rounded-icon px-3.5 text-meta font-medium disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent text-sidebar-ink-active hover:bg-sidebar-raised"
            :disabled="bulkInFlight || !(bulkCounts.reminder || bulkReminderSkipped.length)"
            :title="!(bulkCounts.reminder || bulkReminderSkipped.length) ? t('requests.bulk.reminderIneligible') : undefined"
            :aria-describedby="!(bulkCounts.reminder || bulkReminderSkipped.length) ? 'bulk-send-reminder-hint' : undefined"
            @click="openBulkReminderModal"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
              <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
              <path d="M13.73 21a2 2 0 0 1-3.46 0" />
            </svg>
            {{ t('requests.bulk.sendReminder') }}
            <span v-if="bulkCounts.reminder < selectedRequests.length && (bulkCounts.reminder || bulkReminderSkipped.length)" class="text-sidebar-ink">({{ bulkCounts.reminder }})</span>
          </button>
          <span v-if="!(bulkCounts.reminder || bulkReminderSkipped.length)" id="bulk-send-reminder-hint" class="sr-only">{{
            t('requests.bulk.reminderIneligible')
          }}</span>
          <button
            type="button"
            data-testid="bulk-archive"
            class="inline-flex h-9 cursor-pointer items-center gap-1.75 rounded-icon px-3.5 text-meta font-medium disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent text-sidebar-ink-active hover:bg-sidebar-raised"
            :disabled="bulkInFlight || !bulkCounts.archive"
            :title="!bulkCounts.archive ? t('requests.bulk.archiveIneligible') : undefined"
            :aria-describedby="!bulkCounts.archive ? 'bulk-archive-hint' : undefined"
            @click="bulkArchive"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
              <path d="M21 8v13H3V8M1 3h22v5H1zM10 12h4" />
            </svg>
            {{ t('requests.bulk.archive') }}
            <span v-if="bulkCounts.archive > 0 && bulkCounts.archive < selectedRequests.length" class="text-sidebar-ink">({{ bulkCounts.archive }})</span>
          </button>
          <span v-if="!bulkCounts.archive" id="bulk-archive-hint" class="sr-only">{{
            t('requests.bulk.archiveIneligible')
          }}</span>
          <button
            type="button"
            data-testid="bulk-delete"
            class="inline-flex h-9 cursor-pointer items-center gap-1.75 rounded-icon px-3.5 text-meta font-medium disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent text-danger-on-dark hover:bg-danger-on-dark-soft"
            :disabled="bulkInFlight || !bulkCounts.delete"
            :title="!bulkCounts.delete ? t('requests.bulk.deleteIneligible') : undefined"
            :aria-describedby="!bulkCounts.delete ? 'bulk-delete-hint' : undefined"
            @click="openBulkDeleteModal"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
              <path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
            </svg>
            {{ t('requests.bulk.delete') }}
            <span v-if="bulkCounts.delete > 0 && bulkCounts.delete < selectedRequests.length" class="text-sidebar-ink">({{ bulkCounts.delete }})</span>
          </button>
          <span v-if="!bulkCounts.delete" id="bulk-delete-hint" class="sr-only">{{
            t('requests.bulk.deleteIneligible')
          }}</span>
          <div class="mx-0.5 h-5.5 w-px bg-sidebar-raised" aria-hidden="true"></div>
          <button
            type="button"
            data-testid="bulk-clear-selection"
            class="flex h-8.5 w-8.5 cursor-pointer items-center justify-center rounded-icon text-sidebar-ink hover:bg-sidebar-raised"
            :aria-label="t('requests.bulk.clearSelection')"
            :title="t('requests.bulk.clearSelection')"
            @click="clearSelection"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
            </div>
          </Transition>
          </div>
        </div>
      </Transition>
    </div>

    <!-- Archive/delete confirm — delete's is worded as irreversible
         (shared with details.modal.* so the wording matches the detail screen).
         PrimeVue Dialog owns the modal-dialog contract (focus trap, Escape,
         mask-click and focus restore); this component only toggles `visible`. -->
    <ConfirmModal
      v-model="noteText" :visible="!!modal" :action="modal?.decision ?? 'archive'"
      :title="modal ? t(`details.modal.${modal.decision}.title`) : ''"
      :description="modal ? t(`details.modal.${modal.decision}.text`, { name: modal.request.legalName }) : ''"
      :confirm-label="modal ? t(`details.modal.${modal.decision}.confirm`) : ''"
      :cancel-label="t('details.modal.cancel')"
      :note-label="showsNote ? t('details.modal.noteLabel') : undefined"
      :note-placeholder="t('details.modal.notePlaceholder')" :note-required="noteRequired"
      :disabled="confirmDisabled" test-id="row-action-modal"
      :test-ids="{ icon: 'row-modal-icon-well', note: 'row-modal-reason', cancel: 'row-modal-cancel', confirm: 'row-modal-confirm' }"
      @cancel="modal = null" @confirm="confirmModal"
    />

    <!-- Bulk Send reminder's confirm: how many get one, and by name which do not, because they have no email address. -->
    <Dialog
      :visible="bulkReminderModalOpen"
      modal
      dismissable-mask
      append-to="self"
      :draggable="false"
      :show-header="false"
      data-testid="bulk-reminder-modal"
      :pt="{ mask: { 'data-testid': 'bulk-reminder-modal-mask' } }"
      class="w-full max-w-modal rounded-modal p-8 shadow-modal"
      @update:visible="(value: boolean) => { if (!value) bulkReminderModalOpen = false }"
    >
      <div v-if="bulkReminderModalOpen">
        <h2 class="mb-2 text-modal-title font-bold tracking-title-soft">
          {{
            bulkCounts.reminder
              ? t('requests.bulk.reminderModalTitle', { count: bulkCounts.reminder }, bulkCounts.reminder)
              : t('requests.bulk.reminderModalNoneTitle')
          }}
        </h2>
        <div class="flex flex-col gap-4">
        <p v-if="bulkCounts.reminder" class="text-body leading-relaxed text-ink-secondary">
          {{ t('requests.bulk.reminderModalText') }}
        </p>
        <div
          v-if="bulkReminderSkipped.length"
          data-testid="bulk-reminder-skipped"
          class="rounded-control border border-status-rejected/30 bg-status-rejected-soft px-3.25 py-2.5 text-label text-status-rejected"
        >
          <p class="font-medium">{{ t('requests.bulk.reminderModalSkipped') }}</p>
          <ul class="mt-1 list-disc pl-4">
            <li v-for="request in bulkReminderSkipped.slice(0, SKIPPED_NAMES_SHOWN)" :key="request.id">{{ request.legalName }}</li>
            <li v-if="bulkReminderSkipped.length > SKIPPED_NAMES_SHOWN" class="list-none">
              {{
                t(
                  'requests.bulk.reminderModalMore',
                  { count: bulkReminderSkipped.length - SKIPPED_NAMES_SHOWN },
                  bulkReminderSkipped.length - SKIPPED_NAMES_SHOWN,
                )
              }}
            </li>
          </ul>
        </div>
        </div>
        <div class="mt-6 flex justify-start gap-2.5">
          <button
            data-testid="bulk-reminder-modal-cancel"
            class="h-(--control-h-md) cursor-pointer rounded-control border border-line-strong bg-white px-4.5 text-body font-medium"
            @click="bulkReminderModalOpen = false"
          >
            {{ bulkCounts.reminder ? t('details.modal.cancel') : t('requests.bulk.reminderModalClose') }}
          </button>
          <button
            v-if="bulkCounts.reminder"
            data-testid="bulk-reminder-modal-confirm"
            class="h-(--control-h-md) cursor-pointer rounded-control bg-accent px-5 text-body font-semibold text-white"
            @click="confirmBulkReminder"
          >
            {{ t('requests.bulk.reminderModalConfirm') }}
          </button>
          <button
            v-else
            data-testid="bulk-reminder-modal-view"
            class="h-(--control-h-md) cursor-pointer rounded-control bg-accent px-5 text-body font-semibold text-white"
            @click="viewBulkReminderSkipped"
          >
            {{ t('requests.notice.viewRequests') }}
          </button>
        </div>
      </div>
    </Dialog>

    <!-- COMP-417: bulk Delete's own confirm, worded as permanent — kept
         separate from bulk Archive, exactly like the single-row modal. -->
    <ConfirmModal
      :visible="bulkDeleteModalOpen" action="delete"
      :title="t('requests.bulk.deleteModalTitle', { count: selectedIds.size })"
      :description="t('requests.bulk.deleteModalText')"
      :confirm-label="t('requests.bulk.deleteModalConfirm')" :cancel-label="t('details.modal.cancel')"
      test-id="bulk-delete-modal"
      :test-ids="{ cancel: 'bulk-delete-modal-cancel', confirm: 'bulk-delete-modal-confirm' }"
      @cancel="bulkDeleteModalOpen = false" @confirm="confirmBulkDelete"
    />

    <StatusGuidePanel :open="guideOpen" @close="guideOpen = false" />
  </div>
</template>

<style scoped>
/* The bar slides up from below the screen, and drops back down when it goes. */
/* The bar narrows or widens to its new content: quick, and settling at the end. */
.bar-size {
  transition: width 0.26s cubic-bezier(0.2, 0.8, 0.2, 1);
}
/* In and out through the bottom of the screen. These come after .bar-size and keep its width transition: a rule
   that named only transform and opacity would replace it, or be replaced by it, and the bar would blink instead. */
.bar-enter-active {
  transition:
    transform 0.22s cubic-bezier(0.2, 0.8, 0.2, 1),
    opacity 0.22s,
    width 0.26s cubic-bezier(0.2, 0.8, 0.2, 1);
}
/* Out: it speeds up as it drops, and only fades at the very end, so you see it go down rather than fade. */
.bar-leave-active {
  transition:
    transform 0.28s cubic-bezier(0.5, 0, 0.75, 0),
    opacity 0.28s cubic-bezier(0.8, 0, 1, 1),
    width 0.26s cubic-bezier(0.2, 0.8, 0.2, 1);
}
.bar-enter-from,
.bar-leave-to {
  transform: translateY(160%);
  opacity: 0;
}

/* The selection rolls down and out, the notice rolls in from above. */
.roll-leave-active {
  transition:
    transform 0.2s cubic-bezier(0.4, 0, 0.2, 1),
    opacity 0.2s;
}
.roll-enter-active {
  transition:
    transform 0.28s cubic-bezier(0.2, 0.8, 0.2, 1),
    opacity 0.28s;
}
.roll-leave-to {
  transform: translateY(100%);
  opacity: 0;
}
.roll-enter-from {
  transform: translateY(-100%);
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  .bar-enter-active,
  .bar-leave-active,
  .roll-enter-active,
  .roll-leave-active,
  .bar-size {
    transition: none;
  }
}
</style>
