<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'

/**
 * The small dark tooltip above an icon, one look for every icon in the admin lists. It shows while its parent, marked
 * `group/tip relative`, is hovered or has keyboard focus. A caller that shows it only in some layouts passes its own
 * `show` classes, so this component knows nothing about any one list.
 *
 * It sits centred over its icon and floats above the page (fixed to the window), so a card or column that cuts off its
 * own overflow never cuts off the tooltip. Inside a dialog it measures from the dialog instead, see `frameOrigin`.
 */
const props = withDefaults(
  defineProps<{
    show?: string
    /** A sentence rather than a word or two: as wide as its text, it wraps at a fixed maximum instead of running on one line. */
    wrap?: boolean
    /**
     * `left` sits beside its parent, vertically centred, instead of above it: for a row in a list, where a tooltip
     * above would cover the row before it.
     */
    side?: 'top' | 'left'
  }>(),
  {
    show: 'group-hover/tip:block group-focus-visible/tip:block',
    side: 'top',
  },
)

/** The gap between the tooltip and its icon (Tailwind's 1.5). */
const GAP = 6

const tip = ref<HTMLElement | null>(null)
const spot = ref<{ left: number; top: number } | null>(null)

/** The least room kept between the tooltip and the window's edge (Tailwind's 2). */
const EDGE = 8

/**
 * Where `fixed` really measures from. Normally the window, but an ancestor with a transform, filter or containment
 * (a PrimeVue dialog keeps a transform after its open animation) takes the window's place, and a tooltip placed in
 * window coordinates would land offset by that ancestor's own position.
 */
function frameOrigin(): { left: number; top: number } {
  for (let el = tip.value?.parentElement ?? null; el; el = el.parentElement) {
    const css = getComputedStyle(el)
    const frames =
      css.transform !== 'none' ||
      css.perspective !== 'none' ||
      css.filter !== 'none' ||
      css.backdropFilter !== 'none' ||
      /paint|layout|strict|content/.test(css.contain) ||
      /transform|perspective|filter/.test(css.willChange)
    if (frames) {
      const box = el.getBoundingClientRect()
      return { left: box.left + el.clientLeft - el.scrollLeft, top: box.top + el.clientTop - el.scrollTop }
    }
  }
  return { left: 0, top: 0 }
}

/**
 * Centred over the icon, measured from the window: it floats above every card, so no card's edge cuts it off. Near
 * the window's edge (an icon at the side of a phone screen) it shifts inwards so it stays whole on screen.
 */
function place() {
  const box = host?.getBoundingClientRect()
  if (!box) return
  const origin = frameOrigin()
  if (props.side === 'left') {
    spot.value = { left: box.left - GAP - origin.left, top: box.top + box.height / 2 - origin.top }
    return
  }
  const half = (tip.value?.offsetWidth ?? 0) / 2
  const centre = box.left + box.width / 2
  const left = half ? Math.min(Math.max(centre, EDGE + half), window.innerWidth - EDGE - half) : centre
  spot.value = { left: left - origin.left, top: box.top - GAP - origin.top }
}

/**
 * While shown, a scroll would leave it behind, so it follows; a list of many icons listens for one at a time. It is
 * placed again a frame later, once it shows and its width can be measured.
 */
function follow() {
  place()
  requestAnimationFrame(place)
  window.addEventListener('scroll', place, true)
}
function unfollow() {
  window.removeEventListener('scroll', place, true)
}

let host: HTMLElement | null = null
onMounted(() => {
  host = tip.value?.parentElement ?? null
  host?.addEventListener('mouseenter', follow)
  host?.addEventListener('focusin', follow)
  host?.addEventListener('mouseleave', unfollow)
  host?.addEventListener('focusout', unfollow)
})
onBeforeUnmount(() => {
  host?.removeEventListener('mouseenter', follow)
  host?.removeEventListener('focusin', follow)
  host?.removeEventListener('mouseleave', unfollow)
  host?.removeEventListener('focusout', unfollow)
  unfollow()
})
</script>

<template>
  <span
    ref="tip"
    role="tooltip"
    class="pointer-events-none fixed z-50 hidden rounded-icon bg-ink px-2 py-1 text-hint font-medium text-white"
    :class="[
      props.show,
      props.side === 'left' ? '-translate-x-full -translate-y-1/2' : '-translate-x-1/2 -translate-y-full',
      props.wrap ? 'w-max max-w-64 text-left whitespace-normal' : 'whitespace-nowrap',
    ]"
    :style="spot ? { left: `${spot.left}px`, top: `${spot.top}px` } : undefined"
    ><slot
  /></span>
</template>
