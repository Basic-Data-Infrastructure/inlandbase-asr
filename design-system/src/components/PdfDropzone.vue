<script setup lang="ts">
import { pdfUploadRejection, uploadAccept } from '../lib/pdfUploadPolicy'
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import { useToasts } from '../composables/useToasts'

/**
 * One PDF, chosen or dropped, in a card: the upload field of the Settings terms dialog and of the request's own
 * documents.
 *
 * With `multiple`, it takes several PDFs at once (dropped together or chosen together) and never holds one: each
 * accepted file goes out through `add`, and the card stays empty for the next. The participant's verification step
 * uses it that way, listing the added files below it. Refused files get one line under the card and one error toast,
 * as the files that did go in push the card's own line out of sight: one refused file is named, several are counted.
 * The others still go.
 *
 * The rest: Empty, it offers the (hidden) file picker; with a file chosen, it confirms it and offers to view or
 * remove it. A refused file (not a PDF, or too large) replaces whatever was chosen, so a submit can never send a file
 * the administrator did not mean. Mount it only while its dialog is open: while mounted, a file dropped beside the
 * card is neither opened by the browser nor accepted.
 */
const file = defineModel<File | null>({ default: null })

const emit = defineEmits<{
  /** With `multiple`: one accepted file, in the order they were dropped or chosen. */
  add: [file: File]
}>()

const props = defineProps<{
  /** The card's heading, naming what is uploaded. */
  title: string
  /** The heading once a file is chosen, in place of `title` (an empty card says "Add …", a filled one names the file's role). */
  chosenTitle?: string
  /** Takes several files at once and holds none: see `add`. */
  multiple?: boolean
  /** Takes nothing for now (an upload in flight, or nothing to upload against yet): faded, as other unavailable controls. */
  disabled?: boolean
  /** The line under the heading, in place of the single PDF's "PDF · max 10 MB". */
  hint?: string
  /** The heading while files are held over the card, in place of the single PDF's "Drop the PDF here". */
  dropHere?: string
  /** The file button's words, in place of "Choose file". */
  chooseLabel?: string
  /** The form was submitted without a file: the card shows its error state and the required line. */
  missing?: boolean
  /** The prefix of the card's own test ids. */
  testidPrefix?: string
  /** Also takes a PNG or JPG, e.g. a screenshot of a video call as proof; its hint and refusals say so. */
  images?: boolean
}>()

const { t, locale } = useI18n()
const toasts = useToasts()

const prefix = computed(() => props.testidPrefix ?? 'terms')

/** The files the last drop or choice refused, and why; cleared by the next drop or choice. */
const rejections = ref<{ reason: 'notPdf' | 'tooLarge'; name: string }[]>([])
const dropzoneEl = ref<HTMLElement | null>(null)
const fileInputEl = ref<HTMLInputElement | null>(null)
const chooseFileEl = ref<HTMLButtonElement | null>(null)
/** dragenter/dragleave fire for every child the pointer crosses, so count them rather than toggle. */
const dragDepth = ref(0)
const dragging = computed(() => dragDepth.value > 0 && !props.disabled)

/** The one line saying what was refused: the file and why when it is one, how many when there are several. */
const rejectionMessage = computed(() => {
  const [first, ...rest] = rejections.value
  if (!first) return ''
  const kind = props.images ? 'withImages.' : ''
  if (rest.length === 0) return t(`termsAndConditions.dropzone.${kind}${first.reason}`, { fileName: first.name })
  return t(`termsAndConditions.dropzone.${kind}manyRejected`, { count: rejections.value.length })
})

const fileInvalid = computed(() => rejections.value.length > 0 || (!!props.missing && !file.value))

/** "terms.pdf · 227 KB" for the chosen file, the size in the UI language's number format. */
const chosenFileMeta = computed(() => {
  if (!file.value) return ''
  const bytes = file.value.size
  const format = new Intl.NumberFormat(locale.value, { maximumFractionDigits: 1 })
  const size =
    bytes < 1024 * 1024 ? `${format.format(Math.max(1, Math.round(bytes / 1024)))} KB` : `${format.format(bytes / 1024 / 1024)} MB`
  return `${file.value.name} · ${size}`
})

