<script setup lang="ts">
import { useI18n } from 'vue-i18n'

/**
 * Grey placeholder blocks in the shape of Request details, shown while its data loads. `page`: the whole screen,
 * before the request itself has arrived. `steps`: only the three review steps, while the evaluation is still on its
 * way (on the real service that waits for a fresh register read, which can take seconds). `documents`: the rows of
 * the Documents card, which the page reads after that same register read. The blocks pulse, unless
 * the administrator asked for reduced motion.
 */
withDefaults(defineProps<{ part?: 'page' | 'steps' | 'documents' }>(), { part: 'page' })

const { t } = useI18n()

const BAR = 'block rounded-pill bg-line-soft'
</script>

<template>
  <div
    data-testid="request-details-skeleton"
    :data-part="part"
    role="status"
    :aria-label="t('details.loading')"
    class="motion-safe:animate-pulse"
  >
    <template v-if="part === 'page'">
      <!-- Header: name, register line, status. -->
      <div class="mt-3 mb-5.5 flex items-start justify-between gap-5 rounded-card border border-line bg-white px-6 py-5">
        <div class="flex flex-1 flex-col gap-3">
          <span :class="BAR" class="h-6 w-64"></span>
          <span :class="BAR" class="h-3.5 w-96 max-w-full"></span>
        </div>
        <span :class="BAR" class="h-8 w-32"></span>
      </div>
      <!-- Decision bar. -->
      <div class="mb-5.5 flex h-(--decision-bar-h) items-center justify-between rounded-card border border-line bg-white px-5">
        <span :class="BAR" class="h-10 w-56"></span>
        <span :class="BAR" class="h-10 w-48"></span>
      </div>
      <div class="@container">
        <div class="grid grid-cols-1 items-start gap-6 @4xl:grid-cols-(--review-skeleton-columns)">
          <div class="rounded-card border border-line bg-white p-5">
            <span :class="BAR" class="mb-4 h-4 w-28"></span>
            <div class="flex flex-col gap-3">
              <div v-for="n in 3" :key="n" class="flex flex-col gap-3 rounded-card bg-canvas p-5">
                <span :class="BAR" class="h-5 w-48"></span>
                <span :class="BAR" class="h-3.5 w-3/4"></span>
              </div>
            </div>
          </div>
          <div class="rounded-card border border-line bg-white p-5">
            <span :class="BAR" class="mb-4 h-4 w-28"></span>
            <div class="flex flex-col gap-3">
              <div v-for="n in 3" :key="n" class="flex items-center gap-3 rounded-card bg-canvas p-3">
                <span class="h-12 w-10 shrink-0 rounded-mark bg-line-soft"></span>
                <div class="flex flex-1 flex-col gap-2">
                  <span :class="BAR" class="h-4 w-40"></span>
                  <span :class="BAR" class="h-3 w-28"></span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </template>

    <!-- The Documents card's rows while they load. -->
    <div v-else-if="part === 'documents'" class="flex flex-col gap-3">
      <div v-for="n in 3" :key="n" class="flex items-center gap-3 rounded-card bg-canvas p-3">
        <span class="h-12 w-10 shrink-0 rounded-mark bg-line-soft"></span>
        <div class="flex flex-1 flex-col gap-2">
          <span :class="BAR" class="h-4 w-40"></span>
          <span :class="BAR" class="h-3 w-28"></span>
        </div>
      </div>
    </div>

    <!-- The review card while its evaluation loads: its title, then three step blocks. -->
    <div v-else class="rounded-card border border-line bg-white p-5">
      <span :class="BAR" class="mb-4 h-4 w-28"></span>
      <div class="flex flex-col gap-3">
        <div v-for="n in 3" :key="n" class="flex flex-col gap-3 rounded-card bg-canvas p-5">
          <div class="flex items-center gap-3">
            <span class="h-7 w-7 shrink-0 rounded-full bg-line-soft"></span>
            <span :class="BAR" class="h-5 w-48"></span>
          </div>
          <span :class="BAR" class="ml-10 h-3.5 w-3/4"></span>
          <span :class="BAR" class="ml-10 h-3.5 w-1/2"></span>
        </div>
      </div>
    </div>
  </div>
</template>
