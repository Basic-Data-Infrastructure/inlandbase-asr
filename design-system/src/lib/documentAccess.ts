import { onboardingDataSource } from '../data'
import { PDF_MIME_TYPE } from './pdfPicker'

/**
 * COMP-778: the one module owning blob object-URL lifetime for downloading and previewing documents. Before this
 * module, five views each called `onboardingDataSource.downloadDocument` (or the sibling `downloadImportTemplate`)
 * and `URL.createObjectURL` directly, with their own ad hoc revoke — one of them
 * (`TermsAndConditionsTab.vue`'s `viewTerms`) never revoked at all, leaking a blob URL on every click. Every caller
 * now goes through one of the three functions below, each of which owns its own safe revoke timing so a view never
 * has to get that part right on its own again.
 *
 * @apiNote Design decision (COMP-778's own open question — "record whether stores or the seam are the
 *          view-facing interface"): this module sits directly on the data seam (`onboardingDataSource`), not
 *          behind a Pinia store. The blob/object-URL lifetime this module owns is view-local, ephemeral UI state
 *          (a preview dialog's own `<iframe src>`, a one-shot download click) — never data another view or a
 *          store needs to read back, list, or keep in sync. A store exists to hold state multiple views/components
 *          share and react to; routing a single component's own transient blob URL through one would add an
 *          indirection with no reader on the other end. The seam stays the view-facing interface for this concern.
 */

async function fetchDocumentBlob(documentId: string): Promise<Blob> {
  return onboardingDataSource.downloadDocument(documentId)
}

export interface DocumentPreviewHandle {
  readonly url: string
  readonly isPdf: boolean
  /** A PNG or JPG, such as a screenshot of a video call: shown as the picture itself. */
  readonly isImage?: boolean
  /** The fetched blob's own byte size, for the preview modal's meta line. */
  readonly sizeBytes: number
  /** Revokes the object URL. The CALLER decides WHEN (typically on unmount/close); this module owns HOW. */
  revoke(): void
}

/**
 * Fetches `documentId` and hands back an object URL to preview it (an `<iframe>`/`<img>` `src`, or similar) plus
 * that URL's own revoke function. Used by `DocumentPreviewModal.vue` and the wizard's `StepComplete.vue` terms
 * preview — both own a dialog whose lifetime already has a clear close/unmount moment to revoke at.
 */
export async function openDocumentPreview(documentId: string): Promise<DocumentPreviewHandle> {
  const blob = await fetchDocumentBlob(documentId)
  const url = URL.createObjectURL(blob)
  return {
    url,
    isPdf: blob.type === PDF_MIME_TYPE,
    isImage: blob.type.startsWith('image/'),
    sizeBytes: blob.size,
    revoke: () => URL.revokeObjectURL(url),
  }
}

/**
 * Downloads `blob` as `fileName` via a temporary anchor click, and revokes once the browser has had a chance to
 * start the save. Revoking synchronously right after `.click()` can cancel the save before it starts in
 * Firefox/Safari — the `setTimeout` is deliberate, not a stray artefact.
 */
export function downloadBlobAs(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

/** Fetches `documentId` and downloads it as `fileName`, via {@link downloadBlobAs}'s safe-revoke mechanics. */
export async function downloadDocumentAs(documentId: string, fileName: string): Promise<void> {
  const blob = await fetchDocumentBlob(documentId)
  downloadBlobAs(blob, fileName)
}

/**
 * Fetches `documentId` and opens it in a new browser tab/window, titled `windowTitle` when the popup was not
 * blocked. COMP-778's actual leak: `TermsAndConditionsTab.vue`'s `viewTerms` created this exact object URL and
 * never revoked it at all. A new tab has no reliable same-origin unload hook this module can revoke on (unlike a
 * download click or a dialog's own close), so the revoke here is a generous delayed one — long enough for the tab
 * to have loaded the content, short enough not to accumulate indefinitely across repeated clicks.
 */
export async function openDocumentInNewTab(documentId: string, windowTitle?: string): Promise<Window | null> {
  const blob = await fetchDocumentBlob(documentId)
  const url = URL.createObjectURL(blob)
  const win = window.open(url, '_blank')
  if (win && windowTitle) {
    win.document.title = windowTitle
  }
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
  return win
}
