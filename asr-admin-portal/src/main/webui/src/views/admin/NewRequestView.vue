<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'

import SingleRequestPanel from '@/views/admin/SingleRequestPanel.vue'
import BulkUploadPanel from './BulkUploadPanel.vue'

/**
 * New request: single form and bulk upload as a tab pair of ONE screen
 * (COMP-432) — the tab lives in the `tab` query param on this one route, not
 * in a second route/page (that was COMP-237's shape; DELTA-2026086.md §8
 * calls for a single screen instead). `/admin/requests/new/bulk` stays as a
 * redirect so any existing deep link still lands here on the bulk tab.
 */
const { t } = useI18n()
const route = useRoute()
const router = useRouter()

const activeTab = computed<'single' | 'bulk'>(() => (route.query.tab === 'bulk' ? 'bulk' : 'single'))

function selectTab(tab: 'single' | 'bulk') {
  if (tab === activeTab.value) return
  router.replace({ path: '/admin/requests/new', query: tab === 'bulk' ? { tab: 'bulk' } : {} })
}

const tabClass = (active: boolean) =>
  [
    'border-b-2 px-[2px] py-[14px] text-[13.5px]',
    active ? 'border-accent font-bold text-accent' : 'border-transparent font-medium text-ink-secondary',
  ].join(' ')
</script>

<template>
  <div class="px-[40px] py-[36px]">
    <nav
      data-testid="new-request-breadcrumb"
      class="mb-[14px] flex items-center gap-[6px] text-[12.5px] text-ink-secondary"
      :aria-label="t('requests.title')"
    >
      <RouterLink to="/admin/requests">{{ t('requests.title') }}</RouterLink>
      <span aria-hidden="true">/</span>
      <span class="text-ink">{{ t('newRequest.title') }}</span>
    </nav>
    <div
      data-testid="new-request-head-card"
      class="mb-6 rounded-card border border-line bg-white px-6 py-[22px]"
    >
      <h1 class="text-[26px] font-bold tracking-[-0.02em]">{{ t('newRequest.title') }}</h1>
      <p class="mt-[4px] text-[14px] text-ink-secondary">{{ t('newRequest.lead') }}</p>
    </div>

    <div class="grid grid-cols-[1fr_300px] items-start gap-6">
      <div class="overflow-hidden rounded-card border border-line bg-white">
        <div class="flex gap-6 border-b border-line px-6" role="tablist">
          <button
            type="button"
            data-testid="tab-single"
            role="tab"
            :aria-selected="activeTab === 'single'"
            :class="tabClass(activeTab === 'single')"
            @click="selectTab('single')"
          >
            {{ t('newRequest.tabs.single') }}
          </button>
          <button
            type="button"
            data-testid="tab-bulk"
            role="tab"
            :aria-selected="activeTab === 'bulk'"
            :class="tabClass(activeTab === 'bulk')"
            @click="selectTab('bulk')"
          >
            {{ t('newRequest.tabs.bulk') }}
          </button>
        </div>

        <SingleRequestPanel v-if="activeTab === 'single'" />
        <BulkUploadPanel v-else />
      </div>

      <aside class="rounded-card border border-accent-soft bg-accent-soft p-[22px]">
        <div class="mb-3 flex items-center gap-2">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" class="stroke-accent" stroke-width="2" aria-hidden="true">
            <circle cx="12" cy="12" r="10" />
            <path d="M12 16v-4" stroke-linecap="round" />
            <circle cx="12" cy="8" r="1.25" class="fill-accent" stroke="none" />
          </svg>
          <span class="text-[13px] font-semibold text-accent">{{ t('newRequest.info.title') }}</span>
        </div>
        <template v-if="activeTab === 'single'">
          <p class="mb-3 text-[13px] leading-relaxed text-ink">{{ t('newRequest.info.p1') }}</p>
          <p class="text-[13px] leading-relaxed text-ink">
            {{ t('newRequest.info.p2') }}
            <button
              type="button"
              data-testid="info-bulk-link"
              class="font-semibold underline"
              @click="selectTab('bulk')"
            >
              {{ t('newRequest.info.bulkLink') }}
            </button>
            {{ t('newRequest.info.p2End') }}
          </p>
        </template>
        <template v-else>
          <p class="mb-3 text-[13px] leading-relaxed text-ink">{{ t('bulk.info.p1') }}</p>
          <p class="text-[13px] leading-relaxed text-ink">{{ t('bulk.info.p2') }}</p>
        </template>
      </aside>
    </div>
  </div>
</template>
