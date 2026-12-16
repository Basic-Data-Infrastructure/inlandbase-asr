<script setup lang="ts">
import { useI18n } from 'vue-i18n'

import { errorMessage } from '@/lib/errorTranslations'
import { useOnboardingRequestsStore } from '@/stores/onboardingRequests'

/**
 * Why the shared onboarding queue could not be fetched — every screen that
 * reads the queue store shows the same words instead of a silently empty list.
 */
const { t, te } = useI18n()
const requests = useOnboardingRequestsStore()
</script>

<template>
  <p
    v-if="requests.loadError"
    data-testid="load-error"
    role="alert"
    class="mb-4 rounded-control border border-status-rejected/30 bg-status-rejected-soft px-[13px] py-[10px] text-[12.5px] font-medium text-status-rejected"
  >
    {{ t('requests.loadFailed') }} {{ errorMessage(t, te, requests.loadError) }}
  </p>
</template>
