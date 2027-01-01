<script setup lang="ts">
import ControlButton from './ControlButton.vue'
import RenamableName from './RenamableName.vue'

import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import Dialog from 'primevue/dialog'

import { openDocumentPreview, type DocumentPreviewHandle } from '../lib/documentAccess'
import { formatFileSize } from '../lib/format'

/**
 * Preview-without-download for an uploaded document (COMP-428, DELTA-2026086
 * §8), reachable from both the applicant wizard's upload step and the
 * member-portal status page. Fetches the document as a blob through the
 * data-source seam, renders a PDF inline in an iframe (the browser's own PDF
 * viewer chrome), and degrades any other content type to a download-only
 * panel rather than attempting an inline render nothing can show.
 *
 * Dismissal works three ways (close button, backdrop click, Escape) and, on
 * close, returns keyboard focus to whichever element had it when the modal
 * opened — the row/button that triggered the preview — never dropping it to
 * `<body>`.
 *
 * COMP-511 migrates this from a hand-rolled dialog to PrimeVue's Dialog,
 * which owns Escape-to-close and save/restore of `document.activeElement`
 * around open/close, instead of a second, diverging re-implementation of the
 * same contract StatusGuidePanel already hand-rolled.
 */
const props = defineProps<{
  /** The document to preview, fetched via {@link openDocumentPreview}. */
  documentId?: string
  /** A file held in the wizard draft before submission. */
  file?: File
  /** The name offered on the download link/fallback; falls back to a generic name. */
  fileName?: string
  /** The administrator may rename the document in the header (a double-click on its name), as in its review row. */
  renamable?: boolean
}>()

const emit = defineEmits<{ close: []; rename: [name: string] }>()

const { t, locale } = useI18n()

const blobUrl = ref<string | null>(null)
const isPdf = ref(false)
const isImage = ref(false)
const loadError = ref(false)
const sizeBytes = ref<number | null>(null)
let preview: DocumentPreviewHandle | null = null

const downloadName = () => props.fileName || 'document'

/** The file type, from the offered filename (the same source `downloadName()` uses), for the meta line. */
const fileType = computed(() => {
  const name = downloadName()
  const dot = name.lastIndexOf('.')
  return dot > 0 && dot < name.length - 1 ? name.slice(dot + 1).toUpperCase() : t('documentPreview.genericFileType')
})

/** The header's meta line: file type + size, once the blob has loaded — absent while loading or on error. */
const metaLine = computed(() => {
  if (sizeBytes.value === null) return null
  return t('documentPreview.metaLine', { type: fileType.value, size: formatFileSize(sizeBytes.value, locale.value) })
})

async function load() {
  loadError.value = false
  try {
    if (props.file) {
      const url = URL.createObjectURL(props.file)
      preview = {
        url,
        isPdf: props.file.type === 'application/pdf',
        isImage: props.file.type.startsWith('image/'),
        sizeBytes: props.file.size,
        revoke: () => URL.revokeObjectURL(url),
      }
    } else if (props.documentId) {
      preview = await openDocumentPreview(props.documentId)
    } else {
      throw new Error('No document supplied')
    }
    isPdf.value = preview.isPdf
    isImage.value = !!preview.isImage
    blobUrl.value = preview.url
    sizeBytes.value = preview.sizeBytes
  } catch {
    loadError.value = true
  }
}

function close() {
  emit('close')
}

/** Dialog's only close path (X button, mask click, Escape) is `update:visible`, false. */
function onVisibleChange(value: boolean) {
  if (!value) close()
}

/**
 * Whoever had keyboard focus right before the modal took it. Every real
 * close path here (close button / backdrop / Escape) ends with the parent
 * `v-if`-removing this component outright rather than toggling Dialog's own
 * `visible` prop, so PrimeVue's own Transition-driven focus restore (tied to
 * a `visible: true -> false` transition) never actually runs — this
 * component's own `onBeforeUnmount` is the one focus-restore path that does.
 */
let opener: HTMLElement | null = null

onMounted(() => {
  opener = document.activeElement as HTMLElement | null
  load()
})

