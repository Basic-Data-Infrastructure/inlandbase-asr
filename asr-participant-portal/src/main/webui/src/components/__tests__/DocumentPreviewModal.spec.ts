import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import PrimeVue from 'primevue/config'

import DocumentPreviewModal from '@/components/DocumentPreviewModal.vue'
import { i18n } from '@/i18n'
import { onboardingDataSource } from '@/data'

/**
 * The shared preview modal, reachable from both the wizard's upload
 * step and the member-portal status page. A blob fetched through the
 * data-source seam, rendered inline for a PDF, plus dismissal (close button /
 * backdrop / Escape) and focus restore to whichever element opened it.
 *
 * It is a PrimeVue Dialog, which teleports its content to `document.body` —
 * `wrapper.find` cannot see across that Teleport boundary, so every DOM
 * assertion below is a plain `document.querySelector` instead.
 */

function modal() {
  return document.querySelector<HTMLElement>('[data-testid="document-preview-modal"]')
}
function backdrop() {
  return document.querySelector<HTMLElement>('[data-testid="document-preview-backdrop"]')
}
function closeButton() {
  return document.querySelector<HTMLElement>('[data-testid="document-preview-close"]')
}

// Zero-duration transitions still resolve via a real double
// requestAnimationFrame (see StatusGuidePanel.spec.ts), not a 0ms setTimeout.
async function settle() {
  await flushPromises()
  await new Promise((resolve) => setTimeout(resolve, 50))
  await flushPromises()
}

function mountModal(documentId = 'doc-1', fileName = 'volmacht.pdf') {
  const trigger = document.createElement('button')
  document.body.appendChild(trigger)
  trigger.focus()

  const wrapper = mount(DocumentPreviewModal, {
    props: { documentId, fileName },
    attachTo: document.body,
    global: { plugins: [i18n, PrimeVue], stubs: { transition: false } },
  })
  return { wrapper, trigger }
}

