<script setup lang="ts">
import { computed, nextTick, provide, ref, toRef, useId } from 'vue'

import { useDismissable } from '../composables/useDismissable'
import { MORE_ACTIONS, MORE_ACTIONS_LOOKS, type MoreActionsVariant } from './moreActionsMenu'

/**
 * The portals' one "More actions" (⋮) overflow menu: a trigger and a panel of
 * {@link MoreActionsItem}s, passed in the default slot. It owns its own open state, dismissal
 * (outside click, Escape — {@link useDismissable}), menu semantics and keyboard handling, so a
 * screen only says which actions it offers.
 *
 * Keyboard, per the WAI-ARIA menu button pattern: opening moves focus to the first enabled item
 * (ArrowUp on the trigger: the last); ArrowUp/ArrowDown cycle the enabled items, Home/End jump to
 * either end; Escape closes and returns focus to the trigger; Tab closes and lets focus move on.
 *
 * Choosing an item closes the menu and refocuses the trigger before the item reports the choice.
 * Opening a second menu closes the first without any shared state: the dismissal composable's
 * capture-phase outside click runs before the second trigger's own handler.
 *
 * Placement: the panel opens below the trigger. When the viewport has no room for it there but
 * does above, it opens above instead, the same distance from the trigger (COMP-1791).
 *
 * `variant` keeps each screen's existing look; see {@link MoreActionsVariant}.
 */
const props = withDefaults(
  defineProps<{
    /** The trigger's accessible name; it shows only ⋮. */
    label: string
    variant?: MoreActionsVariant
    triggerTestid?: string
    menuTestid?: string
  }>(),
  { variant: 'header', triggerTestid: undefined, menuTestid: undefined },
)

const look = computed(() => MORE_ACTIONS_LOOKS[props.variant])

const open = ref(false)
/** Overrides the variant's downward `top` when the panel has to open upwards. */
const panelStyle = ref<Record<string, string> | undefined>(undefined)
const close = () => {
  open.value = false
  panelStyle.value = undefined
}
/** Trigger and panel together, so a click on either reads as "inside" to {@link useDismissable}. */
const rootRef = ref<HTMLElement | null>(null)
const triggerRef = ref<HTMLElement | null>(null)
const panelRef = ref<HTMLElement | null>(null)
useDismissable(open, close, { panelRef: rootRef })

function closeAndRefocus() {
  close()
  triggerRef.value?.focus()
}

provide(MORE_ACTIONS, { variant: toRef(props, 'variant'), closeAndRefocus })

function enabledItems(): HTMLElement[] {
  return Array.from(panelRef.value?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? [])
}

/**
 * Flips the panel above the trigger when it overflows the viewport's bottom and fits above. Keeps
 * the variant's gap between trigger and panel, measured from where the variant put the panel.
 */
function placePanel() {
  const panel = panelRef.value
  const trigger = triggerRef.value
  const anchor = panel?.offsetParent
  if (!panel || !trigger || !anchor) return
  const panelRect = panel.getBoundingClientRect()
  const triggerRect = trigger.getBoundingClientRect()
  const gap = panelRect.top - triggerRect.bottom
  if (panelRect.bottom <= window.innerHeight) return
  if (triggerRect.top - gap - panelRect.height < 0) return
  const anchorBottom = anchor.getBoundingClientRect().bottom
  panelStyle.value = { top: 'auto', bottom: `${anchorBottom - triggerRect.top + gap}px` }
}

async function openAndFocus(which: 'first' | 'last') {
  open.value = true
  await nextTick()
  placePanel()
  await nextTick()
  const items = enabledItems()
  items[which === 'first' ? 0 : items.length - 1]?.focus()
}

function toggle() {
  if (open.value) close()
  else void openAndFocus('first')
}

function onTriggerKeydown(event: KeyboardEvent) {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
  event.preventDefault()
  void openAndFocus(event.key === 'ArrowDown' ? 'first' : 'last')
}

function onPanelKeydown(event: KeyboardEvent) {
  const items = enabledItems()
  const current = items.indexOf(document.activeElement as HTMLElement)
  const focusAt = (index: number) => {
    event.preventDefault()
    items[(index + items.length) % items.length]?.focus()
  }
  switch (event.key) {
    case 'ArrowDown':
      return focusAt(current + 1)
    case 'ArrowUp':
      return focusAt(current - 1)
    case 'Home':
      return focusAt(0)
    case 'End':
      return focusAt(items.length - 1)
    case 'Escape':
      event.preventDefault()
      return closeAndRefocus()
    case 'Tab':
      return close()
  }
}

const menuId = useId()
</script>

<template>
  <div ref="rootRef" :class="look.root">
    <button
      ref="triggerRef"
      type="button"
      :data-testid="props.triggerTestid"
      :aria-label="props.label"
      aria-haspopup="menu"
      :aria-expanded="open"
      :aria-controls="open ? menuId : undefined"
      :class="look.trigger"
      @click="toggle"
      @keydown="onTriggerKeydown"
    >
      <svg
        v-if="props.variant === 'queue-row' || props.variant === 'user-row'"
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="currentColor"
        aria-hidden="true"
      >
        <circle cx="12" cy="5" r="1.6" />
        <circle cx="12" cy="12" r="1.6" />
        <circle cx="12" cy="19" r="1.6" />
      </svg>
      <template v-else>⋮</template>
    </button>
    <div
      v-if="open"
      :id="menuId"
      ref="panelRef"
      :data-testid="props.menuTestid"
      role="menu"
      :class="look.panel"
      :style="panelStyle"
      @keydown="onPanelKeydown"
    >
      <slot />
    </div>
  </div>
</template>
