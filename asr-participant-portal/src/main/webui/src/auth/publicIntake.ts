import { onMounted, ref, type Ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { ANOTHER_REGISTRATION_QUERY } from '@basic-data-infrastructure/participant-portal/publicIntake'
import { resolveLandingForCurrentUser } from '@/auth/landing'
import { useAuthStore } from '@/stores/auth'

export { ANOTHER_REGISTRATION_QUERY }

/**
 * The anonymous intake surface's session check, for the intake VIEW to run.
 *
 * @remarks Deliberately not a router guard. A guard is awaited before the
 * navigation resolves, and the public landing is only ever reached by a fresh
 * page load — one with no current route to keep on screen — so a guard asking
 * `/api/me` first leaves the visitor on a blank document for the whole
 * round-trip. On a phone that measured near six seconds, paid by the anonymous
 * visitor who is the whole point of the page.
 *
 * Splitting it this way keeps the rule it enforces intact rather than weakening
 * it to "bounced shortly after seeing the form": the page paints at once, and
 * the form is withheld until the caller is known NOT to be signed in. A signed-in
 * caller is replaced away before it ever renders.
 *
 * @returns whether the intake form may render. An identity that cannot be
 * loaded at all resolves to `true`: a degraded identity endpoint must not take
 * the public registration surface down with it.
 */
export function usePublicIntakeSession(): { intakeAllowed: Ref<boolean> } {
  const intakeAllowed = ref(false)
  const router = useRouter()
  const route = useRoute()

  onMounted(async () => {
    const auth = useAuthStore()
    try {
      await auth.ensureLoaded()
      if (auth.status === 'authenticated' && route.query[ANOTHER_REGISTRATION_QUERY] !== '1') {
        await router.replace(await resolveLandingForCurrentUser())
        return
      }
    } catch (error) {
      console.error('Public intake session check failed; treating the caller as anonymous', error)
    }
    intakeAllowed.value = true
  })

  return { intakeAllowed }
}
