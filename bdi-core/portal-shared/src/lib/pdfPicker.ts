import { ref, watch, type WatchSource } from 'vue'

/** The one file type an applicant's document upload accepts. */
export const PDF_MIME_TYPE = 'application/pdf'

/**
 * Whether `file` reports itself as a PDF. A file input's `accept` is only a
 * picker hint — a drag-drop or a "show all files" pick bypasses it — so every
 * upload re-checks the type before sending.
 */
export function isPdf(file: File): boolean {
  return file.type === PDF_MIME_TYPE
}

/**
 * The state behind a single-PDF upload card: a hidden file input, the chosen
 * file, and the name of the last rejected non-PDF pick. The picker clears
 * once `uploadedCount` grows, so a landed upload leaves the card ready for
 * the next document while a failed one keeps its file for a retry.
 */
export function usePdfPicker(uploadedCount: WatchSource<number>) {
  const fileInput = ref<HTMLInputElement | null>(null)
  const selectedFile = ref<File | null>(null)
  const invalidFileName = ref<string | null>(null)

  function onFileChange(event: Event) {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0] ?? null
    if (file && !isPdf(file)) {
      invalidFileName.value = file.name
      selectedFile.value = null
      input.value = ''
      return
    }
    invalidFileName.value = null
    selectedFile.value = file
  }

  /** Drops the pending choice, resetting the input so the same file can be picked again. */
  function clearSelection() {
    selectedFile.value = null
    if (fileInput.value) fileInput.value.value = ''
  }

  watch(uploadedCount, (count, previous) => {
    if (count > previous) clearSelection()
  })

  return { fileInput, selectedFile, invalidFileName, onFileChange, clearSelection }
}
