<script setup lang="ts" generic="S">
import { computed, onMounted, onUnmounted, ref } from 'vue'

import { isPortalMessage, isToggleShortcut, navigation, writeScenario } from './bridge'
import {
  deriveSelection,
  pathOf,
  scenarioForPage,
  scenarioForPhase,
  type MockScenarios,
  type Scenario,
  type Selection,
} from './scenario'
import { appVersions } from '../lib/appVersions'

/**
 * The mock environment's toolbar: puts the portal below it into a named phase, page and state. Only the mock builds
 * render it; see `startMockToolbar`. It sits above the portal in the same window, so a browser's annotate mode can
 * reach the portal. Its picks are page loads, and the portal's full-height shells are given the window below it.
 */
const props = defineProps<{
  scenarios: MockScenarios<S>
  portal: 'admin' | 'participant'
  /** Where the other portal's mock dev server runs. */
  otherPortalUrl: string
}>()

/** On `<html>` while the docked toolbar shows; the stylesheet below gives the portal the window under it. */
const DOCKED_CLASS = 'mock-toolbar-docked'

const selection = ref<Selection>({})
const hidden = ref(false)
/** The design feedback layer's state, as the portal window last reported it (feedback/index.ts). */
const feedback = ref({ active: false, count: 0 })
const FEEDBACK_SOURCE = 'asr-design-feedback'

const phase = computed(() => props.scenarios.phases.find((candidate) => candidate.id === selection.value.phase))
const page = computed(() => phase.value?.pages.find((candidate) => candidate.id === selection.value.page))

const PORTALS = [
  { id: 'admin', label: 'Admin' },
  { id: 'participant', label: 'Participant' },
] as const

/**
 * A route path as a URL path: the portal's router works below Vite's base, which is '/' on the dev server and
 * /mock/<portal>/ in the hosted mock build (tools/design-preview).
 */
function withBase(path: string): string {
  return import.meta.env.BASE_URL.replace(/\/$/, '') + path
}

/** Seeds on the portal's next load. */
function apply(scenario: Scenario) {
  writeScenario(scenario)
  navigation.assign(withBase(pathOf(props.scenarios, scenario)))
}

function pickPhase(phaseId: string) {
  apply(scenarioForPhase(props.scenarios, phaseId))
}

function pickPage(event: Event) {
  if (!selection.value.phase) return
  apply(scenarioForPage(props.scenarios, selection.value.phase, (event.target as HTMLSelectElement).value))
}

function pickState(event: Event) {
  const { phase: phaseId, page: pageId } = selection.value
  if (!phaseId || !pageId) return
  apply({ phase: phaseId, page: pageId, state: (event.target as HTMLSelectElement).value })
}

function syncDocked() {
  document.documentElement.classList.toggle(DOCKED_CLASS, !hidden.value)
}

function toggleHidden() {
  hidden.value = !hidden.value
  syncDocked()
}

function toggleFeedback() {
  window.postMessage({ source: FEEDBACK_SOURCE, type: 'toggle' }, window.location.origin)
}

function onMessage(event: MessageEvent) {
  if (event.origin === window.location.origin && event.data?.source === FEEDBACK_SOURCE && event.data.type === 'state') {
    feedback.value = { active: !!event.data.active, count: Number(event.data.count) || 0 }
    return
  }
  if (!isPortalMessage<S>(event)) return
  if (event.data.type === 'toggle-toolbar') {
    toggleHidden()
    return
  }
  // The address is the portal's own: its router keeps it.
  selection.value = deriveSelection(props.scenarios, event.data.routeName, event.data.snapshot)
}

function onKeydown(event: KeyboardEvent) {
  if (isToggleShortcut(event)) toggleHidden()
}

onMounted(() => {
  syncDocked()
  window.addEventListener('message', onMessage)
  window.addEventListener('keydown', onKeydown)
})
onUnmounted(() => {
  document.documentElement.classList.remove(DOCKED_CLASS)
  window.removeEventListener('message', onMessage)
  window.removeEventListener('keydown', onKeydown)
})

const label = 'font-mono text-mono-eyebrow uppercase tracking-mono text-(--mock-ink)'
const select =
  'h-7.5 appearance-none rounded-control border border-(--mock-line) bg-(--mock-raised) pr-8 pl-3 text-meta ' +
  'text-(--mock-ink-active) ' +
  'disabled:text-(--mock-ink-dim) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'
const chevron =
  'pi pi-chevron-down pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-mono-chip text-(--mock-ink)'
const segment = 'flex overflow-hidden rounded-control border border-(--mock-line)'
const segmentButton =
  'grid h-7.5 min-w-7.5 place-items-center px-2 text-meta text-(--mock-ink) hover:text-(--mock-ink-active) ' +
  'aria-pressed:bg-(--mock-ink-active) aria-pressed:text-(--mock-bg) ' +
  'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent'