describe('DocumentPreviewModal', () => {
  beforeEach(() => {
    i18n.global.locale.value = 'en-GB'
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    document.body.innerHTML = ''
  })

  it('renders a PDF inline in an iframe with viewer chrome (download + close controls)', async () => {
    const pdf = new Blob(['%PDF-mock'], { type: 'application/pdf' })
    vi.spyOn(onboardingDataSource, 'downloadDocument').mockResolvedValue(pdf)
    const createObjectURL = vi.fn(() => 'blob:mock-doc')
    const revokeObjectURL = vi.fn()
    vi.stubGlobal('URL', { ...URL, createObjectURL, revokeObjectURL })

    mountModal()
    await settle()

    expect(
      document.querySelector('[data-testid="document-preview-frame"]')?.getAttribute('src'),
    ).toBe('blob:mock-doc')
    expect(document.querySelector('[data-testid="document-preview-download-fallback"]')).toBeNull()
    expect(
      document.querySelector('[data-testid="document-preview-download"]')?.getAttribute('download'),
    ).toBe('volmacht.pdf')
    expect(closeButton()).not.toBeNull()
  })

  it('caps the modal at 540px and shows a file-type badge, filename and meta line in the header (2026-08-31 design drop)', async () => {
    const pdf = new Blob(['%PDF-mock'.repeat(200)], { type: 'application/pdf' })
    vi.spyOn(onboardingDataSource, 'downloadDocument').mockResolvedValue(pdf)
    vi.stubGlobal('URL', { ...URL, createObjectURL: vi.fn(() => 'blob:mock-doc'), revokeObjectURL: vi.fn() })

    mountModal('doc-1', 'volmacht.pdf')
    await settle()

    expect([...modal()!.classList]).toContain('max-w-[540px]')
    expect(document.querySelector('[data-testid="document-preview-type-badge"]')?.textContent).toBe('PDF')
    expect(modal()!.textContent).toContain('volmacht.pdf')
    const meta = document.querySelector('[data-testid="document-preview-meta"]')
    expect(meta).not.toBeNull()
    expect(meta!.textContent).toContain('PDF')
    expect(meta!.textContent).toMatch(/\d/)
  })

  it('renders Download and Close in a footer, not the header', async () => {
    const pdf = new Blob(['%PDF-mock'], { type: 'application/pdf' })
    vi.spyOn(onboardingDataSource, 'downloadDocument').mockResolvedValue(pdf)
    vi.stubGlobal('URL', { ...URL, createObjectURL: vi.fn(() => 'blob:mock-doc'), revokeObjectURL: vi.fn() })

    mountModal()
    await settle()

    const download = document.querySelector('[data-testid="document-preview-download"]')
    const close = closeButton()
    const header = document.querySelector('[data-testid="document-preview-type-badge"]')!.closest('div')!
    expect(header.contains(download)).toBe(false)
    expect(header.contains(close)).toBe(false)
  })

  it('rounds the footer bar with the modal radius token, not an arbitrary literal', async () => {
    const pdf = new Blob(['%PDF-mock'], { type: 'application/pdf' })
    vi.spyOn(onboardingDataSource, 'downloadDocument').mockResolvedValue(pdf)
    vi.stubGlobal('URL', { ...URL, createObjectURL: vi.fn(() => 'blob:mock-doc'), revokeObjectURL: vi.fn() })

    mountModal()
    await settle()

    const footer = closeButton()!.parentElement!
    expect(footer.classList).toContain('rounded-b-modal')
    expect(footer.className).not.toMatch(/rounded-b-\[/)
  })

  it('degrades to a download panel instead of an inline render for a non-previewable type', async () => {
    const zip = new Blob(['PK-mock'], { type: 'application/zip' })
    vi.spyOn(onboardingDataSource, 'downloadDocument').mockResolvedValue(zip)
    vi.stubGlobal('URL', { ...URL, createObjectURL: vi.fn(() => 'blob:mock-zip'), revokeObjectURL: vi.fn() })

    mountModal()
    await settle()

    expect(document.querySelector('[data-testid="document-preview-frame"]')).toBeNull()
    expect(document.querySelector('[data-testid="document-preview-download-fallback"]')).not.toBeNull()
  })

  // The two tests below pin the same line for the same reason. The pt `content` wrapper is
  // `p-0` (see the sizing test further down), which strips Aura's `padding: 0 1.25rem
  // 1.25rem` off the panel — deliberate, because that padding is what left a dead strip
  // below the PDF. It is safe only because each panel that replaces the iframe carries its
  // own inset. Delete the `p-6` from either and its text runs to the modal edge with every
  // other assertion here still green, including the `p-0` one.
  it('keeps its own inset on the non-previewable panel, since the wrapper has none', async () => {
    const zip = new Blob(['PK-mock'], { type: 'application/zip' })
    vi.spyOn(onboardingDataSource, 'downloadDocument').mockResolvedValue(zip)
    vi.stubGlobal('URL', { ...URL, createObjectURL: vi.fn(() => 'blob:mock-zip'), revokeObjectURL: vi.fn() })

    mountModal()
    await settle()

    const fallback = document.querySelector<HTMLElement>(
      '[data-testid="document-preview-download-fallback"]',
    )
    expect(fallback).not.toBeNull()
    expect([...fallback!.classList]).toContain('p-6')
  })

  it('keeps its own inset on the load-error panel, since the wrapper has none', async () => {
    vi.spyOn(onboardingDataSource, 'downloadDocument').mockRejectedValue(new Error('unreadable'))

    mountModal()
    await settle()

    const error = document.querySelector<HTMLElement>('[data-testid="document-preview-error"]')
    expect(error).not.toBeNull()
    expect([...error!.classList]).toContain('p-6')
  })

  // COMP-778: the object URL this modal previews through is fetched and owned by
  // `lib/documentAccess.ts`'s `openDocumentPreview` now, not created here directly — this
  // pins that its `revoke()` is actually called (through this component's own
  // `onBeforeUnmount`) once the modal is torn down, the regression `DocumentPreviewModal`'s
  // unrevoked-object-URL defect needs.
  it('revokes the object URL, via the documentAccess module, once unmounted', async () => {
    vi.spyOn(onboardingDataSource, 'downloadDocument').mockResolvedValue(
      new Blob(['%PDF-mock'], { type: 'application/pdf' }),
    )
    const revokeObjectURL = vi.fn()
    vi.stubGlobal('URL', { ...URL, createObjectURL: vi.fn(() => 'blob:mock-doc'), revokeObjectURL })

    const { wrapper } = mountModal()
    await settle()

    expect(revokeObjectURL).not.toHaveBeenCalled()

    wrapper.unmount()

    expect(revokeObjectURL).toHaveBeenCalledTimes(1)
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-doc')
  })

  it('emits close when the close button is clicked', async () => {
    vi.spyOn(onboardingDataSource, 'downloadDocument').mockResolvedValue(
      new Blob(['%PDF-mock'], { type: 'application/pdf' }),
    )
    vi.stubGlobal('URL', { ...URL, createObjectURL: vi.fn(() => 'blob:mock-doc'), revokeObjectURL: vi.fn() })

    const { wrapper } = mountModal()
    await settle()

    closeButton()!.click()
    await flushPromises()

    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('emits close when the backdrop is clicked', async () => {
    vi.spyOn(onboardingDataSource, 'downloadDocument').mockResolvedValue(
      new Blob(['%PDF-mock'], { type: 'application/pdf' }),
    )
    vi.stubGlobal('URL', { ...URL, createObjectURL: vi.fn(() => 'blob:mock-doc'), revokeObjectURL: vi.fn() })

    const { wrapper } = mountModal()
    await settle()

    // PrimeVue's dismissableMask judges by where the mousedown originated
    // (index.mjs onMaskMouseDown/onMaskMouseUp), not by a plain `click` — a
    // synthetic `.click()` fires neither, so the mask press/release must be
    // dispatched explicitly, both targeting the mask itself.
    backdrop()!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    backdrop()!.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
    await flushPromises()

    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('does not emit close for a text-selection drag released on the backdrop', async () => {
    vi.spyOn(onboardingDataSource, 'downloadDocument').mockResolvedValue(
      new Blob(['%PDF-mock'], { type: 'application/pdf' }),
    )
    vi.stubGlobal('URL', { ...URL, createObjectURL: vi.fn(() => 'blob:mock-doc'), revokeObjectURL: vi.fn() })

    const { wrapper } = mountModal()
    await settle()

    // A drag-to-select gesture starts inside the dialog body and is released
    // over the mask once the pointer leaves the dialog. PrimeVue's
    // dismissableMask only closes when the mousedown itself targeted the
    // mask (see the previous test) — it must not close here.
    modal()!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    backdrop()!.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
    await flushPromises()

    expect(wrapper.emitted('close')).toBeUndefined()
  })

  it('emits close on Escape', async () => {
    vi.spyOn(onboardingDataSource, 'downloadDocument').mockResolvedValue(
      new Blob(['%PDF-mock'], { type: 'application/pdf' }),
    )
    vi.stubGlobal('URL', { ...URL, createObjectURL: vi.fn(() => 'blob:mock-doc'), revokeObjectURL: vi.fn() })

    const { wrapper } = mountModal()
    await settle()

    // PrimeVue's Escape handler is bound on `document` and matches on
    // `event.code`, not `event.key` alone (primevue/dialog's onKeyDown).
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }),
    )
    await flushPromises()

    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  // COMP-788: the title carries the named `text-modal-title` token, not the
  // arbitrary `text-[17px]` literal swept off this file.
  it('renders the title with the named type-scale token, not the arbitrary literal', async () => {
    vi.spyOn(onboardingDataSource, 'downloadDocument').mockResolvedValue(
      new Blob(['%PDF-mock'], { type: 'application/pdf' }),
    )
    vi.stubGlobal('URL', { ...URL, createObjectURL: vi.fn(() => 'blob:mock-doc'), revokeObjectURL: vi.fn() })

    mountModal()
    await settle()

    const title = modal()!.querySelector('h2')!
    expect(title.className).toContain('text-modal-title')
    expect(title.className).not.toContain('text-[17px]')
  })

  // COMP-1160: the PDF iframe grows to fill the panel instead of leaving dead
  // space below it. PrimeVue's `.p-dialog-content` pass-through wrapper is a
  // flex ITEM (flex-grow: 1) but not itself a flex CONTAINER, so the iframe's
  // own `flex-1` had no effect until the wrapper was made `flex flex-col`.
  it('sizes the content wrapper and PDF frame to fill the panel, with a viewport-relative height cap', async () => {
    vi.spyOn(onboardingDataSource, 'downloadDocument').mockResolvedValue(
      new Blob(['%PDF-mock'], { type: 'application/pdf' }),
    )
    vi.stubGlobal('URL', { ...URL, createObjectURL: vi.fn(() => 'blob:mock-doc'), revokeObjectURL: vi.fn() })

    mountModal()
    await settle()

    // classList.contains matches whole tokens. className.toContain would not:
    // 'flex' is a substring of the co-present 'flex-col' and 'flex-1', so a
    // substring assertion still passes after the bare 'flex' token — the one
    // that makes the wrapper a flex CONTAINER, and the whole fix — is deleted.
    const content = document.querySelector<HTMLElement>('.p-dialog-content')
    expect(content).not.toBeNull()
    expect([...content!.classList]).toEqual(
      expect.arrayContaining(['flex', 'flex-col', 'min-h-0', 'h-full', 'p-0']),
    )

    const frame = document.querySelector('[data-testid="document-preview-frame"]')!
    expect([...frame.classList]).toEqual(
      expect.arrayContaining(['flex-1', 'min-h-0', 'w-full']),
    )

    expect([...modal()!.classList]).toContain('max-h-[90vh]')
  })

  it('moves focus into the dialog when opened, and returns it to the opener once closed', async () => {
    vi.spyOn(onboardingDataSource, 'downloadDocument').mockResolvedValue(
      new Blob(['%PDF-mock'], { type: 'application/pdf' }),
    )
    vi.stubGlobal('URL', { ...URL, createObjectURL: vi.fn(() => 'blob:mock-doc'), revokeObjectURL: vi.fn() })

    const { wrapper, trigger } = mountModal()
    await settle()

    expect(modal()!.contains(document.activeElement)).toBe(true)

    wrapper.unmount()

    expect(document.activeElement).toBe(trigger)
  })

  it.each([
    ['en-GB', 'PDF · 1.5 MB'],
    ['nl-NL', 'PDF · 1,5 MB'],
    ['de-DE', 'PDF · 1,5 MB'],
  ])('writes the size in the %s number format on the meta line', async (locale, expected) => {
    i18n.global.locale.value = locale as 'en-GB'
    const pdf = new Blob([new Uint8Array(1572864)], { type: 'application/pdf' })
    vi.spyOn(onboardingDataSource, 'downloadDocument').mockResolvedValue(pdf)
    vi.stubGlobal('URL', { ...URL, createObjectURL: vi.fn(() => 'blob:mock-doc'), revokeObjectURL: vi.fn() })

    mountModal()
    await settle()

    expect(document.querySelector('[data-testid="document-preview-meta"]')?.textContent?.trim()).toBe(expected)
  })
})
