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
import { VIEWS, VIEW_PARAM, currentView, findView, storeView, type ViewId } from './views'

/**
 * The mock environment's toolbar: puts the portal below it into a named phase, page and state, at a device width.
 * Only the dev server in mock mode renders it; see `startMockToolbar`.
 *
 * `framed` (a device width): the toolbar owns the window and loads the portal into an iframe sized to the device.
 * Docked (desktop): the toolbar sits above the portal in the same window, so a browser's annotate mode can reach the
 * portal. Its picks are page loads, and the portal's full-height shells are given the window below the toolbar.
 */
const props = defineProps<{
  scenarios: MockScenarios<S>
  portal: 'admin' | 'participant'
  /** Where the other portal's mock dev server runs. */
  otherPortalUrl: string
  framed: boolean
}>()

/** On `<html>` while the docked toolbar shows; the stylesheet below gives the portal the window under it. */
const DOCKED_CLASS = 'mock-toolbar-docked'

const frame = ref<HTMLIFrameElement>()
const selection = ref<Selection>({})
const view = ref<ViewId>(currentView())
const hidden = ref(false)

const phase = computed(() => props.scenarios.phases.find((candidate) => candidate.id === selection.value.phase))
const page = computed(() => phase.value?.pages.find((candidate) => candidate.id === selection.value.page))
const device = computed(() => findView(view.value).size)

const PORTALS = [
  { id: 'admin', label: 'Admin' },
  { id: 'participant', label: 'Participant' },
] as const

/** The portal's own URL: the toolbar's URL without the view parameter, which is the toolbar's alone. */
function portalUrl(): string {
  const url = new URL(window.location.href)
  url.searchParams.delete(VIEW_PARAM)
  return url.pathname + url.search + url.hash
}

function otherPortalHref(): string {
  const url = new URL(props.otherPortalUrl)
  url.searchParams.set(VIEW_PARAM, view.value)
  return url.href
}

/**
 * A route path as a URL path: the portal's router works below Vite's base, which is '/' on the dev server and
 * /mock/<portal>/ in the hosted mock build (tools/design-preview).
 */
function withBase(path: string): string {
  return import.meta.env.BASE_URL.replace(/\/$/, '') + path
}

/**
 * Seeds on the portal's next load: the frame's, or the whole page's when docked. Setting `src` reloads the frame even
 * when the path is the one it is on.
 */
function apply(scenario: Scenario) {
  writeScenario(scenario)
  const path = withBase(pathOf(props.scenarios, scenario))
  if (!props.framed) navigation.assign(path)
  else if (frame.value) frame.value.src = path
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

/** Between two device widths the frame just resizes; between desktop and a device width the page reloads. */
function pickView(viewId: ViewId) {
  storeView(viewId)
  if ((viewId !== 'desktop') === props.framed) {
    view.value = viewId
    return
  }
  const url = new URL(window.location.href)
  url.searchParams.delete(VIEW_PARAM)
  navigation.assign(url.href)
}

function syncDocked() {
  document.documentElement.classList.toggle(DOCKED_CLASS, !props.framed && !hidden.value)
}

function toggleHidden() {
  hidden.value = !hidden.value
  syncDocked()
}

function onMessage(event: MessageEvent) {
  if (!isPortalMessage<S>(event)) return
  if (event.data.type === 'toggle-toolbar') {
    toggleHidden()
    return
  }
  selection.value = deriveSelection(props.scenarios, event.data.routeName, event.data.snapshot)
  // Docked, the address is the portal's own and its router keeps it; rewriting it would drop the router's history state.
  if (props.framed) window.history.replaceState(null, '', withBase(event.data.path))
}

function onKeydown(event: KeyboardEvent) {
  if (isToggleShortcut(event)) toggleHidden()
}

onMounted(() => {
  if (frame.value) frame.value.src = portalUrl()
  syncDocked()
  window.addEventListener('message', onMessage)
  window.addEventListener('keydown', onKeydown)
})
onUnmounted(() => {
  document.documentElement.classList.remove(DOCKED_CLASS)
  window.removeEventListener('message', onMessage)
  window.removeEventListener('keydown', onKeydown)
})

const label = 'font-mono text-mono-eyebrow uppercase tracking-mono text-sidebar-ink'
const select =
  'h-7.5 appearance-none rounded-control border border-sidebar-ink-faint bg-sidebar-raised pr-8 pl-3 text-meta ' +
  'text-sidebar-ink-active ' +
  'disabled:text-sidebar-ink-dim focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'
const chevron =
  'pi pi-chevron-down pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-mono-chip text-sidebar-ink'
const segment = 'flex overflow-hidden rounded-control border border-sidebar-ink-faint'
const segmentButton =
  'grid h-7.5 min-w-7.5 place-items-center px-2 text-meta text-sidebar-ink hover:text-sidebar-ink-active ' +
  'aria-pressed:bg-sidebar-ink-active aria-pressed:text-sidebar ' +
  'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent'
</script>

<template>
  <div :class="framed ? 'flex h-dvh flex-col bg-sidebar-raised' : 'sticky top-0 z-30'">
    <div
      v-show="!hidden"
      role="toolbar"
      aria-label="Mock controls"
      data-testid="mock-toolbar"
      class="flex h-11 shrink-0 items-center gap-5 overflow-x-auto bg-sidebar px-3"
    >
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
          <a v-else :href="otherPortalHref()" :class="segmentButton">{{ candidate.label }}</a>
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

      <div :class="segment" role="group" aria-label="View">
        <button
          v-for="candidate in VIEWS"
          :key="candidate.id"
          type="button"
          :class="segmentButton"
          :title="candidate.label"
          :aria-label="candidate.label"
          :aria-pressed="candidate.id === view"
          :data-testid="`mock-view-${candidate.id}`"
          @click="pickView(candidate.id)"
        >
          <svg
            class="size-4"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
            aria-hidden="true"
          >
            <path v-for="d in candidate.icon" :key="d" :d="d" />
          </svg>
        </button>
      </div>
    </div>

    <div v-if="framed" class="flex min-h-0 flex-1 justify-center" :class="device ? 'items-start overflow-auto py-10' : ''">
      <iframe
        ref="frame"
        title="Portal"
        data-testid="mock-portal-frame"
        class="block shrink-0 border-0 bg-canvas"
        :class="device ? 'rounded-card shadow-modal' : 'size-full'"
        :style="device ? { width: `${device.width}px`, height: `min(${device.height}px, 100%)` } : undefined"
      />
    </div>
  </div>
</template>

<style>
/*
 * Docked on desktop, the toolbar takes the top of the window, so the portal's full-height shells get the rest: what
 * the frame gave them. Mock only: this stylesheet ships with the toolbar, never with a portal's product bundle.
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
