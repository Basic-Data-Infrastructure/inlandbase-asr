<script setup lang="ts">
import { onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'

import { resolvePostLoginDestination } from '@/auth/landing'
import { APP_ERROR_PATH } from '@/router/paths'

/**
 * The post-login dispatch route: it paints, THEN works out where the caller
 * belongs and replaces itself with that screen.
 *
 * @remarks The resolution deliberately runs here rather than in the route
 * guard. A guard is awaited before the navigation resolves, and this route is
 * only ever reached by a fresh page load — one with no current route to leave
 * on screen — so a guard doing the same work shows a blank document for as
 * long as the round-trips take. Mounted first, the visitor sees this screen
 * instead.
 *
 * A `null` destination means no identity came back and a full-page re-login is
 * already under way; this screen is exactly what should stay up until it lands.
 */
const { t } = useI18n()
const router = useRouter()

onMounted(async () => {
  try {
    const destination = await resolvePostLoginDestination()
    if (destination !== null) await router.replace(destination)
  } catch (error) {
    // Losing the dispatch leaves the visitor on a screen that never advances.
    // The terminal error card at least says so.
    console.error('Post-login dispatch failed', error)
    await router.replace(APP_ERROR_PATH)
  }
})
</script>

<template>
  <div class="flex min-h-screen items-center justify-center bg-canvas p-12">
    <p data-testid="signing-in" class="text-[13px] text-ink-secondary">
      {{ t('common.signingIn') }}
    </p>
  </div>
</template>
