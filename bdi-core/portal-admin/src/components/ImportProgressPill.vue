<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'

import ImportRowErrors from '@/components/ImportRowErrors.vue'
import ImportStateIcon from '@/components/ImportStateIcon.vue'
import { useImportTask } from '@/composables/useImportTask'
import { rejectedRowsOf } from '@/lib/bulkImportOutcome'
import { importTaskMessage } from '@/lib/importTaskMessage'
import { IMPORT_STATE, type ImportStepState, type ImportTaskState } from '@/lib/importTaskState'

/**
 * The bulk import's state, outcome and log, floating at the bottom of every
 * admin screen so the admin can keep working while it runs. A dark pill, bottom
 * centre, there until dismissed — the participant portal's holder notice, in the
 * colours and icons of the admin's own dark bar, the Onboarding list's selection
 * toolbar — with a spinner while it runs, a green or red outcome icon and a log
 * that opens upward.
 *
 * It shows the newest import asr-service reports (TDR-CORE-0085); see useImportTask
 * for which ones are shown and for how long. asr-service reports no progress
 * inside a running import, so the pill claims none: no bar, only the spinner.
 * The import is all-or-nothing, so a failure always says nothing was imported.
 *
 * Only the headline is a live region, and it changes with the state, not on
 * every read of the task list.
 */
const { t, te } = useI18n()
const importTask = useImportTask()
const { hold, dismiss } = importTask
const route = useRoute()

onMounted(() => importTask.load())

/** The upload screen lists a failed import's rejected rows in its own panel. */
const onUploadScreen = computed(() => route.path === '/admin/requests/new' && route.query.tab === 'bulk')

const task = computed(() => importTask.current.value?.task ?? null)

/** The ends whose log holds what the admin has to do next. */
function opensLog(state: ImportTaskState | undefined): boolean {
  return state === 'FAILED' || state === 'FAILED_UNKNOWN'
}
const expanded = ref(false)

watch(
  () => task.value?.state,
  (state, previous) => {
    if (!state) expanded.value = false
    // A failure or an unknown outcome opens the log once, so the reason, or what to check, is on screen without a
    // click. Not on the upload screen: its panel shows the banner and rejected rows, which the log would cover.
    if (opensLog(state) && state !== previous && !onUploadScreen.value) expanded.value = true
  },
)

// For the same reason, the log shuts when the admin goes to the upload screen.
watch(onUploadScreen, (onIt) => {
  if (onIt && opensLog(task.value?.state)) expanded.value = false
})

function toggle() {
  expanded.value = !expanded.value
  if (expanded.value) hold()
}

/** A succeeded import links to the requests it created; an unknown outcome links to the whole list, to check it. */
const viewRequestsTo = computed(() =>
  task.value?.state === 'SUCCEEDED'
    ? { path: '/admin/requests', query: { import: task.value.id } }
    : { path: '/admin/requests' },
)

const message = computed(() => (task.value ? importTaskMessage(task.value, t, te) : null))

/** The rows a `bulkImport.rowsRejected` import rejected, listed in the log as the upload panel lists them. */
const rejectedRows = computed(() => (task.value ? rejectedRowsOf(task.value) : null))

const headline = computed(() => {
  if (!message.value) return ''
  const moreRunning = importTask.current.value?.moreRunning ?? 0
  return moreRunning > 0
    ? `${message.value.headline} ${t('importTask.moreRunning', { n: moreRunning }, moreRunning)}`
    : message.value.headline
})

type StepState = ImportStepState | 'pending'

/** Each step drawn as the task state it stands for, so the log's glyphs are the pill's and the banner's own. */
const STEP_GLYPH: Readonly<Record<StepState, ImportTaskState | 'PENDING'>> = {
  done: 'SUCCEEDED',
  active: 'RUNNING',
  failed: 'FAILED',
  unknown: 'FAILED_UNKNOWN',
  pending: 'PENDING',
}

/** A step's glyph and its stroke: the state's own pill colour, the text colour for a step not reached yet. */
function stepGlyph(state: StepState) {
  const glyph = STEP_GLYPH[state]
  return { glyph, stroke: glyph === 'PENDING' ? 'stroke-current' : IMPORT_STATE[glyph].pillIcon }
}

/** How the shown import's state looks: its step and icon. */
const look = computed(() => (task.value ? IMPORT_STATE[task.value.state] : null))

