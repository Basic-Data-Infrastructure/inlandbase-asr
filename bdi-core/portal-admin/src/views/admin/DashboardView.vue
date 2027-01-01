<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import QueueLoadError from '@/components/QueueLoadError.vue'
import { useOnboardingRequestsStore } from '@/stores/onboardingRequests'
import { useSettingsStore } from '@/stores/settings'
import { useActivityTime } from '@/lib/useActivityTime'
import { activityDot, activityLabel } from '@/lib/activityPresentation'
import { requestsInTab } from '@/lib/requestQueue'
import { onboardingDataSource, type RecentActivity } from '@/data'

/**
 * Admin dashboard per the design export: open tasks (the Needs action tab,
 * COMP-431 — one shared definition with {@link requestsInTab}, never a
 * separate review count), recent activity read from the recorded-events feed
 * (never derived from a request's current status), and the primary actions.
 */
const { t } = useI18n()
const requests = useOnboardingRequestsStore()
const settings = useSettingsStore()
const activityTimeOf = useActivityTime()

const RECENT_ACTIVITY_LIMIT = 4
const recentActivity = ref<RecentActivity[]>([])
const recentActivityLoaded = ref(false)

onMounted(async () => {
  await requests.load()
  await settings.load()
  recentActivity.value = await onboardingDataSource.listRecentActivity(RECENT_ACTIVITY_LIMIT)
  recentActivityLoaded.value = true
})

const now = () => new Date()

/**
 * The Open tasks panel's contents (COMP-431): exactly the Needs action tab's
 * rows, from {@link requestsInTab} — the same shared definition
 * RequestsListView's tab counts read, so an overdue non-NeedsReview request
 * shows up here too, which a `needsReviewCount`-only panel would miss. The panel states tasks, a count or
 * "nothing to review" only once a full list read has completed; a failed read has loaded nothing, so the
 * error banner speaks instead.
 */
const openTasks = computed(() =>
  requests.loaded ? requestsInTab(requests.requests, 'needsAction', now(), settings.overdueThresholdDaysFor) : [],
)

/**
 * Grouped per the 2026-09-21 admin drop: the NeedsReview requests collapse into one row naming
 * how many need review (it opens the queue, where the same Needs action tab lists them); any other
 * request the tab promotes (an overdue one) keeps its own row.
 */
const needsReviewCount = computed(
  () => openTasks.value.filter((task) => task.status === 'NeedsReview').length,
)
/** The grouped row promises the Needs action tab, so the queue must not reopen on whatever tab it last showed. */
function showNeedsAction() {
  requests.activeTab = 'needsAction'
}
const otherTasks = computed(() => openTasks.value.filter((task) => task.status !== 'NeedsReview'))

const activityTime = (event: RecentActivity) => activityTimeOf(event.occurredAt)
</script>

