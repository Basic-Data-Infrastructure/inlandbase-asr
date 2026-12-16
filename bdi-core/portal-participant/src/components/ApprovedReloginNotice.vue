<script setup lang="ts">
import { useI18n } from 'vue-i18n'

import { approvalMissingFromSession } from '@/auth/membershipCatchUp'

/**
 * The notice for a caller whose request was approved but whose session still
 * names no organisation: signing out and in again is what brings it in. Signing
 * out first matters, because a login on a live session reuses it.
 */
const { t } = useI18n()
</script>

<template>
  <div v-if="approvalMissingFromSession" class="mx-auto max-w-full px-5 pt-6 desktop:max-w-content desktop:px-9">
    <div
      data-testid="approved-relogin"
      role="status"
      class="flex flex-wrap items-center justify-between gap-3 rounded-card border border-line bg-surface px-5 py-4"
    >
      <p class="text-sm text-ink">{{ t('applicant.approvedRelogin.body') }}</p>
      <a data-testid="approved-relogin-link" href="/logout" class="text-sm font-medium text-accent">
        {{ t('applicant.approvedRelogin.action') }}
      </a>
    </div>
  </div>
</template>
