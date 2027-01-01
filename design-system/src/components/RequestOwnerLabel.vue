<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { RequestOwner } from '@/lib/requestFilters'

const props = defineProps<{ owner: RequestOwner }>()
const { t } = useI18n()
</script>

<template>
  <span
    data-testid="request-owner-label"
    :data-owner="props.owner"
    class="inline-flex items-center whitespace-nowrap rounded-icon px-2 py-0.5 text-note font-medium"
    :class="props.owner === 'admin' ? 'bg-accent-soft text-accent' : 'bg-owner-applicant-soft text-owner-applicant'"
  >
    {{ t(`requests.owner.${props.owner}`) }}
  </span>
</template>
