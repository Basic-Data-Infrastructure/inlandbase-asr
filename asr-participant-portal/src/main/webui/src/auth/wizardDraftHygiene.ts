import { watch } from 'vue'

import { useAuthStore } from '@/stores/auth'
import {
  WIZARD_DRAFT_SIGN_OUT_KEY,
  allowWizardDraftWrites,
  announceWizardDraftSignOut,
  clearAllWizardDrafts,
  pruneWizardDrafts,
  suspendWizardDraftWrites,
  wizardDraftUserKey,
} from '@/lib/wizardDraftStorage'

/** Where every sign-out control links (LogoutResource): a full-page navigation, never an SPA route. */
const LOGOUT_PATH = '/logout'

/**
 * Whether the click asks to navigate THIS page to the portal's logout. A modified or non-primary
 * click opens it elsewhere and this page lives on.
 */
function isSignOutHere(event: MouseEvent): boolean {
  if (event.button !== 0) return false
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return false
  const link = (event.target as Element | null)?.closest?.('a[href]')
  if (!(link instanceof HTMLAnchorElement)) return false
  if (link.target && link.target !== '_self') return false
  const url = new URL(link.href, window.location.href)
  return url.origin === window.location.origin && url.pathname === LOGOUT_PATH
}

/**
 * Keeps the wizard's unsaved answers (address and phone data) from outliving their user on the
 * device, by mechanism rather than per link:
 *
 * - any link to `/logout` the page renders, now or later, clears every entry on click and holds
 *   off the `pagehide` flush that would write the open wizard's answers back. The listener sits on
 *   the document in the capture phase, so a menu that stops the click's propagation still lets it
 *   through, and it reads the link's address, not its markup. It acts once the click has finished
 *   dispatching, so a handler that cancels the navigation leaves the answers and the mirror alone;
 * - the portal's other tabs hear the sign-out through the `storage` event and stop mirroring too,
 *   or a wizard open there would write its answers back;
 * - once the identity is known, every other user's entry, and every expired one, is removed, which
 *   covers whoever left by an expired session, a closed browser or a logout this page never saw.
 *
 * Call once, after pinia is installed.
 */
export function installWizardDraftHygiene(): () => void {
  const signOut = () => {
    suspendWizardDraftWrites()
    clearAllWizardDrafts()
  }
  const onClick = (event: Event) => {
    if (!(event instanceof MouseEvent) || !isSignOutHere(event)) return
    // Every handler has run once the dispatch is over; the navigation itself, and the pagehide
    // flush it brings, come later still.
    setTimeout(() => {
      if (event.defaultPrevented) return
      signOut()
      announceWizardDraftSignOut()
    })
  }
  const onStorage = (event: StorageEvent) => {
    if (event.key === WIZARD_DRAFT_SIGN_OUT_KEY && event.newValue !== null) signOut()
  }
  // A page restored from the back-forward cache after the sign-out navigation is in use again.
  const onPageShow = (event: PageTransitionEvent) => {
    if (event.persisted) allowWizardDraftWrites()
  }
  document.addEventListener('click', onClick, { capture: true })
  window.addEventListener('pageshow', onPageShow)
  window.addEventListener('storage', onStorage)

  const auth = useAuthStore()
  const stopWatch = watch(
    () => wizardDraftUserKey(auth.user),
    (userKey) => {
      if (userKey) pruneWizardDrafts(userKey)
    },
    { immediate: true },
  )

  return () => {
    document.removeEventListener('click', onClick, { capture: true })
    window.removeEventListener('pageshow', onPageShow)
    window.removeEventListener('storage', onStorage)
    stopWatch()
  }
}
