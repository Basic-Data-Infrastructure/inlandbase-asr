import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'

import { fetchCurrentUser, updateLocale, type CurrentUser } from '../auth'
import { IdentityUnreachableError } from '../auth/identityUnreachable'
import { i18n, resolveLocale } from '../i18n'

/** How long ensureLoaded waits before asking again when /api/me got no response. */
export const IDENTITY_RETRY_DELAY_MS = 1500

/**
 * The identity check, asked a second time after a short delay when the first
 * got no response at all. A server failure, or a second silence, propagates.
 */
async function fetchCurrentUserWithRetry() {
  try {
    return await fetchCurrentUser()
  } catch (error) {
    if (!(error instanceof IdentityUnreachableError)) throw error
    await new Promise((resolve) => setTimeout(resolve, IDENTITY_RETRY_DELAY_MS))
    return await fetchCurrentUser()
  }
}

/** The role the backend grants a caller who has submitted an onboarding request of their own (ADR-00014). */
export const REQUESTOR_ROLE = 'requestor'

/**
 * Who is logged in, loaded once per SPA lifetime from the BFF (/api/me). The
 * router guard awaits ensureLoaded() before every /admin navigation; the nav
 * footer renders the same state reactively.
 */
export const useAuthStore = defineStore('auth', () => {
  const user = ref<CurrentUser | null>(null)
  const status = ref<'unknown' | 'authenticated' | 'unauthenticated'>('unknown')
  let isApplyingBackendLocale = false

  async function ensureLoaded() {
    if (status.value !== 'unknown') return
    const state = await fetchCurrentUserWithRetry()
    if (state === 'unauthenticated') {
      status.value = 'unauthenticated'
      return
    }
    user.value = state
    status.value = 'authenticated'
    // The recorded recovery attempt is deliberately NOT cleared here: /api/me
    // succeeding says nothing about the API calls that follow, and clearing it
    // would let a session the BFF accepts but asr-service rejects loop forever.
    // A later, unrelated expiry gets a fresh attempt once LOOP_WINDOW_MS has passed.

    // The identity is where the token-carried locale arrives, so this is where
    // the shared resolver's first arm gets its input (COMP-667). The resolver
    // itself decides what a given choice means — an unsupported one falls
    // through to the browser preference rather than being applied.
    //
    // An identity that carries NO choice is left alone deliberately: boot
    // already resolved a locale from the same resolver, and re-resolving here
    // would discard a language the visitor picked while the identity load was
    // still in flight.
    if (state.locale) {
      isApplyingBackendLocale = true
      try {
        const resolved = resolveLocale(state.locale)
        user.value.locale = resolved
        i18n.global.locale.value = resolved
      } finally {
        isApplyingBackendLocale = false
      }
    }
  }

  // Persist locale change to Keycloak if authenticated and changed from current user preference
  watch(
    () => i18n.global.locale.value,
    (newLocale) => {
      if (isApplyingBackendLocale) return
      if (status.value === 'authenticated' && newLocale !== user.value?.locale) {
        if (user.value) {
          user.value.locale = newLocale
        }
        updateLocale(newLocale).catch((err) => {
          console.error('Failed to sync locale to Keycloak:', err)
        })
      }
    },
    { flush: 'sync' },
  )

  const isRequestor = computed(() => user.value?.roles?.includes(REQUESTOR_ROLE) ?? false)

  return { user, status, ensureLoaded, isRequestor }
})
