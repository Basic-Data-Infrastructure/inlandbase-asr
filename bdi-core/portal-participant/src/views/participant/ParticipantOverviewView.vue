<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'

import InformationRequestNotice from '@/components/InformationRequestNotice.vue'
import ParticipantSuspendedBanner from '@/components/ParticipantSuspendedBanner.vue'
import { PARTICIPANT_STATUS_TONE } from '@/lib/participantStatusTone'
import { useParticipantsStore } from '@/stores/participants'

/**
 * The participant space's Landing screen (2026-09-21 design drop).
 * `/participant` (bare) renders this directly.
 *
 * A heading welcomes the caller back by organisation name, a lead says whether
 * the organisation is an active or a suspended participant, and two tiles link
 * to My organisation and My systems, the same routes the sidebar
 * ({@link ParticipantSidebar}) offers. The tiles stack below the `desktop:`
 * breakpoint and sit two-up from it (TDR-CORE-0048).
 *
 * The organisation is read from {@link useParticipantsStore}, the pinia-shared
 * store the shell loads and the org chip reads. Only the single-holding case
 * names one organisation; a caller holding several sees the welcome without a
 * name, as the chip shows none either, and the lead is left out: it states
 * a status, which only a single summary carrying one can supply.
 */
const { t } = useI18n()
const participants = useParticipantsStore()

// The shell loads the store too; ensureLoaded is idempotent, so this view loads what it reads
// without depending on being mounted under that shell.
onMounted(() => participants.ensureLoaded())

const summary = computed(() => participants.soleSummary)
const leadKey = computed(() => {
  const status = summary.value?.status
  return status ? PARTICIPANT_STATUS_TONE[status].leadKey : undefined
})

const tiles = [
  { key: 'profile', to: '/participant/profile', icon: 'M3 21h18M6 21V4a1 1 0 0 1 1-1h7a1 1 0 0 1 1 1v17M15 9h3a1 1 0 0 1 1 1v11M9 7h3M9 11h3M9 15h3' },
  { key: 'systems', to: '/participant/systems', icon: 'M2 6a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2zM2 15a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2zM6 8h.01M6 17h.01' },
] as const
</script>

<template>
  <div data-testid="participant-overview" class="px-3 py-5 desktop:px-7 desktop:py-7 wide:px-10 wide:py-8">
    <ParticipantSuspendedBanner :participant-id="participants.soleParticipantId" />
    <InformationRequestNotice :participant-id="participants.soleParticipantId" :country="summary?.countryCode ?? undefined" />
    <h1 class="text-page-title font-bold tracking-[-0.02em] text-ink">
      {{ summary ? t('participant.overview.title', { org: summary.legalName }) : t('participant.overview.titleAnonymous') }}
    </h1>
    <p
      v-if="leadKey"
      data-testid="participant-overview-lead"
      class="mt-2 max-w-[62ch] text-[13.5px] leading-relaxed text-ink-secondary"
    >
      {{ t(leadKey) }}
    </p>
    <div data-testid="participant-overview-tiles" class="mt-6 grid gap-[14px] desktop:grid-cols-2">
      <RouterLink
        v-for="tile in tiles"
        :key="tile.key"
        :to="tile.to"
        :data-testid="`participant-overview-tile-${tile.key}`"
        class="block rounded-card border border-line bg-white px-6 py-[22px] no-underline hover:border-line-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <span class="mb-[14px] flex h-[34px] w-[34px] items-center justify-center rounded-control bg-accent-soft">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="text-accent" aria-hidden="true">
            <path :d="tile.icon" />
          </svg>
        </span>
        <h2 class="mb-1 text-[15px] font-semibold text-ink">{{ t(`participant.overview.tiles.${tile.key}.title`) }}</h2>
        <p class="mb-3 text-[13px] leading-[1.55] text-ink-secondary">{{ t(`participant.overview.tiles.${tile.key}.body`) }}</p>
        <span class="text-[12.5px] font-semibold text-accent">{{ t(`participant.overview.tiles.${tile.key}.cta`) }} →</span>
      </RouterLink>
    </div>
  </div>
</template>