onBeforeUnmount(() => {
  preview?.revoke()
  opener?.focus()
})
</script>

<template>
  <!--
    The sizing chain lives on PrimeVue's own content element via `pt`, not on the Dialog
    root: the slot renders inside `.p-dialog-content`, so a flex chain on the root has
    nothing to grow within and the iframe falls back to its intrinsic height. `p-0` there
    drops Aura's `padding: 0 1.25rem 1.25rem`, which is what inset the frame and left a
    dead strip beneath it. Each panel that replaces the iframe therefore owns its inset
    (`p-6` below) rather than inheriting one from the wrapper.
  -->
  <Dialog
    :visible="true"
    modal
    dismissable-mask
    :draggable="false"
    :show-header="false"
    data-testid="document-preview-modal"
    :aria-label="t('documentPreview.title')"
    class="relative flex h-(--modal-document-h) w-full max-w-modal-document flex-col rounded-modal bg-white shadow-2xl"
    :pt="{
      mask: { 'data-testid': 'document-preview-backdrop' },
      content: { class: 'flex h-full min-h-0 flex-1 flex-col p-0' },
    }"
    @update:visible="onVisibleChange"
  >
    <!-- The same layout as a document opened in its review row, only bigger: the file and its size, the actions top
         right, the whole page (`view=Fit`), then whatever the opening page keeps beside the document, such as an
         administrator's notes on it. No rules between the parts: the spacing separates them. -->
    <div class="flex flex-wrap items-center gap-3 px-6 pt-5 pb-4">
      <div class="min-w-48 flex-1">
        <RenamableName
          as="h2"
          :label="downloadName()"
          :renamable="renamable"
          text-class="text-modal-title font-bold break-all text-ink"
          testid="document-preview"
          @rename="(name: string) => emit('rename', name)"
        />
        <p v-if="metaLine" data-testid="document-preview-meta" class="truncate text-meta text-ink-muted">
          {{ metaLine }}
        </p>
      </div>
      <!-- The two actions stay together: on a narrow screen they move under the filename as a pair. -->
      <div class="flex shrink-0 items-center gap-3">
        <ControlButton icon="download" as="a"
          v-if="blobUrl"
          :href="blobUrl"
          :download="downloadName()"
          data-testid="document-preview-download"
        >
          {{ t('documentPreview.download') }}
        </ControlButton>
        <ControlButton variant="primary" icon="cross"
          type="button"
          autofocus
          data-testid="document-preview-close"
          @click="close"
        >
          {{ t('documentPreview.close') }}
        </ControlButton>
      </div>
    </div>

    <!-- What the document is, when the opening page lets it be set here too (the review's document kinds). -->
    <div v-if="$slots.tags" data-testid="document-preview-tags" class="shrink-0 px-6 pb-4">
      <slot name="tags" />
    </div>

    <p
      v-if="loadError"
      data-testid="document-preview-error"
      class="flex-1 p-6 text-body-sm text-danger"
    >
      {{ t('documentPreview.loadError') }}
    </p>
    <iframe
      v-else-if="isPdf && blobUrl"
      :src="`${blobUrl}#view=Fit`"
      data-testid="document-preview-frame"
      :title="t('documentPreview.title')"
      class="w-full min-h-0 flex-1 px-6"
    ></iframe>
    <div v-else-if="isImage && blobUrl" class="flex min-h-0 flex-1 items-start justify-center overflow-auto px-6">
      <img :src="blobUrl" data-testid="document-preview-image" :alt="t('documentPreview.title')" class="max-w-full" />
    </div>
    <div
      v-else-if="blobUrl"
      data-testid="document-preview-download-fallback"
      class="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-body-sm text-ink-secondary"
    >
      <p>{{ t('documentPreview.notPreviewable') }}</p>
    </div>

    <div v-if="$slots.notes" data-testid="document-preview-notes" class="max-h-80 shrink-0 overflow-y-auto px-6 pt-4 pb-6">
      <slot name="notes" />
    </div>
    <div v-else class="h-6 shrink-0"></div>
  </Dialog>
</template>
