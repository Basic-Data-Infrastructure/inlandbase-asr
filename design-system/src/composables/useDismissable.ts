import { onUnmounted, type Ref, watch } from 'vue'

/**
 * Optional anchors a dismissable popup can name so `useDismissable` knows what
 * counts as "inside": the popup's own panel, and the trigger that opened it.
 * Naming `triggerRef` is what lets a click on the trigger itself be read as
 * "close, without the same click reopening it a moment later" rather than as
 * an ordinary outside click.
 */
export interface DismissableAnchors {
  /** The popup's own rendered element; a click inside it never closes the popup. */
  panelRef?: Ref<HTMLElement | null | undefined>
  /** The element that opens the popup; a click on it while open closes the popup, once. */
  triggerRef?: Ref<HTMLElement | null | undefined>
}

/**
 * One shared dismissal contract for every anchored menu/popover in the admin
 * portal: closes `isOpen` on a document-level click outside both `panelRef`
 * and `triggerRef`, and on Escape. Opening the popup stays the caller's own
 * responsibility — this composable only ever closes it.
 *
 * Listens on `document` only while `isOpen` is true, and removes those
 * listeners the instant it flips false or the owning component unmounts, so
 * a closed popup costs nothing and no listener outlives its component.
 *
 * The click listener runs in the capture phase, ahead of a trigger's own
 * bubbling `@click` handler. That ordering is what lets opening a second
 * popup close a first one whose trigger sits outside the first popup's own
 * panel: this composable's capture-phase close runs before the second
 * trigger's own open handler, so the two never fight over the same tick.
 */
export function useDismissable(
  isOpen: Ref<boolean>,
  close: () => void,
  anchors: DismissableAnchors = {},
): void {
  function isInside(target: Node | null): boolean {
    if (!target) return false
    const panel = anchors.panelRef?.value
    const trigger = anchors.triggerRef?.value
    return Boolean(panel?.contains(target)) || Boolean(trigger?.contains(target))
  }

  function onClick(event: MouseEvent) {
    if (!isInside(event.target as Node | null)) close()
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape') close()
  }

  function addListeners() {
    document.addEventListener('click', onClick, true)
    document.addEventListener('keydown', onKeydown)
  }

  function removeListeners() {
    document.removeEventListener('click', onClick, true)
    document.removeEventListener('keydown', onKeydown)
  }

  watch(
    isOpen,
    (open) => {
      if (open) addListeners()
      else removeListeners()
    },
    { immediate: true },
  )

  onUnmounted(removeListeners)
}