const steps = computed(() => {
  const current = task.value
  if (!current || !look.value) return []
  const importing = look.value.importingStep
  const listed: { id: string; state: StepState; text: string }[] = [
    { id: 'checked', state: 'done', text: t('importTask.steps.checked', { total: current.total }, current.total) },
    { id: 'importing', state: importing, text: t('importTask.steps.importing') },
    { id: 'done', state: current.state === 'SUCCEEDED' ? 'done' : 'pending', text: t('importTask.steps.done') },
  ]
  return listed.map((step) => ({ ...step, ...stepGlyph(step.state) }))
})

const quiet = 'text-sidebar-ink'
</script>

<template>
  <div class="pointer-events-none sticky bottom-6 z-40 flex justify-center px-6">
    <span class="sr-only" role="status" aria-live="polite">{{ headline }}</span>
    <div
      v-if="task"
      data-testid="import-pill"
      :data-status="task.state"
      class="pointer-events-auto w-full max-w-xl overflow-hidden rounded-row border border-sidebar bg-sidebar text-body-sm text-sidebar-ink-active shadow-modal"
    >
      <!-- The log sits above the headline so it opens upward, away from the screen edge. -->
      <div v-if="expanded" data-testid="import-pill-log" class="border-b border-sidebar-raised px-4 py-3">
        <p v-if="task.label" class="mb-2 truncate text-label" :class="quiet">{{ task.label }}</p>
        <p v-if="message?.detail" data-testid="import-pill-detail" class="mb-2 text-meta">{{ message.detail }}</p>
        <ul class="flex flex-col gap-1.5">
          <li
            v-for="step in steps"
            :key="step.id"
            :data-testid="`import-step-${step.id}`"
            :data-state="step.state"
            class="flex items-center gap-2.5 text-meta"
            :class="step.state === 'pending' || step.state === 'unknown' ? quiet : ''"
          >
            <ImportStateIcon :state="step.glyph" width="14" height="14" class="shrink-0" :class="step.stroke" />
            <span>{{ step.text }}</span>
          </li>
        </ul>
        <!-- Light on the dark pill, as on the upload screen, and scrolled so a long list never pushes the pill off it. -->
        <ImportRowErrors v-if="rejectedRows" :errors="rejectedRows" class="mt-3 max-h-64 overflow-y-auto" />
        <p v-if="task.state === 'SUCCEEDED'" data-testid="import-pill-info" class="mt-3 text-meta">
          {{ t('importTask.invitations') }}
        </p>
      </div>

      <!-- One row in every state, so the pill never changes height as the import moves on; the detail sits in the log. -->
      <div class="px-4 py-3">
        <div class="flex items-center gap-3">
          <ImportStateIcon
            data-testid="import-pill-icon"
            :state="task.state"
            width="16"
            height="16"
            class="shrink-0"
            :class="look?.pillIcon"
          />
          <span data-testid="import-pill-headline" class="min-w-0 flex-1 truncate font-semibold">{{ headline }}</span>
          <RouterLink
            v-if="task.state === 'SUCCEEDED' || task.state === 'FAILED_UNKNOWN'"
            :to="viewRequestsTo"
            data-testid="import-pill-view"
            class="shrink-0 text-label font-semibold text-sidebar-ink-active underline underline-offset-2"
            @click="dismiss"
            >{{ t('bulk.viewRequests') }}</RouterLink
          >
          <button
            type="button"
            data-testid="import-pill-toggle"
            class="inline-flex shrink-0 cursor-pointer items-center gap-1 text-label font-semibold text-sidebar-ink hover:text-sidebar-ink-active"
            :aria-expanded="expanded"
            @click="toggle"
          >
            {{ expanded ? t('importTask.hideDetails') : t('importTask.details') }}
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" aria-hidden="true">
              <path :d="expanded ? 'm6 9 6 6 6-6' : 'm18 15-6-6-6 6'" />
            </svg>
          </button>
          <button
            v-if="task.state !== 'RUNNING'"
            type="button"
            data-testid="import-pill-dismiss"
            class="-my-1 -mr-1.5 flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-icon text-sidebar-ink hover:bg-sidebar-raised hover:text-sidebar-ink-active"
            :aria-label="t('importTask.dismiss')"
            @click="dismiss"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
