import { ref, type Ref } from 'vue'

/** The `localStorage` key holding the admin navigation rail's collapsed choice, per browser. */
export const NAV_COLLAPSED_STORAGE_KEY = 'asr-admin.nav-collapsed'

/**
 * Reads the stored choice. Only the exact string `'true'` reads as collapsed; anything else, including a
 * blocked store, is the default: expanded.
 */
function readStored(): boolean {
  try {
    return localStorage.getItem(NAV_COLLAPSED_STORAGE_KEY) === 'true'
  } catch {
    return false
  }
}

function writeStored(collapsed: boolean): void {
  try {
    localStorage.setItem(NAV_COLLAPSED_STORAGE_KEY, String(collapsed))
  } catch {
    // A blocked store costs the persistence only; the rail still collapses for this page view.
  }
}

/**
 * The admin navigation rail's collapsed state. Read from `localStorage` once, when the caller sets up, and
 * written on every toggle, so each browser keeps its own choice across reloads.
 */
export function useNavCollapsed(): { collapsed: Ref<boolean>; toggle: () => void } {
  const collapsed = ref(readStored())

  function toggle() {
    collapsed.value = !collapsed.value
    writeStored(collapsed.value)
  }

  return { collapsed, toggle }
}
