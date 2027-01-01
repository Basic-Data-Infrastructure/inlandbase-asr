<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import {
  ImportFileError,
  ImportValidationError,
  INTAKE_COUNTRIES,
  UpstreamTimeoutError,
  onboardingDataSource,
  type BackgroundTask,
  type ImportRowError,
  type ImportSucceeded,
  type IntakeCountry,
  type RowWarning,
} from '@/data'
import { formatFileSizeLimit, regionName } from '@/lib/format'
import { errorMessage } from '@/lib/errorTranslations'
import { downloadBlobAs } from '@/lib/documentAccess'
import { rowErrorText, UNWORDED_WARNING } from '@/lib/importRowErrorText'
import { ADOPT_ENDED_WITHIN_MS, useImportTask } from '@/composables/useImportTask'
import { importResultOf, rejectedRowsOf } from '@/lib/bulkImportOutcome'
import { importTaskMessage } from '@/lib/importTaskMessage'
import { IMPORT_STATE } from '@/lib/importTaskState'
import ImportRowErrors from '@/components/ImportRowErrors.vue'
import ImportStateIcon from '@/components/ImportStateIcon.vue'
import { useOnboardingRequestsStore } from '@/stores/onboardingRequests'

/**
 * Bulk .xlsx intake in the design's three steps — the "bulk upload" tab of
 * the New request screen (COMP-432 split this out of BulkUploadView so the
 * tab pair shares one screen/route instead of two, and hard-blocks
 * resubmission while a validation report is still showing).
 *
 * The contract parses the sheet server-side at submit and is all-or-nothing
 * (ADR-00024): rows that fail their checks come back at once as the
 * row-error list, with nothing persisted; rows that pass are committed by a
 * Background Task (TDR-CORE-0085), whose outcome — created + duplicate-open-request
 * warnings, or again a row-error list — the panel reads from the task list
 * when it ends. There is deliberately no client-side re-parse of
 * the workbook: the backend's per-row report is the single source of truth,
 * so there is only one validator to keep in sync with the column contract.
 */
const { t, te, locale } = useI18n()

/** A row warning in the portal language; one the catalog has no words for says only that the row has a warning. */
function warningText(warning: RowWarning): string {
  return rowErrorText(warning, t, te, UNWORDED_WARNING)
}
const requests = useOnboardingRequestsStore()
const importTask = useImportTask()

const result = ref<ImportSucceeded | null>(null)
const rowErrors = ref<ImportRowError[] | null>(null)

/**
 * The background import this panel follows, as the task list last reported it.
 * Kept here rather than read from the pill, so the banner still says how the
 * import ended after the pill has faded or been dismissed. An import this panel
 * started is followed to its end, however long that takes. When the panel
 * opens it also takes over the import the pill shows, if that one is running
 * or ended within {@link ADOPT_ENDED_WITHIN_MS}: an admin who comes back to the
 * screen sees it running, or how it ended with its rejected rows or duplicate
 * warnings. An older import, or one whose outcome is unknown, stays with the
 * pill alone.
 * On a fresh page the shell's first read of the task list may answer after
 * this panel is set up, so the import is picked up when it appears, not only
 * if it is already there.
 */
const taskId = ref<string | null>(null)

/** Whether the panel takes over `task` from the pill: running, or ended no longer than {@link ADOPT_ENDED_WITHIN_MS} ago. */
function isAdoptable(task: BackgroundTask): boolean {
  if (task.state === 'RUNNING') return true
  if (!task.finishedAt) return false
  return Date.now() - Date.parse(task.finishedAt) <= ADOPT_ENDED_WITHIN_MS
}

watch(
  () => importTask.current.value?.task,
  (shown) => {
    if (!taskId.value && shown && isAdoptable(shown)) taskId.value = shown.id
  },
  { immediate: true },
)
const startedTask = ref<BackgroundTask | null>(null)
watch(
  () => (taskId.value ? importTask.taskById(taskId.value) : undefined),
  (task) => {
    if (!task) return
    const ended = startedTask.value?.state === 'RUNNING' && task.state !== 'RUNNING'
    const adoptedEnded = startedTask.value === null && task.state !== 'RUNNING'
    startedTask.value = task
    if (!ended && !adoptedEnded) return
    result.value = importResultOf(task)
    rowErrors.value = rejectedRowsOf(task)
    if (ended && task.state === 'SUCCEEDED') void requests.load({ force: true })
  },
  { immediate: true },
)

