<script setup lang="ts">
import { onMounted, onUnmounted, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'

import AdminNav from '@/components/AdminNav.vue'
import AppVersions from '@/components/AppVersions.vue'
import ImportProgressPill from '@/components/ImportProgressPill.vue'
import { reauthenticateOnce } from '@/auth/sessionRecovery'
import { useAdminAccess } from '@/composables/useAdminAccess'
import { useSessionKeepAlive } from '@/composables/useSessionKeepAlive'
import { APP_ERROR_PATH } from '@/router/paths'
import { useAuthStore } from '@/stores/auth'

/**
 * The admin portal's signed-in frame: the side menu and the routed screen on
 * the light canvas.
 *
 * It resolves the caller's identity itself, AFTER it has painted, rather than
 * leaving that to a route guard. A guard is awaited before the
 * first navigation resolves, and on a fresh page load there is no screen to
 * keep up meanwhile, so an identity round-trip in a guard is a blank document
 * for as long as it takes. Here the menu paints at once and the canvas shows a
 * neutral signing-in state; the routed screen mounts only once the identity is
 * known, so no screen fires its first API call on a session that may not exist.
 * A caller with no session is sent back through the login once, from here.
 *
 * A caller signed in without association-admin gets the no-access card alone —
 * no menu, which would offer screens every one of whose calls is refused — with
 * sign-out as the only way on, to switch accounts.
 */
const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const auth = useAuthStore()

const access = useAdminAccess()

// The canvas scrolls, not the window, so the router cannot reset it: another page would open halfway down.
const canvas = useTemplateRef<HTMLElement>('canvas')
watch(
  () => route.path,
  () => {
    if (canvas.value) canvas.value.scrollTop = 0
  },
  { flush: 'post' },
)

onMounted(async () => {
  try {
    await auth.ensureLoaded()
  } catch (error) {
    console.error('Resolving the signed-in admin failed', error)
    await router.replace(APP_ERROR_PATH)
    return
  }
  if (auth.status === 'unauthenticated') reauthenticateOnce(route.fullPath)
})

// Mounted for the whole signed-in lifetime of the SPA, which makes it the one
// place to own the interaction-gated keep-alive.
const keepAlive = useSessionKeepAlive({ currentPath: () => route.fullPath })
onMounted(() => keepAlive.start())
onUnmounted(() => keepAlive.stop())
</script>

<template>
  <div
    v-if="access === 'no-access'"
    class="relative flex min-h-screen items-center justify-center bg-canvas p-12"
  >
    <div
      data-testid="forbidden-card"
      class="w-full max-w-[400px] rounded-modal border border-line bg-white px-[38px] py-[40px]"
    >
      <div class="mb-[26px] flex items-center gap-[10px]">
        <div class="h-[20px] w-[20px] rotate-45 rounded-mark bg-accent" aria-hidden="true"></div>
        <span class="text-[15px] font-semibold text-ink">{{ t('adminNav.title') }}</span>
      </div>
      <h1 class="mb-1 text-detail-title font-bold tracking-[-0.02em] text-ink">
        {{ t('forbidden.title') }}
      </h1>
      <p class="mb-[26px] text-[13px] text-ink-secondary">{{ t('forbidden.message') }}</p>
      <a
        href="/logout"
        data-testid="forbidden-logout"
        class="inline-flex h-[46px] w-full items-center justify-center rounded-control bg-accent text-body font-semibold text-white"
      >
        {{ t('forbidden.signOut') }}
      </a>
    </div>
    <footer class="absolute inset-x-0 bottom-0 px-4 pb-4">
      <AppVersions class="justify-center" />
    </footer>
  </div>
  <div v-else data-testid="app-shell" class="flex h-dvh overflow-hidden">
    <AdminNav />
    <main ref="canvas" class="relative flex min-w-0 flex-1 flex-col overflow-y-auto bg-canvas">
      <div v-if="access === 'admin'" class="min-w-0 flex-1">
        <RouterView />
      </div>
      <div v-else class="flex flex-1 items-center justify-center p-12">
        <p data-testid="signing-in" class="text-[13px] text-ink-secondary">
          {{ t('common.signingIn') }}
        </p>
      </div>
      <ImportProgressPill v-if="access === 'admin'" />
    </main>
  </div>
</template>
