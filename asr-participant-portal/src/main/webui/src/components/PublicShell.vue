<script setup lang="ts">
import { useI18n } from 'vue-i18n'

import LocaleSelector from '@/components/LocaleSelector.vue'

/**
 * Public frame for the landing and registration screens (D2, COMP-255):
 * a minimal brand header and the routed screen on the light canvas. No sidebar
 * and no account identity — these routes are anonymous.
 *
 * The header carries the language switcher (COMP-667), and it is the ONE home
 * for it on the public surface: the register view used to grow its own
 * localhost-gated button row, which meant the production visitor — the one most
 * likely to need another language — was the only one who could not switch.
 * A change here stays client-side; there is no account to persist it against.
 */
const { t } = useI18n()
</script>

<template>
  <div data-testid="public-shell" class="flex min-h-screen flex-col bg-canvas">
    <header class="flex items-center justify-between border-b border-line px-6 py-4">
      <div class="flex items-center gap-[9px]">
        <div class="h-[18px] w-[18px] rotate-45 rounded-mark bg-accent" aria-hidden="true"></div>
        <span class="text-[14px] font-semibold text-ink">{{ t('public.brand') }}</span>
      </div>
      <LocaleSelector />
    </header>
    <main class="flex min-w-0 flex-1 flex-col">
      <RouterView />
    </main>
  </div>
</template>