/**
 * The import pill floats over the bottom of the screen and can cover this panel's outcome below the Submit button.
 * So when an upload this panel sent gets its banner, and again when its import ends, the page scrolls to its very
 * end: there the pill sits below the content, not over it, and the banner, warnings and rejected rows all show. An
 * import taken over from the pill on opening the screen does not scroll it: the admin has not done anything yet.
 */
const followingOwnUpload = ref(false)
const taskBannerEl = ref<HTMLElement | null>(null)
const outcomeUnknownEl = ref<HTMLElement | null>(null)

/** The element the page scrolls in: the nearest ancestor with room to scroll, else the document. */
function scrollerOf(el: HTMLElement): Element | null {
  for (let node = el.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node)
    if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight) return node
  }
  return document.scrollingElement ?? document.documentElement
}

async function revealAbovePill(el: { value: HTMLElement | null }) {
  await nextTick()
  if (!el.value) return
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
  const scroller = scrollerOf(el.value)
  scroller?.scrollTo?.({ top: scroller.scrollHeight, behavior: reduceMotion ? 'auto' : 'smooth' })
}

watch(
  () => startedTask.value?.state,
  (state, previous) => {
    if (followingOwnUpload.value && state && state !== previous) void revealAbovePill(taskBannerEl)
  },
)

const taskBanner = computed(() => {
  const task = startedTask.value
  const state = task?.state ?? 'RUNNING'
  const tone = IMPORT_STATE[state].bannerTone
  if (!task || state === 'RUNNING') {
    const total = task?.total ?? 0
    return { state, tone, text: t('bulk.taskRunning', { total }, total) }
  }
  const message = importTaskMessage(task, t, te)
  return { state, tone, text: message.detail ? `${message.headline} ${message.detail}` : message.headline }
})

/** A succeeded import links to the requests it created; an unknown outcome links to the whole list, to check it. */
const viewRequestsTo = computed(() =>
  startedTask.value?.state === 'SUCCEEDED'
    ? { path: '/admin/requests', query: { import: startedTask.value.id } }
    : { path: '/admin/requests' },
)

const country = ref<'' | IntakeCountry>('')
const file = ref<File | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)
const dropzone = ref<HTMLElement | null>(null)
const submitting = ref(false)

const warningRowCount = computed(() => new Set(result.value?.warnings.map((w) => w.row)).size)
const fileError = ref(false)
const fileErrorCode = ref<string | null>(null)
/** The server's file-level refusal reason, shown beneath the generic message only when no catalog sentence words it. */
const fileErrorReason = ref<string | null>(null)
const fileErrorParams = ref<Record<string, unknown>>({})

/** The size limit the server reported, written in the active locale; null when the problem carries none. */
const fileErrorMaxSize = computed(() => {
  const maxBytes = fileErrorParams.value.maxBytes
  return typeof maxBytes === 'number' ? formatFileSizeLimit(maxBytes, locale.value) || null : null
})
const fileErrorKey = computed(() => {
  if (!fileErrorCode.value) return null
  const base = `errors.${fileErrorCode.value}`
  const withLimit = `${base}.withLimit`
  if (fileErrorMaxSize.value && te(withLimit)) return withLimit
  return te(`${base}.default`) ? `${base}.default` : null
})
const fileErrorMessage = computed(() =>
  fileErrorKey.value
    ? t(fileErrorKey.value, { ...fileErrorParams.value, maxSize: fileErrorMaxSize.value ?? '' })
    : t('bulk.fileError'),
)
const uploadError = ref<string | null>(null)
/** The server stopped waiting before the import answered: it may have gone through, so this is not a failure. */
const outcomeUnknown = ref(false)

