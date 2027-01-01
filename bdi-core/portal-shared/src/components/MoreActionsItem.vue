<script setup lang="ts">
import { computed, inject, ref } from 'vue'
import { RouterLink, type RouteLocationRaw } from 'vue-router'

import { HINTED_ITEM_DISPLAY, MORE_ACTIONS, MORE_ACTIONS_LOOKS, type MoreActionsContext } from './moreActionsMenu'

/**
 * One action in a {@link MoreActionsMenu}; the default slot is its label. Choosing it closes the
 * menu, refocuses the trigger and emits `select`; a `to` item also navigates. A disabled item does
 * none of that and leaves the menu open — a disabled `to` item renders as a disabled button, since
 * a link cannot be disabled. Its look follows the menu's variant.
 *
 * `tone` colours the label: `destructive` for an action that cannot be taken back (Delete,
 * Terminate), `caution` for one that pauses and can be undone (Suspend), `accent` for the one that
 * restores (Reactivate).
 */
const props = withDefaults(
  defineProps<{
    /** A second, quieter line under the label saying what the action does. */
    hint?: string
    tone?: 'neutral' | 'destructive' | 'caution' | 'accent'
    disabled?: boolean
    to?: RouteLocationRaw
  }>(),
  { hint: undefined, tone: 'neutral', disabled: false, to: undefined },
)

const emit = defineEmits<{ select: [] }>()

const menu = inject<MoreActionsContext>(MORE_ACTIONS, { variant: ref('header'), closeAndRefocus: () => {} })

const look = computed(() => MORE_ACTIONS_LOOKS[menu.variant.value])

const isLink = computed(() => props.to !== undefined && !props.disabled)

const display = computed(() => (props.hint ? HINTED_ITEM_DISPLAY : look.value.itemDisplay))

const typography = computed(() => {
  if (props.tone === 'destructive') return 'text-[13px] font-semibold text-status-rejected'
  if (props.tone === 'caution') return 'text-[13px] font-semibold text-caution'
  if (props.tone === 'accent') return 'text-[13px] font-semibold text-accent'
  return `text-[13px] ${look.value.neutralWeight} text-ink`
})

const hover = computed(() => {
  if (props.tone === 'destructive') return 'hover:bg-status-rejected-soft'
  if (props.tone === 'caution') return 'hover:bg-caution-soft'
  return 'hover:bg-canvas'
})

function choose() {
  if (props.disabled) return
  menu.closeAndRefocus()
  emit('select')
}
</script>

<template>
  <component
    :is="isLink ? RouterLink : 'button'"
    :to="isLink ? props.to : undefined"
    :type="isLink ? undefined : 'button'"
    :disabled="isLink ? undefined : props.disabled"
    role="menuitem"
    class="disabled:cursor-not-allowed disabled:opacity-[0.45]"
    :class="[display, look.item, typography, hover]"
    @click="choose"
  >
    <span><slot /></span>
    <span v-if="props.hint" class="text-[11.5px] font-normal text-ink-secondary">{{ props.hint }}</span>
  </component>
</template>