const feedbackButton =
  'flex h-7.5 shrink-0 items-center gap-2 rounded-control border border-(--mock-line) px-3 text-meta font-semibold ' +
  'text-(--mock-ink) hover:text-(--mock-ink-active) aria-pressed:bg-(--mock-ink-active) aria-pressed:text-(--mock-bg) ' +
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'
</script>

<template>
  <div class="mock-toolbar sticky top-0 z-30">
    <div
      v-show="!hidden"
      role="toolbar"
      aria-label="Mock controls"
      data-testid="mock-toolbar"
      class="flex h-11 shrink-0 items-center gap-5 overflow-x-auto border-b border-(--mock-line) bg-(--mock-bg) px-3"
    >
      <span class="shrink-0 rounded-control bg-(--mock-badge) px-1.5 font-mono text-mono-chip font-semibold uppercase tracking-mono text-(--mock-bg)">Mock</span>

      <div :class="segment" role="group" aria-label="Portal">
        <template v-for="candidate in PORTALS" :key="candidate.id">
          <button
            v-if="candidate.id === portal"
            type="button"
            :class="segmentButton"
            aria-pressed="true"
          >
            {{ candidate.label }}
          </button>
          <a v-else :href="otherPortalUrl" :class="segmentButton">{{ candidate.label }}</a>
        </template>
      </div>

      <div v-if="scenarios.phases.length > 1" class="flex shrink-0 items-center gap-2">
        <span :class="label" aria-hidden="true">Phase</span>
        <div :class="segment" role="group" aria-label="Phase">
          <button
            v-for="candidate in scenarios.phases"
            :key="candidate.id"
            type="button"
            :class="segmentButton"
            :title="candidate.label"
            :aria-label="candidate.label"
            :aria-pressed="candidate.id === selection.phase"
            :data-testid="`mock-phase-${candidate.id}`"
            @click="pickPhase(candidate.id)"
          >
            <i :class="['pi text-meta', candidate.icon]" aria-hidden="true" />
          </button>
        </div>
      </div>

      <label class="flex shrink-0 items-center gap-2">
        <span :class="label">Page</span>
        <span class="relative">
          <select
            :class="select"
            :value="selection.page ?? ''"
            :disabled="!phase"
            data-testid="mock-page"
            @change="pickPage"
          >
            <option v-if="!page" value="" disabled>Other screen</option>
            <option v-for="candidate in phase?.pages ?? []" :key="candidate.id" :value="candidate.id">
              {{ candidate.label }}
            </option>
          </select>
          <i :class="chevron" aria-hidden="true" />
        </span>
      </label>

      <label class="flex shrink-0 items-center gap-2">
        <span :class="label">State</span>
        <span class="relative">
          <select
            :class="select"
            :value="selection.state ?? ''"
            :disabled="!page"
            data-testid="mock-state"
            @change="pickState"
          >
            <option v-if="!selection.state" value="" disabled>{{ page ? 'Other state' : '—' }}</option>
            <option v-for="candidate in page?.states ?? []" :key="candidate.id" :value="candidate.id">
              {{ candidate.label }}
            </option>
          </select>
          <i :class="chevron" aria-hidden="true" />
        </span>
      </label>

      <div class="flex-1" />

      <div class="flex shrink-0 gap-4 text-note text-(--mock-ink)" data-testid="mock-versions">
        <span>Frontend {{ appVersions.frontend }}</span>
        <span>Backend {{ appVersions.backend }}</span>
      </div>

      <button
        type="button"
        :class="feedbackButton"
        :aria-pressed="feedback.active"
        data-testid="mock-feedback"
        title="Pin comments on the screen and save them as one file"
        @click="toggleFeedback"
      >
        <i class="pi pi-comment text-meta" aria-hidden="true" />
        Feedback
        <span v-if="feedback.count" class="font-mono tabular-nums">{{ feedback.count }}</span>
      </button>

    </div>

  </div>
</template>

<style>
/*
 * The toolbar's own palette: green, so it reads as a tool laid over the prototype, never as part of the portal's
 * navy chrome. Mock only, so no design token: this colour must not appear in a product screen.
 */
.mock-toolbar {
  --mock-bg: #0f3d2e;
  --mock-raised: #165240;
  --mock-line: #2f7a5f;
  --mock-ink: #b5e3cf;
  --mock-ink-dim: #5f9a82;
  --mock-ink-active: #ffffff;
  --mock-badge: #7ee2b0;
}

/*
 * Docked on desktop, the toolbar takes the top of the window, so the portal's full-height shells get the rest: what
 * a frame would give them. Mock only: this stylesheet ships with the toolbar, never with a portal's product bundle.
 */
html.mock-toolbar-docked {
  --mock-toolbar-h: calc(var(--spacing) * 11); /* the bar's h-11 */
}

html.mock-toolbar-docked :is(.h-dvh, .h-screen) {
  height: calc(100dvh - var(--mock-toolbar-h));
}

html.mock-toolbar-docked :is(.min-h-dvh, .min-h-screen) {
  min-height: calc(100dvh - var(--mock-toolbar-h));
}
</style>
