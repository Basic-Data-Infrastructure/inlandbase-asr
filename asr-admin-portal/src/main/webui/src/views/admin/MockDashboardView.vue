<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'

import DataTable from '@/components/table/DataTable.vue'
import DataTableHeader from '@/components/table/DataTableHeader.vue'
import DataTableRow from '@/components/table/DataTableRow.vue'
import DataTableRowLink from '@/components/table/DataTableRowLink.vue'
import ConfirmModal from '@/components/ConfirmModal.vue'
import ControlButton from '@/components/ControlButton.vue'
import ControlIcon from '@/components/ControlIcon.vue'
import CountryFlag from '@/components/CountryFlag.vue'
import EmptyStateCard from '@/components/EmptyStateCard.vue'
import KpiCard from '@/components/filters/KpiCard.vue'
import LucideIcon from '@/components/icons/LucideIcon.vue'
import QueueLoadError from '@/components/QueueLoadError.vue'
import RequestMarkers from '@/components/RequestMarkers.vue'
import RequestReminderCell from '@/components/RequestReminderCell.vue'
import StatusChip from '@/components/StatusChip.vue'
import Toast from '@/components/Toast.vue'
import { useRequestReminder } from '@/composables/useRequestReminder'
import { useToasts } from '@/composables/useToasts'
import { onboardingDataSource, type AdminOnboardingRequest, type ParticipantListItem, type RecentActivity } from '@/data'
import { mockDashboardScenario, readMockTokenExchanges, type TokenPeriod } from '@/data/mock'
import { activityLabel } from '@/lib/activityPresentation'
import { assessmentStateKey } from '@/lib/assessmentChanges'
import { activityBucket, formatDate, formatTime } from '@/lib/format'
import { mockSignInsToday, recentActivityActor } from '@/lib/mockRegisterActivity'
import { primaryRequestIdentifier, reminderMatches, REMINDER_RECENT_DAYS, requestWaitingDays, requestWork } from '@/lib/requestFilters'
import { requestWaitingSince } from '@/lib/requestMarkers'
import { useActivityTime } from '@/lib/useActivityTime'
import { useOnboardingRequestsStore } from '@/stores/onboardingRequests'
import { useSettingsStore } from '@/stores/settings'

const { t, locale } = useI18n()
const router = useRouter()
const requests = useOnboardingRequestsStore()
const settings = useSettingsStore()
const reminder = useRequestReminder()
const { push: pushToast } = useToasts()
const activityTime = useActivityTime()

// Production needs daily token and user metrics plus a register activity endpoint.
const heldLoading = mockDashboardScenario() === 'loading'
const workLoading = computed(() => heldLoading || requests.firstLoadPending)
const figuresLoading = ref(true)
const tokensLoading = ref(true)
const activeParticipants = ref<number | null>(null)
const tokens = ref<number | null>(null)
const tokenError = ref(false)
const TOKEN_PERIODS: TokenPeriod[] = ['today', 'week', 'month']
const tokenPeriod = ref<TokenPeriod>('today')
const activeUsers = ref<number | null>(null)
const registerParticipants = ref<ParticipantListItem[]>([])
const recentActivity = ref<RecentActivity[]>([])
const activityLoading = ref(true)
const activityError = ref(false)
const RECENT_LIMIT = 3

async function loadTokens(retry = false) {
  tokensLoading.value = true
  tokenError.value = false
  try {
    tokens.value = await readMockTokenExchanges(retry, tokenPeriod.value)
  } catch {
    tokens.value = null
    tokenError.value = true
  } finally {
    tokensLoading.value = false
  }
}

function pickTokenPeriod(period: TokenPeriod) {
  if (period === tokenPeriod.value) return
  tokenPeriod.value = period
  void loadTokens()
}

async function loadActivity() {
  try {
    recentActivity.value = await onboardingDataSource.listRecentActivity(RECENT_LIMIT)
    activityError.value = false
  } catch {
    activityError.value = true
  } finally {
    activityLoading.value = false
  }
}

