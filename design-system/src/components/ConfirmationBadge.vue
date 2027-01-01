<script lang="ts">
export const confirmationActions = {
  approve: { tone: 'approved', path: 'M20 6 9 17l-5-5' },
  reactivate: { tone: 'approved', path: 'M20 6 9 17l-5-5' },
  reject: { tone: 'rejected', path: 'M18 6 6 18M6 6l12 12' },
  sendBack: { tone: 'review', path: 'M3 12a9 9 0 1 0 3-6.7M3 4v5h5' },
  changeRole: { tone: 'review', icon: 'shield-check' },
  passwordReset: { tone: 'review', icon: 'key' },
  archive: { tone: 'review', path: 'M3 3h18v5H3zM5 8v13h14V8M10 12h4' },
  delete: { tone: 'rejected', path: 'M3 6h18M8 6V4h8v2M5 6l1 15h12l1-15M10 10v7M14 10v7' },
  suspend: { tone: 'caution', path: 'M9 5v14M15 5v14' },
  terminate: { tone: 'rejected', path: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M5.6 5.6l12.8 12.8' },
  flag: { tone: 'review', path: 'M5 21V3h14l-3 5 3 5H5' },
  unflag: { tone: 'review', path: 'M5 21V3h14l-3 5 3 5H5' },
  remind: { tone: 'review', path: 'M3 5h18v14H3zM3 5l9 7 9-7' },
  note: { tone: 'review', icon: 'sticky-note' },
  invite: { tone: 'review', path: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M19 8v6M22 11h-6' },
} as const

export type ConfirmationAction = keyof typeof confirmationActions
</script>

<script setup lang="ts">
import { computed } from 'vue'
import LucideIcon from './icons/LucideIcon.vue'

const props = defineProps<{ action: ConfirmationAction }>()
const appearance = computed(() => confirmationActions[props.action])
const badge = {
  approved: 'bg-status-approved-soft text-status-approved',
  rejected: 'bg-status-rejected-soft text-status-rejected',
  review: 'bg-status-review-soft text-status-review',
  /** Pauses something and can be undone, as the button that opens it. */
  caution: 'bg-caution-soft text-caution',
}
</script>

<template>
  <div class="flex size-12 items-center justify-center rounded-full" :class="badge[appearance.tone]" aria-hidden="true">
    <LucideIcon v-if="'icon' in appearance" :name="appearance.icon" :size="22" />
    <svg v-else width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
      <path :d="appearance.path" />
    </svg>
  </div>
</template>
