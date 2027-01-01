<script setup lang="ts">
import { onBeforeUnmount, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import Dialog from 'primevue/dialog'

import { STATUS_GUIDE_KEYS } from '@/lib/requestQueue'
import { MARKERS, REQUEST_OWNERS, isListStatus } from '@/lib/requestFilters'
import RequestMarkers from '@/components/RequestMarkers.vue'
import StatusChip from '@/components/StatusChip.vue'
import RequestOwnerLabel from '@/components/RequestOwnerLabel.vue'

/**
 * COMP-416 / DELTA-2026086 §2 & §7: the queue's Status guide, corrected against
 * the M1 prototype's own panel. That panel omitted `SENT BACK`, `Cancelled`
 * and `ARCHIVED` outright, and defined `WAITING` as a catch-all ("waiting on
 * the applicant — to activate their account, sign, or send more information").
 * The decision (§2, §7) is the opposite on both counts: every status is
 * listed, and `WAITING` names only the milestone-2 signatory wait — it is not
 * live yet (no persisted `WAITING` status exists today), so it is documented
 * here ahead of the backend, not read off `OnboardingStatus`.
 *
 * `STATUS_GUIDE_KEYS` (COMP-489) is derived from requestQueue.ts's single
 * status source of truth, not re-typed here.
 *
 * COMP-492 declared `aria-modal="true"` from the start but never implemented
 * the contract that declaration promises — focus move-in, a trap, Escape,
 * focus restore and an inert background. COMP-511 migrated the hand-rolled
 * implementation of that contract to PrimeVue's Dialog, which provides four
 * of the five for free (FocusTrap directive, closeOnEscape, and
 * saving/restoring `document.activeElement` around open/close). PrimeVue's
 * modal mask blocks pointer clicks on the background but leaves it reachable
 * to a screen reader or sequential (Shift+Tab out of the trap boundary)
 * focus, so the `#app` `inert` toggle below is still this component's own —
 * dropping it silently would be a real regression, not a trade-off.
 *
 * Decision: the mask is dismissable. This panel started with
 * `dismissable-mask="false"`, an unexplained divergence from every other
 * overlay in this stack (DocumentPreviewModal, the confirm dialogs, the
 * anchored popovers all close on an outside click) with no requirement on
 * record for the asymmetry — a pure info panel with no destructive action
 * and no in-progress input to lose has nothing an accidental outside click
 * would cost. Enabled here for consistency with the rest of the admin
 * portal's popup-dismissal contract; Escape and the explicit close button
 * keep working exactly as before.
 */
const { t } = useI18n()

const props = defineProps<{ open: boolean }>()

/**
 * The guide explains what the request list shows, row by row, each label as the list draws it: the statuses a row
 * can have (Approved is a participant and WAITING is not live, so neither shows in the list), who must act, and
 * its markers.
 */
const STATUSES = STATUS_GUIDE_KEYS.filter(isListStatus)

/** A drawer: it slides in from the right edge and back out to it, rather than PrimeVue's default zoom. */
const SLIDE = {
  enterFromClass: 'translate-x-full',
  enterActiveClass: 'transition-transform duration-300 ease-out motion-reduce:transition-none',
  leaveActiveClass: 'transition-transform duration-200 ease-in motion-reduce:transition-none',
  leaveToClass: 'translate-x-full',
}

const HEADING = 'mt-4.5 border-b border-line pb-2.5 font-mono text-note font-medium uppercase tracking-mono text-ink-muted'
const ROW = 'grid grid-cols-(--guide-row-cols) items-start gap-3.5 border-b border-line py-3'
const TEXT = 'text-meta leading-relaxed text-ink-secondary'
const emit = defineEmits<{ close: [] }>()

/** Dialog's only close path (X button, mask click, Escape) is `update:visible`, false. */
function onVisibleChange(value: boolean) {
  if (!value) emit('close')
}

/**
 * PrimeVue's own focus restore is tied to Dialog's `visible` prop actually
 * transitioning true -> false while the component stays mounted; it does not
 * run for a full unmount (e.g. a route change while the panel is still
 * open), the same gap the hand-rolled version's own `onBeforeUnmount`
 * plugged before COMP-511. Recording the opener here on open and restoring
 * it if unmounted while still open is the one piece of the old
 * modal-dialog-contract implementation PrimeVue's Dialog does not cover.
 */
let previouslyFocused: HTMLElement | null = null

/**
 * `#app` is the whole app root outside this panel's Teleport target
 * (index.html) — inerting it while the panel is open is what makes the
 * background actually unreachable, not merely unclickable.
 */
function appRoot(): HTMLElement | null {
  return document.getElementById('app')
}

watch(
  () => props.open,
  (open) => {
    if (open) {
      previouslyFocused = document.activeElement as HTMLElement | null
      appRoot()?.setAttribute('inert', '')
    } else {
      appRoot()?.removeAttribute('inert')
    }
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  appRoot()?.removeAttribute('inert')
  if (!props.open) return
  previouslyFocused?.focus()
  previouslyFocused = null
})
</script>

<template>
  <Dialog
    :visible="props.open"
    modal
    :draggable="false"
    dismissable-mask
    :show-header="false"
    data-testid="status-guide-panel"
    :aria-label="t('statusGuide.title')"
    class="fixed! inset-y-0 right-0 z-30 flex h-full max-h-full! w-full max-w-(--guide-w) flex-col rounded-none border-l border-line bg-white shadow-2xl"
    :pt="{
      mask: { 'data-testid': 'status-guide-overlay' },
      content: { class: 'flex min-h-0 flex-1 flex-col p-0' },
      transition: SLIDE,
    }"
    @update:visible="onVisibleChange"
  >
    <header class="flex shrink-0 items-center justify-between border-b border-line px-6 py-5">
      <h2 class="text-modal-title font-bold tracking-title">{{ t('statusGuide.title') }}</h2>
      <button
        type="button"
        autofocus
        data-testid="status-guide-close"
        :aria-label="t('statusGuide.close')"
        class="grid h-8.5 w-8.5 cursor-pointer place-items-center rounded-control bg-surface-muted text-ink-secondary hover:text-ink"
        @click="emit('close')"
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true">
          <path d="M18 6 6 18M6 6l12 12" />
        </svg>
      </button>
    </header>

    <div class="min-h-0 flex-1 overflow-y-auto px-6 pb-6 pt-2">
      <h3 :class="HEADING">{{ t('statusGuide.statusesHeading') }}</h3>
      <dl>
        <div v-for="key in STATUSES" :key="key" :class="ROW" :data-testid="`status-guide-entry-${key}`">
          <dt><StatusChip :status="key" /></dt>
          <dd :class="TEXT" :data-testid="`status-guide-description-${key}`">{{ t(`statusGuide.entries.${key}`) }}</dd>
        </div>
      </dl>

      <h3 :class="HEADING">{{ t('requests.filters.owner.label') }}</h3>
      <dl>
        <div v-for="owner in REQUEST_OWNERS" :key="owner" :class="ROW" :data-testid="`status-guide-owner-entry-${owner}`">
          <dt><RequestOwnerLabel :owner="owner" /></dt>
          <dd :class="TEXT">{{ t(`statusGuide.ownerEntries.${owner}`) }}</dd>
        </div>
      </dl>

      <h3 :class="HEADING">{{ t('requests.filters.markers.label') }}</h3>
      <dl>
        <div v-for="marker in MARKERS" :key="marker" :class="ROW" :data-testid="`status-guide-marker-entry-${marker}`">
          <dt class="flex items-center gap-2 text-meta text-ink">
            <RequestMarkers
              decorative
              :overdue="marker === 'overdue'"
              :is-new="marker === 'new'"
              :flagged-reason="marker === 'flagged' ? t('markers.flagged') : null"
            />
            {{ t(`markers.${marker}`) }}
          </dt>
          <dd :class="TEXT">{{ t(`statusGuide.markerEntries.${marker}`) }}</dd>
        </div>
      </dl>
    </div>
  </Dialog>
</template>
