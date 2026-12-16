<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'

import AppTopbar from '@/components/AppTopbar.vue'
import ApprovedReloginNotice from '@/components/ApprovedReloginNotice.vue'
import { PARTICIPANT_LANDING } from '@/auth/landing'
import {
  catchUpApprovedMembership,
  leavesForParticipant,
} from '@basic-data-infrastructure/participant-portal/auth/membershipCatchUp.ts'
import HolderConfirmationModal from '@/components/HolderConfirmationModal.vue'
import CancelledToast from '@/components/CancelledToast.vue'
import HolderToast from '@/components/HolderToast.vue'
import AppToast from '@/components/Toast.vue'
import NoticeStack from '@/components/NoticeStack.vue'
import ParticipantSidebar from '@/components/ParticipantSidebar.vue'
import { reauthenticateOnce } from '@/auth/sessionRecovery'
import { useNavEntries } from '@/composables/useNavEntries'
import { useSessionKeepAlive } from '@/composables/useSessionKeepAlive'
import {
  awaitsSoleParticipant,
  soleParticipantRoute,
} from '@basic-data-infrastructure/participant-portal/participantBypass'
import { APP_ERROR_PATH } from '@/router/paths'
import { useAuthStore } from '@/stores/auth'
import { useMyRequestsStore } from '@/stores/myRequests'
import { useParticipantsStore } from '@/stores/participants'

/**
 * The one signed-in frame: a topbar, an optional participant sidebar and the
 * routed screen on the light canvas. Applicant and participant routes both land
 * here, because a person who is both a requestor and a participant should not
 * have to leave one space to reach the other.
 *
 * What the frame shows follows from {@link useNavEntries}. The topbar is for
 * every caller; the sidebar is rendered, not hidden, only for a caller who holds
 * an accepted organisation.
 *
 * The root test id still names the audience. The end-to-end drivers anchor on
 * `applicant-shell` / `participant-shell`, and each means the caller is in
 * that space.
 *
 * The frame resolves who the caller is after it has painted, rather than
 * leaving that to a route guard. A guard is awaited before the first navigation
 * resolves, and on a fresh page load there is nothing on screen meanwhile. The
 * topbar paints at once and the canvas shows a neutral signing-in state. The
 * routed screen mounts only once the identity is known, and, on a bare
 * participant screen, once the caller's one participant has been filled in. No
 * screen therefore fires its first API call on a session that may not exist. A
 * caller with no session is sent back through the login once, from here.
 */
const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const participants = useParticipantsStore()
const myRequests = useMyRequestsStore()
const nav = useNavEntries()

// The frame follows what the caller holds, loaded once the identity is known.
// Before that both calls could only be refused, and the requests store would
// latch that refusal. The catch-up loads both, and brings a participant
// approved since login into the session; the wizard is left alone, so nobody
// loses an application in progress.
watch(
  () => auth.status,
  async (status) => {
    if (status !== 'authenticated') return
    const caughtUp = await catchUpApprovedMembership()
    if (caughtUp && leavesForParticipant(router.currentRoute.value.name)) await router.replace(PARTICIPANT_LANDING)
  },
  { immediate: true },
)

/** A bare participant screen still waiting for the caller's sole participant id to be filled in. */
const awaitingParticipant = computed(
  () =>
    awaitsSoleParticipant(route) &&
    (participants.status === 'idle' ||
      participants.status === 'loading' ||
      participants.soleParticipantId !== undefined),
)
const ready = computed(() => auth.status === 'authenticated' && !awaitingParticipant.value)

onMounted(async () => {
  try {
    await auth.ensureLoaded()
  } catch (error) {
    console.error('Resolving the signed-in caller failed', error)
    await router.replace(APP_ERROR_PATH)
    return
  }
  if (auth.status === 'unauthenticated') reauthenticateOnce(route.fullPath)
})

// The single-participant bypass for a first page load; within the SPA the
// router guard applies it before the navigation lands here.
watch(
  () => [auth.status, route.fullPath] as const,
  async ([status]) => {
    if (status !== 'authenticated' || !awaitsSoleParticipant(route)) return
    await participants.ensureLoaded()
    const target = soleParticipantRoute(router.currentRoute.value, participants.soleParticipantId)
    if (target) await router.replace(target)
  },
  { immediate: true },
)

const shellTestId = computed(() => {
  if (route.meta.layout === 'applicant') return 'applicant-shell'
  if (route.meta.layout === 'participant') return 'participant-shell'
  return 'app-shell'
})

// Where focus lands when a focused pill closes and no other pill is open.
const mainEl = ref<HTMLElement>()

// This shell is mounted for the whole signed-in lifetime of the SPA, which
// makes it the one place to own the interaction-gated keep-alive: it starts
// the moment a caller lands here and stops if this frame is ever torn down.
const keepAlive = useSessionKeepAlive({ currentPath: () => route.fullPath })
onMounted(() => keepAlive.start())
onUnmounted(() => keepAlive.stop())
</script>

<template>
  <div :data-testid="shellTestId" class="flex h-dvh flex-col overflow-hidden">
    <AppTopbar :requests="nav.requests" :menu-entries="nav.sidebarEntries" />
    <div class="flex min-h-0 flex-1">
      <ParticipantSidebar v-if="nav.showSidebar" :entries="nav.sidebarEntries" />
      <main ref="mainEl" tabindex="-1" class="relative flex min-w-0 flex-1 flex-col overflow-y-auto bg-canvas outline-none">
        <div v-if="ready" class="min-w-0 flex-1">
          <ApprovedReloginNotice v-if="route.meta.layout === 'applicant'" />
          <RouterView />
        </div>
        <div v-else class="flex flex-1 items-center justify-center p-12">
          <p data-testid="signing-in" class="text-[13px] text-ink-secondary">
            {{ t('common.signingIn') }}
          </p>
        </div>
      </main>
    </div>
    <HolderConfirmationModal v-if="ready && myRequests.awaitingHolder.length" />
    <NoticeStack :page="mainEl">
      <HolderToast />
      <CancelledToast />
    </NoticeStack>
    <AppToast />
  </div>
</template>