/** Opens the chosen file from the browser's memory, so the admin can check it before anything is sent. */
function viewChosenFile() {
  if (!file.value) return
  const url = URL.createObjectURL(file.value)
  window.open(url, '_blank', 'noopener')
  // The new tab has its own copy once it has loaded; a minute is ample and keeps the blob from leaking.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

function removeChosenFile() {
  file.value = null
  if (fileInputEl.value) fileInputEl.value.value = ''
  nextTick(() => chooseFileEl.value?.focus())
}

/** Same rule as BulkUploadPanel's dropzone: outside the card the cursor says "no drop". */
function blockStrayDrag(event: Event) {
  event.preventDefault()
  const transfer = (event as DragEvent).dataTransfer
  if (transfer && !dropzoneEl.value?.contains(event.target as Node)) transfer.dropEffect = 'none'
}

onMounted(() => {
  document.addEventListener('dragover', blockStrayDrag)
  document.addEventListener('drop', blockStrayDrag)
})

onUnmounted(() => {
  document.removeEventListener('dragover', blockStrayDrag)
  document.removeEventListener('drop', blockStrayDrag)
})

function onFileChange(e: Event) {
  const input = e.target as HTMLInputElement
  const chosen = Array.from(input.files ?? [])
  // With several files the input is emptied, so choosing the same file again still counts as a choice.
  if (props.multiple) input.value = ''
  acceptFiles(chosen)
}

/** A dropped file takes the same road as a chosen one, refusal rules included. */
function onDrop(event: DragEvent) {
  dragDepth.value = 0
  if (props.disabled) return
  acceptFiles(Array.from(event.dataTransfer?.files ?? []))
}

/** One file, or every file when the card takes several. */
function acceptFiles(files: File[]) {
  if (files.length === 0) return
  rejections.value = []
  for (const chosen of props.multiple ? files : files.slice(0, 1)) acceptFile(chosen)
  if (props.multiple && rejectionMessage.value) toasts.push(rejectionMessage.value, 'error')
}

function acceptFile(chosen: File) {
  const reason = pdfUploadRejection(chosen, props.images)
  if (reason) {
    if (!props.multiple) {
      file.value = null
      if (fileInputEl.value) fileInputEl.value.value = ''
    }
    rejections.value = [...rejections.value, { reason, name: chosen.name }]
    return
  }
  if (props.multiple) emit('add', chosen)
  else file.value = chosen
}

/** Puts focus on the button that opens the (hidden) file picker, for a submit without a file. */
function focus() {
  chooseFileEl.value?.focus()
}

defineExpose({ focus })
</script>

<template>
  <div class="flex flex-col gap-1.5">
    <div
      ref="dropzoneEl"
      :data-testid="`${prefix}-dropzone`"
      :data-state="disabled ? 'disabled' : dragging ? 'dragging' : fileInvalid ? 'error' : file ? 'chosen' : 'empty'"
      class="flex flex-wrap items-center gap-4 rounded-card border px-5 py-5 transition-colors"
      :aria-disabled="disabled || undefined"
      :class="[
        dragging
          ? 'border-dashed border-accent bg-accent-soft'
          : fileInvalid
            ? 'border-dashed border-status-rejected bg-status-rejected-soft'
            : file
              ? 'border-line-strong bg-white'
              : 'border-dashed border-line-strong bg-white',
        disabled ? 'cursor-not-allowed opacity-50 *:pointer-events-none' : '',
      ]"
      @dragenter.prevent="dragDepth++"
      @dragleave="dragDepth = Math.max(0, dragDepth - 1)"
      @dragover.prevent
      @drop.prevent="onDrop"
    >
      <input
        ref="fileInputEl"
        type="file"
        data-testid="field-file"
        :accept="uploadAccept(images)"
        :multiple="multiple"
        :disabled="disabled"
        class="hidden"
        @change="onFileChange"
      />
      <template v-if="file && !multiple && !dragging">
        <div
          class="flex h-12 w-12 shrink-0 items-center justify-center rounded-control bg-status-approved-soft"
          aria-hidden="true"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            class="stroke-status-approved"
          >
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
        </div>
        <!-- In a narrow card the two buttons wrap under the name rather than squeezing it. -->
        <div class="min-w-0 flex-1 basis-40">
          <div class="flex items-center gap-3">
            <span class="truncate text-body-lg font-semibold text-ink" :data-testid="`${prefix}-dropzone-title`">
              {{ chosenTitle ?? title }}
            </span>
            <span
              :data-testid="`${prefix}-file-chosen`"
              class="inline-flex shrink-0 items-center rounded-pill bg-status-approved-soft px-2 py-0.5 font-mono text-mono-chip font-medium uppercase tracking-mono-sm text-status-approved"
            >
              {{ t('termsAndConditions.dropzone.ready') }}
            </span>
          </div>
          <div class="truncate text-meta text-ink-muted" :data-testid="`${prefix}-file-meta`" :title="file.name">
            {{ chosenFileMeta }}
          </div>
        </div>
        <div class="flex shrink-0 items-center gap-2">
          <button
            type="button"
            :data-testid="`${prefix}-file-view`"
            :aria-label="t('termsAndConditions.dropzone.view', { fileName: file.name })"
            :title="t('termsAndConditions.dropzone.view', { fileName: file.name })"
            class="flex size-(--control-h) cursor-pointer items-center justify-center rounded-control border border-line bg-white text-ink hover:bg-canvas"
            @click="viewChosenFile"
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
              <circle cx="12" cy="12" r="3" />
            </svg>
          </button>
          <button
            type="button"
            :data-testid="`${prefix}-file-remove`"
            :aria-label="t('termsAndConditions.dropzone.remove', { fileName: file.name })"
            :title="t('termsAndConditions.dropzone.remove', { fileName: file.name })"
            class="flex size-(--control-h) cursor-pointer items-center justify-center rounded-control border border-line bg-white text-ink hover:bg-canvas"
            @click="removeChosenFile"
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
            </svg>
          </button>
        </div>
      </template>
      <template v-else>
        <div
          class="flex h-12 w-12 shrink-0 items-center justify-center rounded-control"
          :class="dragging ? 'bg-white' : 'border border-dashed border-line-strong bg-white'"
          aria-hidden="true"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            :class="dragging ? 'stroke-accent' : 'stroke-ink-muted'"
          >
            <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
            <path d="M14 3v5h5" />
          </svg>
        </div>
        <!-- In a narrow card the button wraps under the text rather than squeezing it. -->
        <div class="min-w-0 flex-1 basis-40">
          <div class="text-body-lg font-semibold text-ink" :data-testid="`${prefix}-dropzone-title`">
            {{ dragging ? (dropHere ?? t(images ? 'termsAndConditions.dropzone.withImages.dropHere' : 'termsAndConditions.dropzone.dropHere')) : title }}
          </div>
          <div class="text-meta text-ink-muted">{{ hint ?? t(images ? 'termsAndConditions.dropzone.withImages.hint' : 'termsAndConditions.dropzone.hint') }}</div>
        </div>
        <button
          ref="chooseFileEl"
          type="button"
          :data-testid="`${prefix}-choose-file`"
          :disabled="disabled"
          class="inline-flex h-(--control-h-md) shrink-0 cursor-pointer items-center gap-2 rounded-control border border-line-strong bg-white px-4 text-body font-medium text-ink hover:bg-canvas"
          @click="fileInputEl?.click()"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M12 13v8" /><path d="M4 14.9A7 7 0 1 1 15.7 8h1.8a4.5 4.5 0 0 1 2.5 8.2" /><path d="m8 17 4-4 4 4" />
          </svg>
          {{ chooseLabel ?? t('termsAndConditions.dropzone.choose') }}
        </button>
      </template>
    </div>
    <span
      v-if="rejectionMessage"
      data-testid="error-file-rejected"
      role="alert"
      class="text-note font-medium text-status-rejected"
      :title="rejections.length > 1 ? rejections.map((rejection) => rejection.name).join(', ') : undefined"
    >
      {{ rejectionMessage }}
    </span>
    <span
      v-else-if="missing && !file"
      data-testid="error-file"
      role="alert"
      class="text-note font-medium text-status-rejected"
    >
      {{ t('common.errors.fieldRequired') }}
    </span>
  </div>
</template>