/**
 * The locally refused file, kept as a reason plus the filename rather than a
 * rendered string so the message follows a locale switch (COMP-813).
 */
const rejection = ref<{ reason: 'notXlsx' | 'empty'; name: string } | null>(null)

const downloadingTemplate = ref(false)
const templateError = ref(false)

/** asr-service serves one template regardless of country (COMP-242). */
const TEMPLATE_FILENAME = 'ctn-import-template.xlsx'

async function downloadTemplate() {
  if (downloadingTemplate.value) return
  downloadingTemplate.value = true
  templateError.value = false
  try {
    const blob = await onboardingDataSource.downloadImportTemplate()
    downloadBlobAs(blob, TEMPLATE_FILENAME)
  } catch {
    // The workbook never arrived (session gone, 403, transport): say so rather
    // than leaving the user staring at a button that did nothing.
    templateError.value = true
  } finally {
    downloadingTemplate.value = false
  }
}

// Submit stays blocked while the last attempt's report still shows invalid
// rows (COMP-432) — the admin must pick a different file (which clears the
// outcome) rather than hammer the same rejected sheet against the backend.
const ready = computed(
  () => country.value !== '' && file.value !== null && !submitting.value && rowErrors.value === null,
)

function onCountryChange() {
  file.value = null
  clearOutcome()
}

/** Every banner the panel can be showing, row-error report included. */
function clearOutcome() {
  rowErrors.value = null
  clearOutcomesOtherThanRowErrors()
}

/**
 * Every banner except the row-error report — the outcomes that are a verdict
 * on the *file* rather than on the sheet, so removing that file takes them
 * with it (COMP-881). Listing them here rather than leaving removeFile() to
 * reset a subset by omission is the point: which outcomes survive removing a
 * file is a decision, and it should be readable as one.
 *
 * `result` is included deliberately. A successful import already drops the
 * file, so today the success banner cannot co-exist with the remove button —
 * but "the last submit's verdict on a file that is gone" is the rule, and an
 * omission here would read as an oversight the moment that changes.
 *
 * `rejection` is included for the same reason as `result`: it is a verdict on
 * a chosen file, and removing that file (or choosing another one) is what
 * supersedes it.
 *
 * `templateError` is included too. It is not a verdict on the chosen file at
 * all — it is a verdict on the last template *download* attempt — but
 * re-showing the dropzone is the point at which the admin is starting over,
 * and a stale download failure has no reason to keep following them past that.
 */
function clearOutcomesOtherThanRowErrors() {
  result.value = null
  taskId.value = null
  startedTask.value = null
  fileError.value = false
  fileErrorCode.value = null
  fileErrorReason.value = null
  fileErrorParams.value = {}
  uploadError.value = null
  outcomeUnknown.value = false
  rejection.value = null
  templateError.value = false
}

/**
 * The two things a local check can be certain of without opening the workbook:
 * a name that is not `.xlsx`, and a file with no bytes in it. The extension
 * rule mirrors BulkImportService.parse's case-insensitive `endsWith(".xlsx")`
 * exactly, so the two cannot disagree — a stricter test here would refuse
 * files the server accepts. Columns, rows and duplicates stay the backend's
 * judgement; there is still no client-side workbook parse, and no size cap,
 * because BulkImportLimits.maxUploadBytes is not published in the contract.
 */
function localRejectionReason(chosen: File): 'notXlsx' | 'empty' | null {
  if (!chosen.name.toLowerCase().endsWith('.xlsx')) return 'notXlsx'
  if (chosen.size === 0) return 'empty'
  return null
}

function onFileChosen(event: Event) {
  const chosen = (event.target as HTMLInputElement).files?.[0]
  if (chosen) acceptFile(chosen)
}

/**
 * Outside the dropzone a dragged file must neither be opened by the browser
 * (which would navigate away from the form) nor accepted: only the dropzone
 * takes files, so outside it the cursor says "no drop". The listeners live
 * only while this panel is mounted, so other admin screens keep the browser
 * defaults. No stopPropagation, so the dropzone's own handlers run untouched.
 */
