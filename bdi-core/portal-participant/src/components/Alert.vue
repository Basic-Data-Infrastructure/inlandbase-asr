<script setup lang="ts">
/**
 * A small presentational error banner (COMP-981), replacing the raw
 * `text-status-rejected` paragraph / `alert()` calls this codebase used to
 * open failure states with. Deliberately dumb — no dismiss, no timeout, no
 * variant prop yet — so a caller controls visibility itself with `v-if`. The
 * `role="alert"` is the seam a test asserts against instead of a bespoke
 * data-testid; `testId` is available for a caller that needs one anyway
 * (COMP-987 reuses this component for the Add-system modal's create-failure
 * message).
 */
defineOptions({ name: 'AlertBanner' })

withDefaults(defineProps<{ message: string; testId?: string }>(), { testId: 'alert' })
</script>

<template>
  <div
    role="alert"
    :data-testid="testId"
    class="rounded-tile border border-status-rejected-soft bg-status-rejected-soft px-4 py-3 text-[13px] text-status-rejected"
  >
    {{ message }}
  </div>
</template>
