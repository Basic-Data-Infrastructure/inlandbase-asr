<script setup lang="ts">
import type { CheckResult } from '../data'

/**
 * The 18x18 marker in front of an acceptance criterion (design/admin-portal
 * 2026-08-31): green check when satisfied, red cross when failed, amber
 * exclamation when missing, and a filled #f1f2f5 chip carrying a `?` glyph for
 * anything still undecided (PENDING/AWAITING_JUDGEMENT/NOT_APPLICABLE).
 *
 * Every outcome renders a filled chip, so "undecided" is legible as its own
 * state rather than as an absent marker.
 */
defineProps<{ outcome: CheckResult['outcome'] }>()
</script>

<template>
  <span
    v-if="outcome === 'SATISFIED'"
    class="flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-status-approved-soft"
    aria-hidden="true"
  >
    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" class="stroke-status-approved" stroke-width="3">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  </span>
  <span
    v-else-if="outcome === 'FAILED'"
    class="flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-status-rejected-soft"
    aria-hidden="true"
  >
    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" class="stroke-status-rejected" stroke-width="3">
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  </span>
  <span
    v-else-if="outcome === 'MISSING'"
    class="flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-status-review-soft"
    aria-hidden="true"
  >
    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" class="stroke-status-review" stroke-width="3">
      <path d="M12 5v9" stroke-linecap="round" />
      <circle cx="12" cy="18" r="1.6" class="fill-status-review" stroke="none" />
    </svg>
  </span>
  <span
    v-else
    data-testid="check-outcome-undecided"
    class="flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-line-soft text-[11px] font-semibold text-ink-secondary"
    aria-hidden="true"
    >?</span
  >
</template>