function blockStrayDrag(event: Event) {
  event.preventDefault()
  const transfer = (event as DragEvent).dataTransfer
  if (transfer && !dropzone.value?.contains(event.target as Node)) transfer.dropEffect = 'none'
}

onMounted(() => {
  document.addEventListener('dragover', blockStrayDrag)
  document.addEventListener('drop', blockStrayDrag)
})

onUnmounted(() => {
  document.removeEventListener('dragover', blockStrayDrag)
  document.removeEventListener('drop', blockStrayDrag)
})

/** A dropped file takes the same road as a chosen one, refusal rules included. */
function onDrop(event: DragEvent) {
  const dropped = event.dataTransfer?.files?.[0]
  if (dropped) acceptFile(dropped)
}

function acceptFile(chosen: File) {
  const reason = localRejectionReason(chosen)
  if (reason) {
    // A refused file never reached the server, so it is no verdict on the
    // report the last submit did produce: only the previous refusal is
    // replaced, and the row-error list stays up. Nothing is submitted and the
    // panel stays usable — the dropzone comes back so the admin can pick
    // another file straight away.
    file.value = null
    if (fileInput.value) fileInput.value.value = ''
    rejection.value = { reason, name: chosen.name }
    return
  }
  // An accepted file supersedes the last outcome, refusal included.
  clearOutcome()
  file.value = chosen
}

/**
 * Discards the held file and every outcome except the row-error report
 * (COMP-877/COMP-881). That report is a verdict on the *sheet*, not on the
 * file card showing it: removing the file is how the admin gets the picker
 * back while they fix that sheet, so a report that vanished on the way there
 * would take the list of rows to fix with it. Only accepting another file
 * supersedes it, in acceptFile — the one path for a chosen and a dropped
 * file — which keeps "swap the file, keep the report" one click away
 * without a second picker beside the file card.
 *
 * The other banners go, because each of them is about the file just removed
 * and nothing else: leaving one up would have it read as a verdict on a file
 * that is no longer there.
 */
function removeFile() {
  file.value = null
  if (fileInput.value) fileInput.value.value = ''
  clearOutcomesOtherThanRowErrors()
}

async function submit() {
  if (!ready.value || !file.value) return
  submitting.value = true
  clearOutcome()
  try {
    const accepted = await onboardingDataSource.importOnboardingRequests(file.value)
    taskId.value = accepted.taskId
    followingOwnUpload.value = true
    importTask.track(accepted, file.value.name)
    file.value = null
  } catch (error) {
    if (error instanceof ImportValidationError) {
      rowErrors.value = error.rowErrors
    } else if (error instanceof ImportFileError) {
      fileError.value = true
      fileErrorCode.value = error.code || null
      fileErrorReason.value = error.detail || null
      fileErrorParams.value = error.params ?? {}
    } else if (error instanceof UpstreamTimeoutError) {
      outcomeUnknown.value = true
      void revealAbovePill(outcomeUnknownEl)
    } else {
      // Transport-level failure (BFF 502, forbidden, …): the file never made
      // it through — say so instead of rethrowing into the void.
      uploadError.value = errorMessage(t, te, error, 'bulk.uploadFailed')
    }
  } finally {
    submitting.value = false
  }
}

const stepDot = (active: boolean) =>
  [
    'flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full text-[12px] font-bold text-white',
    active ? 'bg-accent' : 'bg-line-strong',
  ].join(' ')
</script>

