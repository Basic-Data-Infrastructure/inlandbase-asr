<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import TermsAndConditionsTab from '@basic-data-infrastructure/admin-portal/views/admin/TermsAndConditionsTab.vue'

const { t } = useI18n()

type Tab = 'termsAndConditions'
const activeTab = ref<Tab>('termsAndConditions')

const tabs = computed<{ id: Tab; label: string }[]>(() => [
  { id: 'termsAndConditions', label: t('settings.tabs.termsAndConditions') },
])

/** The header's upload action opens the dialog the terms tab owns. */
const uploadOpen = ref(false)
</script>

<template>
  <div class="px-(--screen-padding) py-(--screen-padding-y)">
    <div class="flex items-start justify-between gap-6">
      <div>
        <h1 class="text-page-title font-bold tracking-title">{{ t('settings.title') }}</h1>
        <p class="mt-2 text-body-lg text-ink-secondary">{{ t('settings.lead') }}</p>
      </div>
      <button
        v-if="activeTab === 'termsAndConditions'"
        type="button"
        data-testid="terms-upload-open"
        class="h-(--control-h-md) shrink-0 cursor-pointer rounded-control bg-accent px-5 text-body font-semibold text-white"
        @click="uploadOpen = true"
      >
        {{ t('termsAndConditions.upload') }}
      </button>
    </div>

    <div class="mt-8 border-b border-line">
      <nav class="flex gap-8" :aria-label="t('settings.tabsLabel')">
        <button
          v-for="tab in tabs"
          :key="tab.id"
          @click="activeTab = tab.id"
          :class="[
            'border-b-2 pb-4 text-body font-semibold transition-colors',
            activeTab === tab.id
              ? 'border-accent text-ink-active'
              : 'border-transparent text-ink-muted hover:text-ink-secondary',
          ]"
          :aria-current="activeTab === tab.id ? 'page' : undefined"
        >
          {{ tab.label }}
        </button>
      </nav>
    </div>

    <div class="mt-8">
      <TermsAndConditionsTab v-if="activeTab === 'termsAndConditions'" v-model:upload-open="uploadOpen" />
    </div>
  </div>
</template>
