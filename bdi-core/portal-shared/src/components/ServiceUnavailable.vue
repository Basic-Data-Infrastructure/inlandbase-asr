<script setup lang="ts">
import { useI18n } from 'vue-i18n'

/**
 * The neutral full-screen state for a screen whose data could not be loaded
 * at all (2026-09-21 drops, error pattern A). It says the service is
 * unavailable without echoing a backend message, and offers Retry; the caller
 * owns what retrying means by handling `retry`. A failing action (Save,
 * Submit, Add, Archive) is pattern B and stays an inline message instead.
 */
const { t } = useI18n()

defineEmits<{ retry: [] }>()
</script>

<template>
  <div
    data-testid="service-unavailable"
    role="alert"
    class="my-10 flex max-w-[560px] flex-col rounded-card border border-line bg-white p-[30px]"
  >
    <div
      data-testid="service-unavailable-well"
      class="mb-[18px] flex h-12 w-12 shrink-0 items-center justify-center rounded-row bg-status-rejected-soft text-status-rejected"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        width="22"
        height="22"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
        <path d="M12 9v4M12 17h.01" />
      </svg>
    </div>
    <h1 class="mb-2 text-page-title font-semibold text-ink">{{ t('common.serviceUnavailable.title') }}</h1>
    <p class="mb-5 text-[14px] leading-[1.6] text-ink-secondary">{{ t('common.serviceUnavailable.body') }}</p>
    <button
      type="button"
      data-testid="service-unavailable-retry"
      class="flex h-[42px] cursor-pointer items-center justify-center self-start rounded-control bg-accent px-5 text-[13.5px] font-semibold text-white transition-opacity hover:opacity-90"
      @click="$emit('retry')"
    >
      {{ t('common.serviceUnavailable.retry') }}
    </button>
  </div>
</template>