async function loadRegister() {
  const [participants, users] = await Promise.allSettled([
    onboardingDataSource.listAllParticipants(),
    mockSignInsToday(),
  ])
  if (participants.status === 'fulfilled') {
    registerParticipants.value = participants.value
    activeParticipants.value = participants.value.filter((participant) => participant.status === 'Active').length
  }
  if (users.status === 'fulfilled') activeUsers.value = users.value.length
  figuresLoading.value = false
}

onMounted(() => {
  if (heldLoading) return
  void requests.load()
  void settings.load()
  void loadRegister()
  void loadTokens()
  void loadActivity()
})

const openTasks = computed(() => requests.dashboardOpenTasks)
const waiting = computed(() => requests.dashboardWorkFacts.filter((facts) => requestWork(facts) === 'applicant'))

const oldestFirst = computed(() => [...openTasks.value]
  .sort((a, b) =>
    (requestWaitingSince(a.request) ?? '').localeCompare(requestWaitingSince(b.request) ?? '') ||
    (a.request.id ?? '').localeCompare(b.request.id ?? ''),
  )
  .slice(0, 5),
)

/** The reassessments nobody decided yet, the longest open first. */
const openReassessments = computed(() => registerParticipants.value
  .flatMap(({ openAssessment, ...participant }) => (openAssessment ? [{ participant, openAssessment }] : []))
  .sort((a, b) => a.openAssessment.startedAt.localeCompare(b.openAssessment.startedAt))
  .slice(0, 5),
)

const workCards = computed(() => [
  { id: 'admin', key: 'openTasks', dot: 'bg-status-review', rows: openTasks.value },
  { id: 'applicant', key: 'waiting', dot: 'bg-ink-muted', rows: waiting.value },
] as const)

const bucketLink = (bucket: { query: { work: string; reminder?: string; status?: string } }) =>
  router.resolve({ name: 'admin-requests', query: bucket.query }).fullPath

const buckets = computed(() => {
  const reminders = (['never', 'recent', 'older'] as const).map((choice) => ({
    id: choice,
    label: t(`requests.filters.reminder.${choice}`, { days: REMINDER_RECENT_DAYS }),
    count: waiting.value.filter((facts) => reminderMatches(facts, choice)).length,
    query: { work: 'applicant', reminder: choice },
    icon: 'pi-bell',
  }))
  const created = waiting.value.filter((facts) => facts.request.status === 'Created').length
  return created ? [...reminders, {
    id: 'created',
    label: t('dashboard.unconfirmed'),
    count: created,
    query: { work: 'applicant', status: 'Created' },
    icon: 'pi-user',
  }] : reminders
})

const metrics = computed(() => [
  { id: 'participants', value: activeParticipants.value, loading: figuresLoading.value, icon: 'pi-building', to: '/admin/participants' },
  { id: 'tokens', value: tokens.value, loading: tokensLoading.value, icon: 'pi-key' },
  { id: 'users', value: activeUsers.value, loading: figuresLoading.value, icon: 'pi-user', to: '/admin/activity' },
])

const pageDate = computed(() => new Intl.DateTimeFormat(locale.value, { dateStyle: 'full' }).format(new Date()))
const requestPath = (requestId: string | undefined) => `/admin/requests/${requestId}`
const waitingTime = (request: AdminOnboardingRequest) => {
  const days = requestWaitingDays(request, new Date())
  return days === null ? '–' : days === 0 ? t('time.today') :
    new Intl.NumberFormat(locale.value, { style: 'unit', unit: 'day', unitDisplay: 'long' }).format(days)
}

const reminderTarget = ref<AdminOnboardingRequest | null>(null)
const sendingReminder = ref(false)
function openReminder(request: AdminOnboardingRequest) {
  reminder.open(request, (target) => (reminderTarget.value = target), (message) => pushToast(message, 'error'))
}
async function sendReminder() {
  if (!reminderTarget.value || sendingReminder.value) return
  sendingReminder.value = true
  try {
    await reminder.send(reminderTarget.value, (message) => {
      pushToast(message)
      void loadActivity()
    }, (message) => pushToast(message, 'error'))
    reminderTarget.value = null
  } finally {
    sendingReminder.value = false
  }
}

