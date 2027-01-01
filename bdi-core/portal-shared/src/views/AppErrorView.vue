<script setup lang="ts">
import { nextTick, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import AppVersions from '../components/AppVersions.vue'

type ErrorKind = 'error' | 'not-found' | 'invitation-ended' | 'invitation-expired' | 'user-invitation-ended' | 'no-access'

/**
 * The screen a visitor gets instead of a blank page: a navigation that could
 * not complete, a path that matches no route, or an invitation link that no longer works. A withdrawn link grants
 * nothing (only the inviter decides who signs); an expired one lets the invited person ask for a new link to the same
 * address. A colleague's invitation to a participant gets `user-invitation-ended` for every dead link (expired, revoked
 * or replaced by a newer one): only the participant admin sends a new one. A person whose access to a participant was deactivated gets `no-access`, naming the `participant` when it
 * is known, never why: the reason is for its participant admins. Both portals share it,
 * so the portal it names is the message key its route hands in as `brand`.
 */
const { kind, brand, participant, showLogout } = defineProps<{
  kind: ErrorKind
  brand: string
  participant?: string
  showLogout?: boolean
}>()

/** Keeps the route's vocabulary independent of the message bundle's. */
const COPY: Record<ErrorKind, string> = {
  error: 'appError.error',
  'not-found': 'appError.notFound',
  'invitation-ended': 'appError.invitationEnded',
  'invitation-expired': 'appError.invitationExpired',
  'user-invitation-ended': 'appError.userInvitationEnded',
  'no-access': 'appError.noAccess',
}

/** The no-access copy names the participant when the page knows it. */
const named = (part: 'title' | 'message') =>
  kind === 'no-access' && !participant ? `${COPY[kind]}.${part}NoName` : `${COPY[kind]}.${part}`

const { t } = useI18n()

/** Retrying a load that failed can work; retrying a path that does not exist cannot. */
function retry() {
  window.location.reload()
}

/**
 * MOCK DESIGN: asking for a new link. The link check knows which invitation it was and sends a new link to the same
 * address, ending the old one (backend ask); here the page only says it went.
 */
const linkSent = ref(false)
const message = ref<HTMLElement | null>(null)

/** The button goes once the link is sent, so focus moves to the message that says it went. */
async function sendNewLink() {
  linkSent.value = true
  await nextTick()
  message.value?.focus()
}
</script>

<template>
  <div class="relative flex min-h-screen items-center justify-center bg-canvas p-12">
    <div
      data-testid="app-error-card"
      :data-kind="kind"
      class="w-full max-w-[400px] rounded-[16px] border border-line bg-white px-[38px] py-[40px]"
    >
      <div class="mb-[26px] flex items-center gap-[10px]">
        <div class="h-[20px] w-[20px] rotate-45 rounded-[3px] bg-accent" aria-hidden="true"></div>
        <span class="text-[15px] font-semibold text-ink">{{ t(brand) }}</span>
      </div>
      <h1 class="mb-1 text-balance text-detail-title font-bold tracking-[-0.02em] text-ink">
        {{ t(named('title'), { participant }) }}
      </h1>
      <p
        ref="message"
        class="mb-[26px] text-[13px] text-ink-secondary focus:outline-none"
        data-testid="app-error-message"
        tabindex="-1"
        aria-live="polite"
      >
        {{ t(linkSent ? 'appError.invitationExpired.sent' : named('message'), { participant }) }}
      </p>
      <button
        v-if="kind === 'invitation-expired' && !linkSent"
        type="button"
        data-testid="app-error-new-link"
        class="mb-[10px] inline-flex h-[46px] w-full cursor-pointer items-center justify-center rounded-[9px] bg-accent text-body font-semibold text-white"
        @click="sendNewLink"
      >
        {{ t('appError.invitationExpired.newLink') }}
      </button>
      <button
        v-if="kind === 'error'"
        type="button"
        data-testid="app-error-retry"
        class="mb-[10px] inline-flex h-[46px] w-full cursor-pointer items-center justify-center rounded-[9px] border border-line-strong bg-white text-body font-semibold text-ink"
        @click="retry"
      >
        {{ t('appError.retry') }}
      </button>
      <a
        v-if="kind === 'invitation-expired'"
        href="/"
        data-testid="app-error-home"
        class="inline-flex h-[46px] w-full items-center justify-center rounded-[9px] border border-line-strong bg-white text-body font-semibold text-ink"
      >
        {{ t('appError.home') }}
      </a>
      <a
        v-else
        :href="showLogout ? '/logout' : '/'"
        :data-testid="showLogout ? 'app-error-logout' : 'app-error-home'"
        class="inline-flex h-[46px] w-full items-center justify-center rounded-[9px] bg-accent text-body font-semibold text-white"
      >
        {{ t(showLogout ? 'nav.logOut' : 'appError.home') }}
      </a>
    </div>
    <footer class="absolute inset-x-0 bottom-0 px-4 pb-4">
      <AppVersions class="justify-center" />
    </footer>
  </div>
</template>
