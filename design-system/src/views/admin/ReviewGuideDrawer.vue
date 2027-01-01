<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import ReviewGuide from './ReviewGuide.vue'
import { useDismissable } from '@/composables/useDismissable'

/**
 * "How the review works": a right-anchored, full-height 390px drawer over a dimmed scrim. It
 * renders {@link ReviewGuide} unchanged — only the surrounding chrome is this component's own.
 *
 * The reused status-pill popover (right next to each decision row) stays an anchored popover and
 * is NOT a drawer here: it is a per-row micro-explainer whose whole point is sitting beside the
 * row it explains, and a full-height drawer for that would cover the very row an admin is asking
 * about. Only this global, once-per-panel explainer renders as a drawer.
 *
 * Dismissal (scrim click, outside click, Escape) is the shared {@link useDismissable} contract
 * every popup in this admin portal uses, not a second listener.
 */
const props = defineProps<{
  open: boolean
  /**
   * The trigger button that opens this drawer, so a second click on it while the drawer is open
   * closes it rather than reopening it — the trigger sits outside the drawer's own panel, so
   * without naming it here that click would otherwise read as an ordinary outside click.
   */
  triggerEl?: HTMLElement | null
  /** Passed to {@link ReviewGuide}: the criteria this request's country evaluates. */
  criterionIds?: readonly string[]
}>()
const emit = defineEmits<{ close: [] }>()

const { t } = useI18n()

const panelRef = ref<HTMLElement | null>(null)
const isOpen = computed(() => props.open)
const triggerRef = computed(() => props.triggerEl ?? null)

useDismissable(isOpen, () => emit('close'), { panelRef, triggerRef })

/** Focus moves into the drawer on open and back to whatever opened it on close. */
let previouslyFocused: HTMLElement | null = null
watch(isOpen, async (open) => {
  if (open) {
    previouslyFocused = document.activeElement as HTMLElement | null
    await nextTick()
    panelRef.value?.focus()
  } else {
    previouslyFocused?.focus()
    previouslyFocused = null
  }
})
</script>

<template>
  <Teleport to="body">
    <Transition name="review-guide-drawer" :duration="{ enter: 220, leave: 220 }">
      <div v-if="open" class="fixed inset-0 z-50" data-testid="how-review-works-popup">
        <div
          data-testid="how-review-works-scrim"
          class="review-guide-drawer-scrim absolute inset-0"
          style="background-color: rgba(15, 16, 21, 0.4)"
          @click="emit('close')"
        ></div>
        <div
          ref="panelRef"
          tabindex="-1"
          role="dialog"
          aria-modal="true"
          :aria-label="t('details.howReviewWorks.title')"
          data-testid="review-guide-drawer"
          class="review-guide-drawer-panel absolute right-0 top-0 h-full w-[390px] overflow-y-auto bg-white p-5 shadow-lg outline-none"
        >
          <div class="mb-3 flex items-start justify-between">
            <h4 class="text-[14px] font-bold text-ink">{{ t('details.howReviewWorks.title') }}</h4>
            <button
              type="button"
              data-testid="how-review-works-close"
              class="flex h-5 w-5 cursor-pointer items-center justify-center rounded-full text-ink-secondary hover:bg-canvas hover:text-ink"
              :aria-label="t('details.howReviewWorks.close')"
              @click="emit('close')"
            >
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3">
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          </div>
          <ReviewGuide :criterion-ids="criterionIds" />
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
/*
 * The drawer panel slides in from the right (~0.22s) while the scrim fades in (~0.16s), and both
 * reverse on close. `<Transition>` only toggles enter/leave classes on the `v-if` root it wraps
 * (`how-review-works-popup`), so the two children's own transition/duration and start-state
 * (translateX / opacity) live here rather than as Tailwind utility classes on the elements
 * themselves, which would declare a duration for a property that never actually changes.
 *
 * The root itself (`how-review-works-popup`, a plain `fixed inset-0`) declares no `transition`
 * property of its own, so Vue's auto-detected leave duration — read off THAT element's computed
 * style — is 0 and the leave transition doesn't wait, even though the children below do animate.
 * The `:duration` binding on `<Transition>` above tells Vue the real duration explicitly instead
 * of asking it to infer one from a root that was never the animating element.
 */
.review-guide-drawer-scrim {
  transition: opacity 160ms ease-out;
}

.review-guide-drawer-panel {
  transition: transform 220ms ease-out;
}

.review-guide-drawer-enter-from .review-guide-drawer-scrim,
.review-guide-drawer-leave-to .review-guide-drawer-scrim {
  opacity: 0;
}

.review-guide-drawer-enter-from .review-guide-drawer-panel,
.review-guide-drawer-leave-to .review-guide-drawer-panel {
  transform: translateX(100%);
}
</style>