const eventIcons: Record<string, { icon: string; tone: string }> = {
  approved: { icon: 'pi-check-circle', tone: 'bg-status-approved-soft text-status-approved' },
  'reminder-sent': { icon: 'pi-send', tone: 'bg-surface-muted text-ink-secondary' },
  'needs-review': { icon: 'pi-upload', tone: 'bg-accent-soft text-accent' },
  'sent-back': { icon: 'pi-undo', tone: 'bg-status-sentback-soft text-status-sentback' },
  declined: { icon: 'pi-times-circle', tone: 'bg-status-rejected-soft text-status-rejected' },
  created: { icon: 'pi-file', tone: 'bg-accent-soft text-accent' },
  flagged: { icon: 'pi-flag', tone: 'bg-status-review-soft text-status-review' },
  archived: { icon: 'pi-folder', tone: 'bg-surface-muted text-ink-secondary' },
}
const defaultEventIcon = { icon: 'pi-history', tone: 'bg-surface-muted text-ink-secondary' }
const recentRows = computed(() => recentActivity.value.map((event, index) => ({
  ...event,
  key: `${event.requestId}-${event.occurredAt}-${index}`,
  presentation: eventIcons[event.kind] ?? defaultEventIcon,
})))

const linkClass = 'inline-flex items-center gap-1.5 text-meta font-semibold text-accent hover:underline'
</script>

