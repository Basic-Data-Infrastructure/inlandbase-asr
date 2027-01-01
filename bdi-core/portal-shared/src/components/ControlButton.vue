<script setup lang="ts">
import BusySpinner from './BusySpinner.vue'
import ControlIcon, { type ControlIconName } from './ControlIcon.vue'

/**
 * One control size family: colour expresses the action, size expresses its place on the page.
 *
 * A button or a link (`as="a"`, e.g. inside a `RouterLink custom`), styled the same either way. Hover and the
 * unavailable look both hang on `aria-disabled`, not on `:enabled`/`:disabled`, because those two only match form
 * controls: on a link they never apply.
 * - `disabled`: unavailable. A button gets the native `disabled`; a link is taken out of the tab order and its click
 *   is swallowed. Both get `aria-disabled="true"`.
 * - `aria-disabled="true"` passed by the caller, without `disabled`: looks unavailable but still takes the click, for
 *   a control that explains on click why it cannot act yet.
 * - `selected`: the chosen answer of a pair (accept or reject); it is not dimmed when also disabled.
 * - `busy`: what it started is still under way; a spinner takes the icon's place. It still takes the click (to open
 *   what is running), so a caller that must not be clicked twice passes `disabled` as well.
 */
const props = withDefaults(
  defineProps<{
    as?: 'button' | 'a'
    type?: 'button' | 'submit' | 'reset'
    variant?: 'primary' | 'secondary' | 'accept' | 'reject' | 'approve' | 'caution' | 'danger' | 'destructive'
    size?: 'sm' | 'md' | 'lg'
    icon?: ControlIconName
    selected?: boolean
    disabled?: boolean
    busy?: boolean
  }>(),
  { as: 'button', type: 'button', variant: 'secondary', size: 'sm' },
)
const sizes = {
  sm: 'h-8 px-3 text-label',
  md: 'min-h-10 px-4 py-2 text-body-sm',
  lg: 'h-10.5 px-4.5 text-body-sm',
}
const variants = {
  primary: 'bg-accent font-semibold text-white not-aria-disabled:hover:bg-accent-dark',
  secondary: 'border border-line-strong bg-white font-medium text-ink not-aria-disabled:hover:bg-canvas',
  accept:
    'border border-status-approved bg-status-approved-soft font-medium text-status-approved not-aria-disabled:hover:bg-status-approved/20',
  reject:
    'border border-line-strong bg-white font-medium text-status-rejected not-aria-disabled:hover:border-status-rejected not-aria-disabled:hover:bg-status-rejected-soft',
  approve: 'bg-status-approved font-semibold text-white not-aria-disabled:hover:brightness-95',
  destructive: 'bg-status-rejected font-semibold text-white not-aria-disabled:hover:brightness-95',
  /** Pauses something and can be undone (Suspend): yellow, as the caution item in a ⋮ menu. */
  caution: 'border border-caution bg-white font-semibold text-caution not-aria-disabled:hover:bg-caution-soft',
  danger:
    'border border-status-rejected bg-white font-semibold text-status-rejected not-aria-disabled:hover:bg-status-rejected-soft',
}

/** Runs before the caller's own click (e.g. a RouterLink's navigate), so a disabled link goes nowhere. */
function swallowWhenDisabled(event: MouseEvent) {
  if (!props.disabled) return
  event.preventDefault()
  event.stopImmediatePropagation()
}
</script>

<template>
  <component
    :is="as"
    :type="as === 'button' ? type : undefined"
    :disabled="as === 'button' ? disabled : undefined"
    :aria-disabled="disabled || undefined"
    :aria-busy="busy || undefined"
    :tabindex="as === 'a' && disabled ? -1 : undefined"
    class="inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-control"
    :class="[
      sizes[size],
      selected
        ? variant === 'accept'
          ? 'border border-status-approved bg-status-approved font-semibold text-white'
          : 'border border-status-rejected bg-status-rejected font-semibold text-white'
        : variants[variant],
      selected ? 'aria-disabled:cursor-default' : 'aria-disabled:cursor-not-allowed aria-disabled:opacity-50',
    ]"
    @click="swallowWhenDisabled"
  >
    <BusySpinner v-if="busy" data-testid="control-button-spinner" />
    <ControlIcon v-else-if="props.icon" :name="props.icon" />
    <slot />
  </component>
</template>
