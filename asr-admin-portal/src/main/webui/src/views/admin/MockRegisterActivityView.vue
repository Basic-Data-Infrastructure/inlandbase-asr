<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import DataTable from '@/components/table/DataTable.vue'
import DataTableHeader from '@/components/table/DataTableHeader.vue'
import DataTableRow from '@/components/table/DataTableRow.vue'
import DataTableRowLink from '@/components/table/DataTableRowLink.vue'
import EmptyStateCard from '@/components/EmptyStateCard.vue'
import LucideIcon from '@/components/icons/LucideIcon.vue'
import ServiceUnavailable from '@/components/ServiceUnavailable.vue'
import { onboardingDataSource, type RecentActivity } from '@/data'
import { activityLabel } from '@/lib/activityPresentation'
import { formatTime } from '@/lib/format'
import { mockSignInsToday, recentActivityActor } from '@/lib/mockRegisterActivity'
import { userDisplayName } from '@/lib/userPresentation'

/** Design-preview drill-down. Production needs the register activity route and audit/usage endpoint. */
interface ActivityRow {
  id: string
  time: string
  organisation: string
  actor?: string
  request?: RecentActivity
}

const { t, locale } = useI18n()
const rows = ref<ActivityRow[]>([])
const activeUsers = ref<number | null>(null)
const status = ref<'loading' | 'ready' | 'error'>('loading')

async function load() {
  status.value = 'loading'
  try {
    const now = new Date()
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate())
    const [events, users] = await Promise.all([
      onboardingDataSource.listRecentActivity(Infinity),
      mockSignInsToday(now),
    ])
    activeUsers.value = users.length
    const requestEvents = events.filter((event) => new Date(event.occurredAt) >= start)
      .map((event, index): ActivityRow => ({
        id: `request-${event.requestId}-${index}`,
        time: event.occurredAt,
        organisation: event.legalName,
        request: event,
      }))
    const signIns = users.map((user): ActivityRow => ({
      id: `user-${user.id}`,
      time: user.lastSignInAt,
      organisation: user.memberships.map((membership) => membership.participantName).filter(Boolean).join(', '),
      actor: userDisplayName(user),
    }))
    rows.value = [...requestEvents, ...signIns].sort((a, b) => b.time.localeCompare(a.time))
    status.value = 'ready'
  } catch {
    status.value = 'error'
  }
}

onMounted(load)
</script>

<template>
  <div class="px-10 py-9">
    <ServiceUnavailable v-if="status === 'error'" @retry="load" />
    <template v-else>
      <header class="mb-6">
        <RouterLink to="/admin" class="mb-3 inline-flex items-center gap-1.5 text-meta font-semibold text-accent hover:underline">
          <LucideIcon name="arrow-right" class="rotate-180" /> {{ t('dashboard.title') }}
        </RouterLink>
        <h1 id="activity-page-title" class="text-page-title font-bold tracking-title">{{ t('dashboard.activityToday') }}</h1>
        <p v-if="activeUsers !== null" class="mt-1 text-lead text-ink-secondary">
          {{ t('dashboard.activeUsersCount', { count: activeUsers }, activeUsers) }}
        </p>
      </header>
      <p v-if="status === 'loading'" role="status" class="text-meta text-ink-secondary">{{ t('dashboard.loadingActivity') }}</p>
      <EmptyStateCard v-else-if="!rows.length" :heading="t('dashboard.noActivityToday')" />
      <DataTable v-else aria-labelledby="activity-page-title" grid="grid-cols-(--register-activity-cols)">
        <DataTableHeader>
          <span role="columnheader">{{ t('dashboard.activityTime') }}</span>
          <span role="columnheader">{{ t('dashboard.activityEvent') }}</span>
          <span role="columnheader">{{ t('requests.columns.organisation') }}</span>
          <span role="columnheader">{{ t('dashboard.activityWho') }}</span>
        </DataTableHeader>
        <DataTableRow v-for="row in rows" :key="row.id" :openable="!!row.request">
          <time role="cell" :datetime="row.time" class="font-mono text-mono-ref text-ink-muted">{{ formatTime(row.time, locale) }}</time>
          <span role="cell" class="text-body-sm text-ink-secondary">{{ row.request ? activityLabel(t, row.request) : t('dashboard.signedIn') }}</span>
          <span role="cell" class="flex min-w-0 text-body-sm">
            <DataTableRowLink v-if="row.request" :to="`/admin/requests/${row.request.requestId}`" small>{{ row.organisation }}</DataTableRowLink>
            <template v-else>{{ row.organisation || '–' }}</template>
          </span>
          <span role="cell" class="min-w-0 text-body-sm text-ink-secondary">{{ row.request ? recentActivityActor(t, row.request) : row.actor }}</span>
        </DataTableRow>
      </DataTable>
    </template>
  </div>
</template>