<template>
  <div class="@container/dashboard">
    <div class="px-10 py-9">
      <header class="mb-6 flex items-end justify-between gap-4">
        <div>
          <h1 class="text-page-title font-bold tracking-title">{{ t('dashboard.title') }}</h1>
          <p class="mt-1 text-lead text-ink-secondary">{{ t('dashboard.overview') }}</p>
        </div>
        <p class="font-mono text-mono-eyebrow font-medium uppercase tracking-mono-sm text-ink-muted">{{ pageDate }}</p>
      </header>

      <QueueLoadError />

      <div class="grid grid-cols-1 gap-4 @dashboard-split/dashboard:grid-cols-5">
        <section
          v-for="card in workCards"
          :key="card.id"
          class="@container/task flex min-w-0 flex-col rounded-card border border-line bg-white p-6"
          :class="card.id === 'admin' ? '@dashboard-split/dashboard:col-span-3' : '@dashboard-split/dashboard:col-span-2'"
          :aria-busy="workLoading"
          :aria-labelledby="`dashboard-${card.id}`"
        >
          <div class="flex items-center gap-2.5">
            <span class="size-2 shrink-0 rounded-full" :class="card.dot" aria-hidden="true"></span>
            <h2 :id="`dashboard-${card.id}`" class="min-w-0 text-panel-title font-semibold">{{ t(`dashboard.${card.key}`) }}</h2>
          </div>

          <div v-if="workLoading" class="mt-5 space-y-4" role="status">
            <span class="sr-only">{{ t('common.loading') }}</span>
            <div class="flex flex-wrap items-end justify-between gap-x-3 gap-y-1">
              <div class="h-11 w-16 rounded-control bg-line-soft motion-safe:animate-pulse" aria-hidden="true"></div>
              <span aria-disabled="true" class="ml-auto inline-flex items-center gap-1.5 text-meta font-semibold text-ink-muted">
                {{ t(`dashboard.${card.id}All`) }} <LucideIcon name="arrow-right" />
              </span>
            </div>
            <div class="h-3 w-3/5 rounded-control bg-line-soft motion-safe:animate-pulse" aria-hidden="true"></div>
            <div class="h-3 rounded-control bg-line-soft motion-safe:animate-pulse" aria-hidden="true"></div>
          </div>

          <template v-else-if="requests.loaded">
            <div class="mt-4 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <div class="flex flex-wrap items-baseline gap-x-2.5">
                <strong class="text-hero-title leading-tight font-semibold tracking-title tabular-nums">{{ card.rows.length }}</strong>
                <span class="text-body text-ink-secondary">{{ t(`dashboard.${card.id}Count`, card.rows.length) }}</span>
              </div>
              <RouterLink :to="{ name: 'admin-requests', query: { work: card.id } }" class="ml-auto" :class="linkClass">
                {{ t(`dashboard.${card.id}All`) }}
                <LucideIcon name="arrow-right" />
              </RouterLink>
            </div>

            <EmptyStateCard
              v-if="!card.rows.length"
              compact
              class="mt-2"
              :heading="t(`dashboard.${card.id}Empty`)"
              :body="t(`dashboard.${card.id}EmptyContext`)"
            >
              <template #icon><ControlIcon name="check" size="md" /></template>
            </EmptyStateCard>

            <template v-else>
              <div v-if="card.id === 'admin'" class="mt-4 @max-dashboard-table/task:overflow-x-auto">
                <DataTable
                  class="min-w-(--container-dashboard-table)"
                  :aria-label="t('dashboard.openTasks')"
                  grid="grid-cols-(--dashboard-task-cols)"
                  density="compact"
                >
                  <DataTableHeader>
                    <span role="columnheader">{{ t('requests.columns.organisation') }}</span>
                    <span role="columnheader">{{ t('requests.columns.markers') }}</span>
                    <span role="columnheader">{{ t('requests.columns.country') }}</span>
                    <span role="columnheader">{{ t('requests.columns.status') }}</span>
                    <span role="columnheader">{{ t('requests.columns.reminder') }}</span>
                    <span role="columnheader" class="text-right">{{ t('dashboard.waitColumn') }}</span>
                  </DataTableHeader>
                  <DataTableRow v-for="facts in oldestFirst" :key="facts.request.id ?? ''" data-testid="dashboard-task-row" openable>
                    <span role="cell" class="flex min-w-0 flex-col">
                      <DataTableRowLink :to="requestPath(facts.request.id)" wrap class="line-clamp-2" :title="facts.request.legalName ?? undefined">
                        {{ facts.request.legalName }}
                      </DataTableRowLink>
                      <span class="truncate text-note text-ink-muted">{{ primaryRequestIdentifier(facts.request) }}</span>
                    </span>
                    <span role="cell" class="relative z-10 flex items-center justify-self-start">
                      <RequestMarkers
                        :overdue="facts.overdue"
                        :overdue-threshold-days="settings.overdueThresholdDaysFor(facts.request.status)"
                        :flagged-reason="facts.request.flaggedReason"
                        :is-new="facts.isNew"
                      />
                    </span>
                    <span role="cell" class="flex items-center"><CountryFlag :code="facts.request.intakeCountry" /></span>
                    <span role="cell" class="whitespace-nowrap">
                      <StatusChip v-if="facts.request.status" :status="facts.request.status" />
                    </span>
                    <RequestReminderCell :request="facts.request" :reminder-days="facts.reminderDays" @remind="openReminder(facts.request)" />
                    <span role="cell" class="text-right font-mono text-mono-ref font-medium whitespace-nowrap text-ink-secondary">{{ waitingTime(facts.request) }}</span>
                  </DataTableRow>
                </DataTable>
              </div>
              <DataTable v-else class="mt-4" :aria-label="t('dashboard.waiting')" grid="grid-cols-(--dashboard-reminder-cols)" density="compact">
                <DataTableHeader>
                  <span role="columnheader">{{ t('requests.columns.reminder') }}</span>
                  <span role="columnheader" class="text-right">{{ t('dashboard.requestsColumn') }}</span>
                </DataTableHeader>
                <!-- min-h-15: the 60px of an open-tasks row (two lines), so both cards share one row rhythm -->
                <DataTableRow v-for="bucket in buckets" :key="bucket.id" openable class="min-h-15">
                  <span role="cell" class="min-w-0">
                    <DataTableRowLink :to="bucketLink(bucket)" class="inline-flex items-center gap-2">
                      <i :class="['pi', bucket.icon, bucket.id === 'older' && bucket.count ? 'text-status-review' : 'text-ink-muted']" aria-hidden="true" />
                      {{ bucket.label }}
                    </DataTableRowLink>
                  </span>
                  <span role="cell" class="flex items-center justify-end gap-2">
                    <span class="font-mono font-semibold tabular-nums" :class="{ 'text-status-review': bucket.id === 'older' && bucket.count }">{{ bucket.count }}</span>
                    <i class="pi pi-angle-right text-ink-muted" aria-hidden="true"></i>
                  </span>
                </DataTableRow>
              </DataTable>
            </template>

          </template>
        </section>
      </div>

      <section
        v-if="openReassessments.length"
        class="mt-4 rounded-card border border-line bg-white p-6"
        aria-labelledby="dashboard-reassessments"
        data-testid="dashboard-reassessments"
      >
        <div class="mb-3 flex items-center justify-between gap-3">
          <h2 id="dashboard-reassessments" class="text-panel-title font-semibold">{{ t('dashboard.reassessments') }}</h2>
          <RouterLink :to="{ name: 'admin-participants', query: { signal: 'openAssessment' } }" :class="linkClass">
            {{ t('dashboard.reassessmentsAll') }} <LucideIcon name="arrow-right" />
          </RouterLink>
        </div>
        <DataTable :aria-label="t('dashboard.reassessments')" grid="grid-cols-(--dashboard-reassessment-cols)" density="compact">
          <DataTableHeader>
            <span role="columnheader">{{ t('requests.columns.organisation') }}</span>
            <span role="columnheader">{{ t('requests.columns.country') }}</span>
            <span role="columnheader">{{ t('requests.columns.status') }}</span>
            <span role="columnheader" class="text-right">{{ t('dashboard.reassessmentStarted') }}</span>
          </DataTableHeader>
          <DataTableRow v-for="{ participant, openAssessment } in openReassessments" :key="openAssessment.id" openable>
            <span role="cell" class="min-w-0">
              <DataTableRowLink :to="`/admin/participants/${participant.participantId}/assessments/${openAssessment.id}`">
                {{ participant.legalName }}
              </DataTableRowLink>
            </span>
            <span role="cell" class="flex items-center"><CountryFlag :code="participant.countryCode" /></span>
            <span role="cell" class="whitespace-nowrap">
              <StatusChip tone="active" :label="t(assessmentStateKey(openAssessment.state, !!openAssessment.answered))" />
            </span>
            <time role="cell" :datetime="openAssessment.startedAt" class="text-right font-mono text-mono-ref whitespace-nowrap text-ink-secondary">
              {{ formatDate(openAssessment.startedAt, locale) }}
            </time>
          </DataTableRow>
        </DataTable>
      </section>

      <section class="mt-9" aria-labelledby="dashboard-register">
        <h2 id="dashboard-register" class="mb-3 text-panel-title font-semibold">{{ t('dashboard.register') }}</h2>
        <div class="grid grid-cols-1 gap-4 @dashboard-figures/dashboard:grid-cols-3">
          <KpiCard v-for="metric in metrics" :key="metric.id" display :loading="metric.loading" :value="metric.value" :aria-busy="metric.loading">
            <template #label>
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h3 class="flex items-center gap-2 text-meta font-medium text-ink-secondary">
                  <i :class="['pi shrink-0', metric.icon]" aria-hidden="true"></i>
                  {{ t(`dashboard.metric.${metric.id}.title`) }}
                </h3>
                <div
                  v-if="metric.id === 'tokens'"
                  role="group"
                  :aria-label="t('dashboard.metric.tokens.periodLabel')"
                  class="inline-flex rounded-control border border-line bg-canvas p-0.5"
                >
                  <button
                    v-for="period in TOKEN_PERIODS"
                    :key="period"
                    type="button"
                    :aria-pressed="tokenPeriod === period"
                    class="cursor-pointer rounded-control px-2 py-0.5 text-label font-medium"
                    :class="tokenPeriod === period ? 'bg-white text-ink ring-1 ring-line' : 'text-ink-muted hover:text-ink'"
                    @click="pickTokenPeriod(period)"
                  >
                    {{ t(`dashboard.metric.tokens.periods.${period}`) }}
                  </button>
                </div>
              </div>
            </template>
            <p class="text-label text-ink-muted">
              {{ metric.id === 'tokens' ? t(`dashboard.metric.tokens.periodContext.${tokenPeriod}`) : t(`dashboard.metric.${metric.id}.context`) }}
            </p>
            <RouterLink v-if="metric.to && !metric.loading" :to="metric.to" class="mt-1 self-start" :class="linkClass">
              {{ t(`dashboard.metric.${metric.id}.link`) }} <LucideIcon name="arrow-right" />
            </RouterLink>
            <span v-else-if="metric.to" aria-disabled="true" class="mt-1 inline-flex items-center gap-1.5 self-start text-meta font-semibold text-ink-muted">
              {{ t(`dashboard.metric.${metric.id}.link`) }} <LucideIcon name="arrow-right" />
            </span>
            <div v-if="metric.id === 'tokens' && tokenError" class="mt-1 flex flex-wrap items-center justify-between gap-2" role="alert">
              <span class="flex items-center gap-2 text-label text-status-rejected">
                <i class="pi pi-exclamation-circle" aria-hidden="true"></i>
                {{ t('dashboard.figureFailed') }}
              </span>
              <ControlButton @click="loadTokens(true)">{{ t('dashboard.retryFigure') }}</ControlButton>
            </div>
          </KpiCard>
        </div>
      </section>

      <div class="mt-9">
        <section class="rounded-card border border-line bg-white p-6" :aria-busy="activityLoading">
          <div class="mb-3 flex items-center justify-between gap-3">
            <h2 class="text-panel-title font-semibold">{{ t('dashboard.recentActivity') }}</h2>
            <RouterLink v-if="!activityLoading" to="/admin/activity" :class="linkClass">
              {{ t('dashboard.allActivity') }} <LucideIcon name="arrow-right" />
            </RouterLink>
            <span v-else aria-disabled="true" class="inline-flex items-center gap-1.5 text-meta font-semibold text-ink-muted">
              {{ t('dashboard.allActivity') }} <LucideIcon name="arrow-right" />
            </span>
          </div>
          <div v-if="activityLoading" class="space-y-3" aria-hidden="true">
            <div class="h-3 rounded-control bg-line-soft motion-safe:animate-pulse"></div>
            <div class="h-3 w-4/5 rounded-control bg-line-soft motion-safe:animate-pulse"></div>
          </div>
          <p v-else-if="activityError" class="text-meta text-ink-secondary">{{ t('dashboard.figureFailed') }}</p>
          <p v-else-if="!recentActivity.length" class="text-meta text-ink-secondary">{{ t('dashboard.noRecentActivity') }}</p>
          <DataTable v-else :aria-label="t('dashboard.recentActivity')" grid="grid-cols-(--dashboard-activity-cols)" density="compact">
            <DataTableHeader hidden>
              <span role="columnheader">{{ t('dashboard.activityEvent') }}</span>
              <span role="columnheader">{{ t('requests.columns.organisation') + ' · ' + t('dashboard.activityWho') }}</span>
              <span role="columnheader" class="text-right">{{ t('dashboard.activityTime') }}</span>
            </DataTableHeader>
            <DataTableRow v-for="event in recentRows" :key="event.key" openable>
              <span role="cell" class="grid size-8 place-items-center rounded-icon" :class="event.presentation.tone">
                <i :class="['pi', event.presentation.icon]" aria-hidden="true"></i>
              </span>
              <span role="cell" class="min-w-0">
                <DataTableRowLink :to="requestPath(event.requestId)" small wrap>
                  {{ event.legalName }} · {{ activityLabel(t, event) }}
                </DataTableRowLink>
                <span class="block text-label text-ink-muted">{{ recentActivityActor(t, event) }}</span>
              </span>
              <time role="cell" :datetime="event.occurredAt" class="text-right font-mono text-mono-ref text-ink-muted">
                {{ activityBucket(event.occurredAt, new Date()).kind === 'today' ? formatTime(event.occurredAt, locale) : activityTime(event.occurredAt) }}
              </time>
            </DataTableRow>
          </DataTable>
        </section>
      </div>

      <ConfirmModal
        :visible="!!reminderTarget"
        action="remind"
        focus-cancel
        :title="t('details.modal.remind.title')"
        :description="t('details.modal.remind.text', { name: reminderTarget?.legalName })"
        :confirm-label="t('details.modal.remind.confirm')"
        :cancel-label="t('details.modal.cancel')"
        :disabled="sendingReminder"
        @cancel="reminderTarget = null"
        @confirm="sendReminder"
      />
      <Toast />
    </div>
  </div>
</template>
