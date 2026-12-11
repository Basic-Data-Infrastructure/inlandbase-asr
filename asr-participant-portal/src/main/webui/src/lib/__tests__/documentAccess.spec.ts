import { afterEach, describe, expect, it, vi } from 'vitest'

import { onboardingDataSource } from '@/data'
import { downloadBlobAs, downloadDocumentAs, openDocumentInNewTab, openDocumentPreview } from '@/lib/documentAccess'

// COMP-778: the one module owning blob object-URL lifetime for downloading and
// previewing documents.
describe('documentAccess', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  describe('openDocumentPreview', () => {
    it('fetches the document and returns a preview handle carrying the object URL', async () => {
      const pdf = new Blob(['%PDF-mock'], { type: 'application/pdf' })
      vi.spyOn(onboardingDataSource, 'downloadDocument').mockResolvedValue(pdf)
      const createObjectURL = vi.fn(() => 'blob:mock-preview')
      const revokeObjectURL = vi.fn()
      vi.stubGlobal('URL', { ...URL, createObjectURL, revokeObjectURL })

      const handle = await openDocumentPreview('doc-1')

      expect(onboardingDataSource.downloadDocument).toHaveBeenCalledWith('doc-1')
      expect(handle.url).toBe('blob:mock-preview')
      expect(handle.isPdf).toBe(true)
      expect(revokeObjectURL).not.toHaveBeenCalled()

      handle.revoke()

      expect(revokeObjectURL).toHaveBeenCalledTimes(1)
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-preview')
    })

    it('reports isPdf false for a non-PDF document', async () => {
      const zip = new Blob(['PK'], { type: 'application/zip' })
      vi.spyOn(onboardingDataSource, 'downloadDocument').mockResolvedValue(zip)
      vi.stubGlobal('URL', { ...URL, createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() })

      const handle = await openDocumentPreview('doc-2')

      expect(handle.isPdf).toBe(false)
    })

    it('revoke is idempotent-safe to call more than once — callers that both close and unmount never double-fault', async () => {
      vi.spyOn(onboardingDataSource, 'downloadDocument').mockResolvedValue(new Blob())
      const revokeObjectURL = vi.fn()
      vi.stubGlobal('URL', { ...URL, createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL })

      const handle = await openDocumentPreview('doc-3')
      handle.revoke()
      handle.revoke()

      expect(revokeObjectURL).toHaveBeenCalledTimes(2)
      expect(revokeObjectURL).toHaveBeenNthCalledWith(1, 'blob:x')
      expect(revokeObjectURL).toHaveBeenNthCalledWith(2, 'blob:x')
    })
  })

  describe('downloadBlobAs', () => {
    it('clicks a temporary anchor with the object URL and the given filename, then revokes on a deferred tick', () => {
      vi.useFakeTimers()
      const createObjectURL = vi.fn(() => 'blob:mock-download')
      const revokeObjectURL = vi.fn()
      vi.stubGlobal('URL', { ...URL, createObjectURL, revokeObjectURL })
      const click = vi.fn()
      const anchor = { href: '', download: '', click } as unknown as HTMLAnchorElement
      vi.spyOn(document, 'createElement').mockReturnValue(anchor)

      downloadBlobAs(new Blob(['x']), 'evidence.pdf')

      expect(anchor.href).toBe('blob:mock-download')
      expect(anchor.download).toBe('evidence.pdf')
      expect(click).toHaveBeenCalledTimes(1)
      // Not revoked synchronously: revoking right after click() can cancel
      // the save before it starts in Firefox/Safari.
      expect(revokeObjectURL).not.toHaveBeenCalled()

      vi.runAllTimers()

      expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-download')
      vi.useRealTimers()
    })
  })

  describe('downloadDocumentAs', () => {
    it('fetches the document then downloads it via downloadBlobAs mechanics', async () => {
      vi.useFakeTimers()
      const pdf = new Blob(['%PDF-mock'], { type: 'application/pdf' })
      vi.spyOn(onboardingDataSource, 'downloadDocument').mockResolvedValue(pdf)
      vi.stubGlobal('URL', {
        ...URL,
        createObjectURL: vi.fn(() => 'blob:mock-doc-download'),
        revokeObjectURL: vi.fn(),
      })
      const click = vi.fn()
      const anchor = { href: '', download: '', click } as unknown as HTMLAnchorElement
      vi.spyOn(document, 'createElement').mockReturnValue(anchor)

      await downloadDocumentAs('doc-4', 'volmacht.pdf')

      expect(onboardingDataSource.downloadDocument).toHaveBeenCalledWith('doc-4')
      expect(anchor.download).toBe('volmacht.pdf')
      expect(click).toHaveBeenCalledTimes(1)
      vi.useRealTimers()
    })
  })

  describe('openDocumentInNewTab', () => {
    // COMP-778: the exact leak this ticket fixes — TermsAndConditionsTab.vue's
    // old `viewTerms` created this object URL and never revoked it at all.
    it('fetches the document, opens it in a new tab, titles the window, and eventually revokes', async () => {
      vi.useFakeTimers()
      const pdf = new Blob(['%PDF-mock'], { type: 'application/pdf' })
      vi.spyOn(onboardingDataSource, 'downloadDocument').mockResolvedValue(pdf)
      const revokeObjectURL = vi.fn()
      vi.stubGlobal('URL', { ...URL, createObjectURL: vi.fn(() => 'blob:mock-tab'), revokeObjectURL })
      const fakeWindow = { document: { title: '' } } as unknown as Window
      const windowOpen = vi.spyOn(window, 'open').mockReturnValue(fakeWindow)

      const win = await openDocumentInNewTab('doc-5', 'Terms v1.0.pdf')

      expect(onboardingDataSource.downloadDocument).toHaveBeenCalledWith('doc-5')
      expect(windowOpen).toHaveBeenCalledWith('blob:mock-tab', '_blank')
      expect(win).toBe(fakeWindow)
      expect(fakeWindow.document.title).toBe('Terms v1.0.pdf')
      expect(revokeObjectURL).not.toHaveBeenCalled()

      vi.runAllTimers()

      expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-tab')
      vi.useRealTimers()
    })

    it('never throws when the popup was blocked (window.open returns null)', async () => {
      vi.spyOn(onboardingDataSource, 'downloadDocument').mockResolvedValue(new Blob())
      vi.stubGlobal('URL', { ...URL, createObjectURL: vi.fn(() => 'blob:mock-blocked'), revokeObjectURL: vi.fn() })
      vi.spyOn(window, 'open').mockReturnValue(null)

      await expect(openDocumentInNewTab('doc-6', 'Terms.pdf')).resolves.toBeNull()
    })
  })
})