<template>
  <div class="flex flex-col gap-[22px] p-[26px]">
    <!-- Step 1: country -->
    <div>
      <div class="mb-[11px] flex items-center gap-[9px]">
        <span :class="stepDot(true)">1</span>
        <span class="text-[13.5px] font-semibold">{{ t('bulk.step1') }}</span>
      </div>
      <label class="flex flex-col gap-[6px] text-[12.5px] font-medium text-ink">
        {{ t('newRequest.fields.country') }}
        <select
          v-model="country"
          data-testid="bulk-country"
          class="h-[42px] rounded-control border border-line-strong bg-white px-3 text-[14px] font-normal"
          @change="onCountryChange"
        >
          <option value="">{{ t('bulk.selectCountry') }}</option>
          <option v-for="code in INTAKE_COUNTRIES" :key="code" :value="code">
            {{ regionName(code, locale) }}
          </option>
        </select>
      </label>
      <p class="mt-2 text-[12px] leading-normal text-ink-muted">{{ t('bulk.step1Hint') }}</p>
    </div>

    <div class="h-px bg-line" aria-hidden="true"></div>

    <!-- Step 2: template + upload -->
    <div>
      <div class="mb-[13px] flex items-center gap-[9px]" :class="{ 'opacity-45': !country }">
        <span :class="stepDot(!!country)">2</span>
        <span class="text-[13.5px] font-semibold">{{ t('bulk.step2') }}</span>
      </div>

      <!-- The design drop's bulkFormatError box: above the dropzone, so the
           admin reads why the last file was refused before picking another. -->
      <div
        v-if="rejection"
        data-testid="file-rejected"
        role="alert"
        class="mb-3.5 flex items-start gap-2.75 rounded-card border border-status-rejected/25 bg-status-rejected-soft px-4 py-3.5"
      >
        <svg
          width="17"
          height="17"
          viewBox="0 0 24 24"
          fill="none"
          class="mt-px shrink-0 stroke-status-rejected"
          stroke-width="2.2"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="9" />
          <path d="M12 8v4" stroke-linecap="round" />
          <circle cx="12" cy="16" r="1.25" class="fill-status-rejected" stroke="none" />
        </svg>
        <div>
          <div data-testid="file-rejected-title" class="text-meta font-semibold text-status-rejected">
            {{ t(`bulk.rejected.${rejection.reason}`, { name: rejection.name }) }}
          </div>
          <div data-testid="file-rejected-detail" class="mt-0.75 text-label text-status-rejected-muted">
            {{ t('bulk.rejected.notRead', { name: rejection.name }) }}
          </div>
        </div>
      </div>

      <div
        v-if="!country"
        data-testid="upload-locked"
        class="rounded-card border-2 border-dashed border-line bg-canvas px-6 py-10 text-center"
      >
        <div
          class="mx-auto mb-[14px] flex h-[52px] w-[52px] items-center justify-center rounded-card bg-line-soft"
          aria-hidden="true"
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" class="stroke-ink-faint" stroke-width="2">
            <rect x="3" y="11" width="18" height="10" rx="2" />
            <path d="M7 11V7a5 5 0 0 1 10 0v4" />
          </svg>
        </div>
        <div class="mb-1 text-body font-semibold text-ink-muted">
          {{ t('bulk.lockedTitle') }}
        </div>
        <div class="text-[13px] text-ink-faint">{{ t('bulk.lockedHint') }}</div>
      </div>

      <div
        v-else-if="!file"
        ref="dropzone"
        data-testid="upload-dropzone"
        @dragenter.prevent
        @dragover.prevent
        @drop.prevent="onDrop"
        class="rounded-card border-2 border-dashed border-line-strong px-6 py-9 text-center"
      >
        <div
          class="mx-auto mb-4 flex h-[52px] w-[52px] items-center justify-center rounded-card bg-accent-soft"
          aria-hidden="true"
        >
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" class="stroke-accent" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 13v8" /><path d="M4 14.9A7 7 0 1 1 15.7 8h1.8a4.5 4.5 0 0 1 2.5 8.2" /><path d="m8 17 4-4 4 4" />
          </svg>
        </div>
        <div class="mb-1 text-panel-title font-bold tracking-[-0.01em]">
          {{ t('bulk.dropTitle') }}
        </div>
        <div class="mb-5 text-[13.5px] text-ink-muted">{{ t('bulk.dropHint') }}</div>
        <div class="flex flex-wrap justify-center gap-3">
          <input
            ref="fileInput"
            data-testid="file-input"
            type="file"
            accept=".xlsx"
            class="hidden"
            @change="onFileChosen"
          />
          <button
            data-testid="choose-file"
            class="inline-flex h-11 cursor-pointer items-center gap-[9px] rounded-control bg-accent px-[22px] text-[14px] font-semibold text-white"
            @click="fileInput?.click()"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M12 13v8" /><path d="M4 14.9A7 7 0 1 1 15.7 8h1.8a4.5 4.5 0 0 1 2.5 8.2" /><path d="m8 17 4-4 4 4" />
            </svg>
            {{ t('bulk.chooseFile') }}
          </button>
          <!-- asr-service generates the template from the same column
               definition its parser reads (COMP-242), so it always matches
               what an upload must contain. -->
          <button
            data-testid="download-template"
            :disabled="downloadingTemplate"
            class="inline-flex h-11 cursor-pointer items-center gap-[9px] rounded-control border border-line-strong bg-white px-[22px] text-[14px] font-semibold text-ink disabled:cursor-not-allowed disabled:opacity-50"
            @click="downloadTemplate"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" />
            </svg>
            {{ t('bulk.downloadTemplate') }}
          </button>
        </div>
        <p
          v-if="templateError"
          data-testid="template-error"
          role="alert"
          class="mt-3 text-center text-[12.5px] font-medium text-status-rejected"
        >
          {{ t('bulk.templateFailed') }}
        </p>
      </div>

      <div
        v-else
        data-testid="file-card"
        class="flex items-center gap-[14px] rounded-card border border-line-strong bg-canvas px-[18px] py-4"
      >
        <span
          class="flex h-10 w-10 shrink-0 items-center justify-center rounded-tile bg-accent-soft"
          aria-hidden="true"
        >
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" class="stroke-accent" stroke-width="2">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
            <path d="M14 2v6h6" />
          </svg>
        </span>
        <div class="min-w-0 flex-1">
          <div class="text-[14px] font-semibold">{{ file.name }}</div>
          <div class="text-[12.5px] text-ink-muted">{{ t('bulk.fileReady') }}</div>
        </div>
        <button
          data-testid="remove-file"
          class="shrink-0 cursor-pointer text-[12.5px] font-semibold text-ink-secondary"
          @click="removeFile"
        >
          {{ t('bulk.removeFile') }}
        </button>
      </div>
    </div>

    <div class="h-px bg-line" aria-hidden="true"></div>

    <!-- Step 3: submit -->
    <div>
      <div class="mb-[13px] flex items-center gap-[9px]" :class="{ 'opacity-45': !ready }">
        <span :class="stepDot(ready)">3</span>
        <span class="text-[13.5px] font-semibold">{{ t('bulk.step3') }}</span>
      </div>
      <button
        data-testid="bulk-submit"
        :disabled="!ready"
        class="h-[46px] w-full cursor-pointer rounded-control bg-accent text-body font-semibold text-white disabled:cursor-not-allowed disabled:bg-line-soft disabled:text-ink-faint"
        @click="submit"
      >
        {{ t('bulk.submit') }}
      </button>
      <p v-if="!ready && !result && !startedTask" class="mt-2.25 text-center text-note text-ink-muted">
        {{ t('bulk.submitHint') }}
      </p>

      <!-- Outcome: rows checked; the import goes on in the background. The banner follows it, the pill in the
           admin shell shows the detail. -->
      <div
        v-if="startedTask"
        ref="taskBannerEl"
        data-testid="import-task-banner"
        :data-status="startedTask.state"
        class="mt-4 flex items-start gap-3 rounded-card border px-4 py-3"
        :class="taskBanner.tone"
      >
        <ImportStateIcon :state="taskBanner.state" width="17" height="17" class="shrink-0 stroke-current" />
        <!-- import-success names the success message alone, as the tier-3 suite reads it; a literal id, not a bound
             one, so the e2e data-testid contract can see it. -->
        <span v-if="taskBanner.state === 'SUCCEEDED'" data-testid="import-success" class="text-meta font-medium">{{
          taskBanner.text
        }}</span>
        <span v-else class="text-meta font-medium">{{ taskBanner.text }}</span>
        <!-- The pill offers the same link, but leaves on its own; the banner stays, so the way to the request list does
             too: to the new requests, or to check them when the outcome is unknown. -->
        <RouterLink
          v-if="taskBanner.state === 'SUCCEEDED' || taskBanner.state === 'FAILED_UNKNOWN'"
          :to="viewRequestsTo"
          data-testid="import-view-requests"
          class="ml-auto shrink-0 text-label font-semibold text-accent"
          >{{ t('bulk.viewRequests') }}</RouterLink
        >
      </div>
      <div
        v-if="result?.warnings.length"
        data-testid="import-warnings"
        class="mt-3 overflow-hidden rounded-card border border-status-review/25 bg-status-review-soft"
      >
        <div class="flex items-center gap-[11px] px-4 py-[13px]">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" class="shrink-0 stroke-status-review" stroke-width="2.2" aria-hidden="true">
            <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
            <path d="M12 9v4" stroke-linecap="round" />
            <circle cx="12" cy="17" r="1.25" class="fill-status-review" stroke="none" />
          </svg>
          <span class="text-[13px] font-semibold text-status-review">{{
            t('bulk.warningsTitle', { count: warningRowCount }, warningRowCount)
          }}</span>
        </div>
        <div
          v-for="warning in result.warnings"
          :key="warning.row"
          class="grid grid-cols-[58px_1fr] items-baseline gap-3 border-t border-status-review/20 px-4 py-3"
        >
          <span class="font-mono text-[11.5px] font-semibold text-status-review">{{
            t('bulk.row', { row: warning.row })
          }}</span>
          <span class="text-[12.5px] text-ink">{{ warningText(warning) }}</span>
        </div>
      </div>

      <!-- Outcome: row errors (nothing persisted) -->
      <ImportRowErrors v-if="rowErrors" :errors="rowErrors" class="mt-4" />

      <!-- Outcome: whole-file failure -->
      <div
        v-if="fileError"
        class="mt-4 flex items-center gap-[11px] rounded-card border border-status-rejected/25 bg-status-rejected-soft px-4 py-[13px]"
      >
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" class="shrink-0 stroke-status-rejected" stroke-width="2.2" aria-hidden="true">
          <circle cx="12" cy="12" r="10" />
          <path d="M15 9l-6 6M9 9l6 6" />
        </svg>
        <div class="flex flex-col gap-0.5">
          <!-- The testid names the message alone: the reason is its own line, not part of it. -->
          <span data-testid="import-file-error" class="text-[13px] font-medium text-status-rejected">{{
            fileErrorMessage
          }}</span>
          <span
            v-if="fileErrorReason && !fileErrorKey"
            data-testid="import-file-error-reason"
            class="text-[12px] text-status-rejected"
            >{{ fileErrorReason }}</span
          >
        </div>
      </div>

      <!-- Outcome: unknown — the server stopped waiting, the import may still have gone through -->
      <div
        v-if="outcomeUnknown"
        ref="outcomeUnknownEl"
        data-testid="import-outcome-unknown"
        role="alert"
        class="mt-4 flex items-start gap-3 rounded-card border border-status-review/25 bg-status-review-soft px-4 py-[13px] text-[13px] font-medium text-status-review"
      >
        <span data-testid="import-outcome-unknown-message">{{ t('bulk.outcomeUnknown') }}</span>
        <!-- It asks the admin to check the request list, so it links there. -->
        <RouterLink
          to="/admin/requests"
          data-testid="import-outcome-unknown-view-requests"
          class="ml-auto shrink-0 text-label font-semibold text-accent"
          >{{ t('bulk.viewRequests') }}</RouterLink
        >
      </div>

      <!-- Outcome: the upload itself failed (nothing was imported) -->
      <div
        v-if="uploadError"
        data-testid="upload-error"
        role="alert"
        class="mt-4 rounded-card border border-status-rejected/25 bg-status-rejected-soft px-4 py-[13px] text-[13px] font-medium text-status-rejected"
      >
        {{ uploadError }}
      </div>
    </div>
  </div>
</template>
