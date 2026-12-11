import { describe, expect, it, vi } from 'vitest'

import { onboardingDataSource } from '@/data'

import { useDocumentPreview } from '@/composables/useDocumentPreview'

/**
 * The document preview/download wiring shared by ParticipantDetailView,
 * ParticipantProfileView and (partially) RequestDetailsView. Tested directly
 * at the composable seam — open/close/download — rather than through any one
 * screen, so a regression here shows up wherever it is actually exercised.
 */
describe('useDocumentPreview', () => {
  const row = { documentId: 'doc-1', name: 'passport.pdf' }

  it('open sets the preview id and name from the given row', () => {
    const { previewDocumentId, previewDocumentName, open } = useDocumentPreview()

    open(row)

    expect(previewDocumentId.value).toBe('doc-1')
    expect(previewDocumentName.value).toBe('passport.pdf')
  })

  it('close clears the preview id', () => {
    const { previewDocumentId, open, close } = useDocumentPreview()
    open(row)

    close()

    expect(previewDocumentId.value).toBeNull()
  })

  it('download fetches the row document and saves it under the row name', async () => {
    const downloadSpy = vi
      .spyOn(onboardingDataSource, 'downloadDocument')
      .mockResolvedValue(new Blob(['bytes'], { type: 'application/pdf' }))
    vi.stubGlobal('URL', { ...URL, createObjectURL: vi.fn(() => 'blob:mock-doc'), revokeObjectURL: vi.fn() })
    const anchor = document.createElement('a')
    const clickSpy = vi.spyOn(anchor, 'click')
    vi.spyOn(document, 'createElement').mockReturnValue(anchor)
    const { download } = useDocumentPreview()

    await download(row)

    expect(downloadSpy).toHaveBeenCalledWith('doc-1')
    expect(anchor.download).toBe('passport.pdf')
    expect(clickSpy).toHaveBeenCalled()
  })

  it('swallows a rejected download without leaving the preview open', async () => {
    vi.spyOn(onboardingDataSource, 'downloadDocument').mockRejectedValue(new Error('boom'))
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { previewDocumentId, download } = useDocumentPreview()

    await expect(download(row)).resolves.toBeUndefined()

    expect(previewDocumentId.value).toBeNull()
    expect(consoleErrorSpy).toHaveBeenCalled()
  })
})
