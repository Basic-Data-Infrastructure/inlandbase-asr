import { ref, type Ref } from 'vue'

import { downloadDocumentAs } from '../lib/documentAccess'

/**
 * Whatever a caller needs {@link useDocumentPreview} to preview or download: an evidence-backed row's
 * `documentId` and the file name to preview/save it under. `DocumentRow` (`@/views/participant/profileRows`)
 * satisfies this shape; a caller with a different row type only needs these two fields.
 */
export interface DocumentPreviewSource {
  documentId: string
  name: string
}

/**
 * The preview/download wiring shared by every screen that renders a Documents-tab-like row list —
 * the preview refs, `open`, `close` and the download-a-row behaviour including its error handling — so
 * a screen owns none of it locally and a fix here reaches every consumer.
 */
export interface UseDocumentPreview {
  /** `null` when no preview is open. */
  previewDocumentId: Ref<string | null>
  previewDocumentName: Ref<string>
  /** Opens the preview modal for `document` — the caller still gates the View/Download buttons themselves. */
  open(document: DocumentPreviewSource): void
  close(): void
  /**
   * Downloads `document` straight to disk, without opening the preview modal {@link open} does. A rejected
   * fetch is logged and swallowed, matching the previous per-screen behaviour: a failed download must not
   * leave the preview open or throw into the click handler.
   */
  download(document: DocumentPreviewSource): Promise<void>
}

export function useDocumentPreview(): UseDocumentPreview {
  const previewDocumentId = ref<string | null>(null)
  const previewDocumentName = ref('')

  function open(document: DocumentPreviewSource) {
    previewDocumentId.value = document.documentId
    previewDocumentName.value = document.name
  }

  function close() {
    previewDocumentId.value = null
  }

  async function download(document: DocumentPreviewSource) {
    try {
      await downloadDocumentAs(document.documentId, document.name)
    } catch (error) {
      console.error('Failed to download document', error)
    }
  }

  return { previewDocumentId, previewDocumentName, open, close, download }
}