<template>
  <div class="px-[40px] py-[36px]">
    <h1 class="text-[26px] font-bold tracking-[-0.02em]">{{ t('dashboard.title') }}</h1>
    <p class="mt-[4px] mb-[26px] text-[14px] text-ink-secondary">{{ t('dashboard.lead') }}</p>

    <QueueLoadError />

    <div class="grid grid-cols-[2fr_1fr] items-start gap-4">
      <div class="flex flex-col gap-4">
        <!-- Open tasks -->
        <section class="rounded-card border border-line bg-white px-6 py-[22px]">
          <div class="mb-4 flex items-center justify-between">
            <div class="flex items-center gap-[9px]">
              <span class="h-2 w-2 rounded-full bg-status-review" aria-hidden="true"></span>
              <h2 class="text-[15px] font-semibold">{{ t('dashboard.openTasks') }}</h2>
            </div>
            <span
              v-if="requests.loaded"
              data-testid="open-tasks-chip"
              class="rounded-pill bg-status-review-soft px-2 py-[2px] font-mono text-[10px] font-semibold uppercase text-status-review"
              >{{ t('dashboard.openTasksChip', { count: openTasks.length }) }}</span
            >
          </div>
          <div class="flex flex-col">
            <RouterLink
              v-if="needsReviewCount > 0"
              to="/admin/requests"
              data-testid="open-task-row"
              class="flex items-center gap-[14px] border-t border-line-soft py-[13px] first:border-t-0"
              @click="showNeedsAction"
            >
              <span
                class="flex h-8 w-8 shrink-0 items-center justify-center rounded-icon bg-status-review-soft"
                aria-hidden="true"
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" class="stroke-status-review" stroke-width="2">
                  <path d="M12 9v4" stroke-linecap="round" />
                  <circle cx="12" cy="17" r="1.25" class="fill-status-review" stroke="none" />
                  <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
                </svg>
              </span>
              <span class="flex-1">
                <span class="block text-[13.5px] font-semibold">{{
                  t('dashboard.needsReviewTask', { count: needsReviewCount }, needsReviewCount)
                }}</span>
                <span class="block text-[12.5px] text-ink-muted">{{
                  t('dashboard.needsReviewTaskHint')
                }}</span>
              </span>
              <span class="text-[12.5px] font-semibold text-accent">{{
                t('dashboard.reviewCta')
              }}</span>
            </RouterLink>
            <RouterLink
              v-for="task in otherTasks"
              :key="task.id"
              :to="`/admin/requests/${task.id}`"
              data-testid="open-task-row"
              class="flex items-center gap-[14px] border-t border-line-soft py-[13px] first:border-t-0"
            >
              <span
                class="flex h-8 w-8 shrink-0 items-center justify-center rounded-icon bg-status-review-soft"
                aria-hidden="true"
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" class="stroke-status-review" stroke-width="2">
                  <path d="M12 9v4" stroke-linecap="round" />
                  <circle cx="12" cy="17" r="1.25" class="fill-status-review" stroke="none" />
                  <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
                </svg>
              </span>
              <span class="flex-1">
                <span class="block text-[13.5px] font-semibold">{{ task.legalName }}</span>
                <span class="block text-[12.5px] text-ink-muted">{{
                  t('dashboard.needsReviewTaskHint')
                }}</span>
              </span>
              <span class="text-[12.5px] font-semibold text-accent">{{
                t('dashboard.reviewCta')
              }}</span>
            </RouterLink>
            <p v-if="requests.firstLoadPending" data-testid="open-tasks-loading" class="py-3 text-meta text-ink-muted">
              {{ t('dashboard.openTasksLoading') }}
            </p>
            <p v-else-if="requests.loaded && openTasks.length === 0" data-testid="open-tasks-empty" class="py-3 text-meta text-ink-muted">
              {{ t('dashboard.noOpenTasks') }}
            </p>
          </div>
        </section>

        <!-- Recent activity -->
        <section class="rounded-card border border-line bg-white px-6 py-[22px]">
          <h2 class="mb-[14px] text-[15px] font-semibold">{{ t('dashboard.recentActivity') }}</h2>
          <div class="flex flex-col">
            <RouterLink
              v-for="(event, index) in recentActivity"
              :key="`${event.requestId}-${event.occurredAt}-${index}`"
              :to="`/admin/requests/${event.requestId}`"
              data-testid="activity-row"
              class="flex items-center gap-3 border-b border-line-soft py-[11px] last:border-b-0"
            >
              <span
                class="h-2 w-2 shrink-0 rounded-full"
                :class="activityDot(event)"
                aria-hidden="true"
              ></span>
              <span class="text-[13.5px] font-medium">{{ event.legalName }}</span>
              <span class="text-[13px] text-ink-secondary">{{ activityLabel(t, event) }}</span>
              <span class="ml-auto font-mono text-[11px] text-ink-faint">{{
                activityTime(event)
              }}</span>
            </RouterLink>
            <p
              v-if="recentActivityLoaded && recentActivity.length === 0"
              data-testid="recent-activity-empty"
              class="py-[11px] text-[13px] text-ink-muted"
            >
              {{ t('dashboard.noRecentActivity') }}
            </p>
          </div>
        </section>
      </div>

      <!-- Actions -->
      <section class="rounded-card border border-line bg-white px-6 py-[22px]">
        <h2 class="mb-[14px] text-[15px] font-semibold">{{ t('dashboard.actions') }}</h2>
        <RouterLink
          to="/admin/requests/new"
          data-testid="action-new-request"
          class="flex w-full items-center gap-[11px] rounded-tile bg-accent px-[15px] py-[13px] text-white"
        >
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true">
            <path d="M12 5v14M5 12h14" />
          </svg>
          <span class="text-[13.5px] font-semibold">{{ t('dashboard.newRequest') }}</span>
        </RouterLink>
        <div class="mt-[10px] flex flex-col gap-[10px]" aria-hidden="true">
          <div
            v-for="n in 3"
            :key="n"
            class="flex animate-pulse items-center gap-[11px] rounded-tile border border-line-soft bg-canvas px-[15px] py-[13px]"
          >
            <!-- The 11px bar's rounded-[5px] is an intentional exception to the semantic
                 radius scale: a decorative loading-skeleton bar (animate-pulse) with no real
                 control behind it, rounded in proportion to its own height rather than to a
                 semantic role. -->
            <span class="h-[17px] w-[17px] rounded-mark bg-line-soft"></span>
            <span class="h-[11px] w-1/2 rounded-[5px] bg-line-soft"></span>
          </div>
        </div>
      </section>
    </div>
  </div>
</template>
