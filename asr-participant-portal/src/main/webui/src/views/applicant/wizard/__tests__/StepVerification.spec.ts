import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import PrimeVue from 'primevue/config'

import StepVerification from '../StepVerification.vue'
import { i18n } from '@/i18n'
import { fullPageNavigate } from '@/lib/navigation'
import { onboardingDataSource } from '@/data'
import { STOCK_PREFIX } from '@/__tests__/responsiveContract'
import * as wire from '@/data/mock/wire'

/**
 * Wizard Step-2 verification UI (prototype frame m_eherk). These
 * tests pin the two verification paths and the three step-up outcome
 * renderings, and — above all — that Step 2 never gates the applicant's
 * progress (D6 decision 5). The eHerkenning path is asserted through the
 * full-page navigation seam (never a fetch), because the OIDC idp_link dance
 * must own the whole page.
 */
vi.mock('@/lib/navigation', () => ({ fullPageNavigate: vi.fn() }))
const navigateMock = vi.mocked(fullPageNavigate)

const REQUEST_ID = '11111111-1111-1111-1111-111111111111'
const LINK_START = `/link/${REQUEST_ID}`

// Every wrapper mounted below — via mountStep or the one ad-hoc `mount` call
// — is tracked here and unmounted in afterEach; some tests mount more than
// once (e.g. the BE/DE loop). Leaving a wrapper attached leaks its
// document-level listeners into every later test in the file, per the
// pattern in StatusGuidePanel.spec.ts.
let mountedWrappers: VueWrapper[] = []

// The parent (ApplicationWizardView) always resolves `country` to a real
// intake country, falling back to 'NL' when the request carries none — so
// tests that are not exercising the country gate itself mount with that same
// default, matching what the component sees in production.
function mountStep(props: Record<string, unknown> = {}) {
  const wrapper = mount(StepVerification, {
    props: {
      requestId: REQUEST_ID,
      identifierId: 'aaaa1111-0000-0000-0000-000000000001',
      country: 'NL',
      ...props,
    },
    global: { plugins: [i18n, PrimeVue] },
    attachTo: document.body,
  })
  mountedWrappers.push(wrapper)
  return wrapper
}

describe('StepVerification', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    i18n.global.locale.value = 'en-GB'
  })

  afterEach(() => {
    mountedWrappers.forEach((wrapper) => wrapper.unmount())
    mountedWrappers = []
    // Unmount BEFORE unstubbing: a still-open DocumentPreviewModal's
    // onBeforeUnmount calls URL.revokeObjectURL, which only exists while a
    // test's own vi.stubGlobal('URL', ...) is still in effect.
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })

  it('starts the eHerkenning step-up with a full-page navigation to the BFF /link path', async () => {
    const wrapper = mountStep()

    await wrapper.get('[data-testid="eherkenning-start"]').trigger('click')

    expect(navigateMock).toHaveBeenCalledWith(LINK_START)
  })

  it('renders the matched outcome as a KvK-number-confirmed state carrying the assurance level', () => {
    const wrapper = mountStep({ matched: true, assuranceLevel: 'EH3' })

    const matched = wrapper.get('[data-testid="stepup-matched"]')
    expect(matched.text()).toContain('KvK number confirmed')
    expect(matched.text()).toContain('EH3')
    expect(wrapper.find('[data-testid="stepup-mismatch"]').exists()).toBe(false)
  })

  it('ignores stepUpOutcome=matched when the request carries no matched evidence', () => {
    const wrapper = mountStep({ stepUpOutcome: 'matched' })

    expect(wrapper.find('[data-testid="stepup-matched"]').exists()).toBe(false)
  })

  it('words the matched outcome in Dutch', () => {
    i18n.global.locale.value = 'nl-NL'
    const wrapper = mountStep({ matched: true, assuranceLevel: 'EH3' })

    expect(wrapper.get('[data-testid="stepup-matched"]').text()).toContain('KvK-nummer bevestigd')
  })

  it('renders the mismatch outcome as a distinct mismatch state', () => {
    const wrapper = mountStep({ stepUpOutcome: 'mismatch' })

    expect(wrapper.find('[data-testid="stepup-mismatch"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="stepup-matched"]').exists()).toBe(false)
  })

  it('renders the abandoned outcome as a retry state that restarts the step-up', async () => {
    const wrapper = mountStep({ stepUpOutcome: 'abandoned' })

    expect(wrapper.find('[data-testid="stepup-abandoned"]').exists()).toBe(true)
    await wrapper.get('[data-testid="stepup-retry"]').trigger('click')
    expect(navigateMock).toHaveBeenCalledWith(LINK_START)
  })

  it('renders the insufficient-assurance outcome as its own refusal, with no abandoned block or retry', () => {
    const wrapper = mountStep({ stepUpOutcome: 'insufficient-assurance' })

    const block = wrapper.get('[data-testid="stepup-insufficient-assurance"]')
    expect(block.get('h2').text()).toBe("This eHerkenning account's assurance level is too low")
    expect(block.get('p').text()).toBe(
      'Verifying your organisation needs eHerkenning at assurance level 3 (substantial) or higher. ' +
        'The account you signed in with has a lower level, so nothing was verified. ' +
        'Use an account at level 3 or higher, or upload documents instead.',
    )
    expect(wrapper.find('[data-testid="stepup-abandoned"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="stepup-retry"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="verification-tiles"]').exists()).toBe(true)
  })

  it('renders the missing-kvk outcome as a red mismatch-styled refusal, with no retry, abandoned or mismatch block', () => {
    const wrapper = mountStep({ stepUpOutcome: 'missing-kvk', organisation: 'Acme B.V.' })

    const block = wrapper.get('[data-testid="stepup-missing-kvk"]')
    expect(block.get('h2').text()).toBe('The eHerkenning account does not belong to Acme B.V.')
    expect(block.text()).toContain(
      'nothing was verified. Try again with an account for Acme B.V., or upload documents instead.',
    )
    expect(block.classes()).toEqual(expect.arrayContaining(['border-status-rejected-soft', 'bg-status-rejected-soft']))
    expect(block.get('h2').classes()).toContain('text-status-rejected')
    expect(wrapper.find('[data-testid="stepup-retry"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="stepup-abandoned"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="stepup-mismatch"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="verification-tiles"]').exists()).toBe(true)
  })

  // All four outcome titles carry the named `text-panel-title` token, not an
  // arbitrary `text-[16px]` literal.
  it('renders every outcome title with text-panel-title, not the arbitrary literal', () => {
    const matchedTitle = mountStep({ matched: true, assuranceLevel: 'EH3' })
      .get('[data-testid="stepup-matched"] h2')
    expect(matchedTitle.classes()).toContain('text-panel-title')
    expect(matchedTitle.classes()).not.toContain('text-[16px]')

    const mismatchTitle = mountStep({ stepUpOutcome: 'mismatch' }).get('[data-testid="stepup-mismatch"] h2')
    expect(mismatchTitle.classes()).toContain('text-panel-title')
    expect(mismatchTitle.classes()).not.toContain('text-[16px]')

    const abandonedTitle = mountStep({ stepUpOutcome: 'abandoned' }).get('[data-testid="stepup-abandoned"] h2')
    expect(abandonedTitle.classes()).toContain('text-panel-title')
    expect(abandonedTitle.classes()).not.toContain('text-[16px]')

    const insufficientAssuranceTitle = mountStep({ stepUpOutcome: 'insufficient-assurance' })
      .get('[data-testid="stepup-insufficient-assurance"] h2')
    expect(insufficientAssuranceTitle.classes()).toContain('text-panel-title')
    expect(insufficientAssuranceTitle.classes()).not.toContain('text-[16px]')
  })

  it('emits the chosen file when a verification document is uploaded (volmacht branch)', async () => {
    const wrapper = mountStep()
    const file = new File(['pdf'], 'volmacht.pdf', { type: 'application/pdf' })

    const input = wrapper.get('[data-testid="evidence-file"]')
    Object.defineProperty(input.element, 'files', { value: [file] })
    await input.trigger('change')
    await wrapper.get('[data-testid="evidence-upload"]').trigger('click')

    expect(wrapper.emitted('upload')?.[0]).toEqual([file])
  })

  it('offers a separate register-extract upload when a KBO number is the target, emitting its own event', async () => {
    const wrapper = mountStep({ registerExtractIdentifierId: 'id-kbo' })
    const file = new File(['pdf'], 'uittreksel.pdf', { type: 'application/pdf' })

    const card = wrapper.get('[data-testid="register-extract-upload"]')
    const input = card.get('[data-testid="register-extract-file"]')
    Object.defineProperty(input.element, 'files', { value: [file] })
    await input.trigger('change')
    await card.get('[data-testid="register-extract-submit"]').trigger('click')

    expect(wrapper.emitted('uploadRegisterExtract')?.[0]).toEqual([file])
    expect(wrapper.emitted('upload')).toBeUndefined()
  })

  it('offers no register-extract upload without a KBO target (NL, DE)', () => {
    const wrapper = mountStep()

    expect(wrapper.find('[data-testid="register-extract-upload"]').exists()).toBe(false)
  })

  it('lists the register extracts already on file in their own card, not as verification documents', () => {
    const wrapper = mountStep({
      registerExtractIdentifierId: 'id-kbo',
      registerExtracts: [
        { id: 'ev-x', type: 'RegisterExtractDocument', details: { fileName: 'uittreksel.pdf' } },
      ],
    })

    expect(wrapper.get('[data-testid="register-extract-upload"]').text()).toContain('uittreksel.pdf')
    expect(wrapper.find('[data-testid="evidence-uploaded"]').exists()).toBe(false)
  })

  it('lists the documents already on file by name', () => {
    const wrapper = mountStep({
      documents: [
        { id: 'ev-1', type: 'Mandate', details: { fileName: 'volmacht.pdf' } },
        { id: 'ev-2', type: 'Mandate', details: { fileName: 'uittreksel.pdf' } },
      ],
    })

    expect(wrapper.find('[data-testid="evidence-uploaded"]').exists()).toBe(true)
    const names = wrapper
      .findAll('[data-testid="evidence-document"]')
      .map((item) => item.text())
    expect(names).toEqual(['volmacht.pdf', 'uittreksel.pdf'])
  })

  it('flags a Rejected document slot as "Needs replacing", and no other slot', () => {
    const wrapper = mountStep({
      documents: [
        { id: 'ev-1', type: 'Mandate', details: { fileName: 'volmacht.pdf' }, validationStatus: 'Rejected' },
        { id: 'ev-2', type: 'Mandate', details: { fileName: 'uittreksel.pdf' }, validationStatus: 'Approved' },
      ],
    })

    const flags = wrapper.findAll('[data-testid="evidence-document-flag"]')
    expect(flags.length).toBe(1)
    expect(flags[0].text()).toBe('Needs replacing')

    const items = wrapper.findAll('[data-testid="evidence-document"]')
    expect(items[0].element.closest('li')?.querySelector('[data-testid="evidence-document-flag"]')).not.toBeNull()
    expect(items[1].element.closest('li')?.querySelector('[data-testid="evidence-document-flag"]')).toBeNull()
  })

  it('does not flag a Rejected document once superseded by a replacement', () => {
    const wrapper = mountStep({
      documents: [
        {
          id: 'ev-1',
          type: 'Mandate',
          details: { fileName: 'volmacht.pdf' },
          validationStatus: 'Rejected',
          supersededAt: '2026-01-01',
        },
      ],
    })

    expect(wrapper.find('[data-testid="evidence-document-flag"]').exists()).toBe(false)
  })

  it('opens a preview modal for a document row', async () => {
    vi.spyOn(onboardingDataSource, 'downloadDocument').mockResolvedValue(
      new Blob(['%PDF-mock'], { type: 'application/pdf' }),
    )
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: vi.fn(() => 'blob:mock-doc'),
      revokeObjectURL: vi.fn(),
    })
    const wrapper = mountStep({
      documents: [
        { id: 'ev-1', type: 'Mandate', details: { fileName: 'volmacht.pdf', documentId: 'doc-1' } },
      ],
    })

    await wrapper.get('[data-testid="evidence-document"]').trigger('click')
    await flushPromises()

    // DocumentPreviewModal is a PrimeVue Dialog and teleports to <body>, so
    // `wrapper.find` cannot see across the Teleport boundary — a plain DOM
    // query can.
    expect(document.querySelector('[data-testid="document-preview-modal"]')).not.toBeNull()
    expect(onboardingDataSource.downloadDocument).toHaveBeenCalledWith('doc-1')
    // Left stubbed deliberately: afterEach unmounts this wrapper (and the
    // still-open DocumentPreviewModal child) before unstubbing globals — its
    // onBeforeUnmount calls URL.revokeObjectURL, which jsdom's own URL does
    // not implement, so unstubbing here first would fail the teardown.
  })

  it('offers no preview action for a document row with no document id, and never falls back to its own evidence id', async () => {
    const wrapper = mountStep({
      documents: [
        wire.evidence({
          id: 'ev-1',
          type: 'Mandate',
          validationStatus: 'Pending',
          source: 'ByParticipant',
          createdAt: '2026-07-01T09:00:00Z',
          details: { fileName: 'volmacht.pdf' },
        }),
      ],
    })

    const row = wrapper.get('[data-testid="evidence-document"]')
    expect(row.element.tagName).not.toBe('BUTTON')

    await row.trigger('click')
    await flushPromises()

    expect(document.querySelector('[data-testid="document-preview-modal"]')).toBeNull()
  })

  it('previews a just-uploaded document by the documentId the upload response carries, with no fallback', async () => {
    vi.spyOn(onboardingDataSource, 'downloadDocument').mockResolvedValue(
      new Blob(['%PDF-mock'], { type: 'application/pdf' }),
    )
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: vi.fn(() => 'blob:mock-doc'),
      revokeObjectURL: vi.fn(),
    })
    const uploaded = await onboardingDataSource.uploadEvidenceDocument(
      '33333333-3333-3333-3333-333333333333',
      'aaaa3333-0000-0000-0000-000000000001',
      new File(['pdf'], 'volmacht.pdf', { type: 'application/pdf' }),
    )
    const uploadedDocumentId = (uploaded.details as { documentId?: string }).documentId
    expect(uploadedDocumentId).toBeTruthy()
    expect(uploadedDocumentId).not.toBe(uploaded.id)

    const wrapper = mountStep({ documents: [uploaded] })
    await wrapper.get('[data-testid="evidence-document"]').trigger('click')
    await flushPromises()

    expect(document.querySelector('[data-testid="document-preview-modal"]')).not.toBeNull()
    expect(onboardingDataSource.downloadDocument).toHaveBeenCalledWith(uploadedDocumentId)
  })

  it('keeps offering another upload once documents are on file (append-only)', () => {
    const wrapper = mountStep({
      documents: [
        wire.evidence({
          id: 'ev-1',
          type: 'Mandate',
          validationStatus: 'Pending',
          source: 'ByParticipant',
          createdAt: '2026-07-01T09:00:00Z',
          details: { fileName: 'volmacht.pdf' },
        }),
      ],
    })

    expect(wrapper.find('[data-testid="evidence-file"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="evidence-upload"]').exists()).toBe(true)
  })

  it('offers BOTH paths after a matched step-up: eHerkenning and document upload', () => {
    const wrapper = mountStep({ matched: true, assuranceLevel: 'EH3' })

    expect(wrapper.find('[data-testid="stepup-matched"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="eherkenning-start"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="evidence-file"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="evidence-upload"]').exists()).toBe(true)
  })

  it('offers the picker as a real button that drives the hidden file input', async () => {
    const wrapper = mountStep()

    // The native input is never the visible control — a "no file chosen" row does
    // not read as clickable.
    const input = wrapper.get('[data-testid="evidence-file"]')
    expect(input.classes()).toContain('hidden')
    const choose = wrapper.get('[data-testid="evidence-choose"]')
    expect(choose.element.tagName).toBe('BUTTON')
    expect(choose.text()).toContain('Choose a document')

    const click = vi.spyOn(input.element as HTMLInputElement, 'click')
    await choose.trigger('click')
    expect(click).toHaveBeenCalledTimes(1)
  })

  it('shows the chosen file before it is uploaded, and lets it be dropped again', async () => {
    const wrapper = mountStep()
    const input = wrapper.get('[data-testid="evidence-file"]')
    Object.defineProperty(input.element, 'files', {
      value: [new File(['pdf'], 'volmacht.pdf', { type: 'application/pdf' })],
      writable: true,
    })
    await input.trigger('change')

    expect(wrapper.get('[data-testid="evidence-selected"]').text()).toContain('volmacht.pdf')

    await wrapper.get('[data-testid="evidence-clear"]').trigger('click')
    expect(wrapper.find('[data-testid="evidence-selected"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="evidence-upload"]').attributes('disabled')).toBeDefined()
  })

  it('says why the upload button cannot act instead of leaving it silently greyed out', async () => {
    const wrapper = mountStep()

    const upload = wrapper.get('[data-testid="evidence-upload"]')
    expect(upload.attributes('disabled')).toBeDefined()
    expect(wrapper.get('[data-testid="evidence-upload-hint"]').text()).toContain('Choose a PDF')

    const input = wrapper.get('[data-testid="evidence-file"]')
    Object.defineProperty(input.element, 'files', {
      value: [new File(['pdf'], 'volmacht.pdf', { type: 'application/pdf' })],
    })
    await input.trigger('change')

    expect(wrapper.get('[data-testid="evidence-upload"]').attributes('disabled')).toBeUndefined()
    expect(wrapper.find('[data-testid="evidence-upload-hint"]').exists()).toBe(false)
  })

  it('explains the missing identifier when there is nothing to attach a document to', () => {
    const wrapper = mount(StepVerification, {
      props: { requestId: REQUEST_ID, country: 'NL' },
      global: { plugins: [i18n] },
    })
    mountedWrappers.push(wrapper)

    expect(wrapper.get('[data-testid="evidence-upload-hint"]').text()).toContain(
      'no register identifier',
    )
  })

  // COMP-1020: the static "PDF · max 10 MB" hint is present in every state,
  // alongside whatever contextual uploadHint (or absence of one) applies.
  it('always shows the static PDF/max-size hint alongside the contextual hint', async () => {
    const noIdentifier = mount(StepVerification, {
      props: { requestId: REQUEST_ID, country: 'NL' },
      global: { plugins: [i18n] },
    })
    mountedWrappers.push(noIdentifier)
    expect(noIdentifier.get('[data-testid="evidence-hint-static"]').text()).toBe('PDF · max 10 MB')
    expect(noIdentifier.get('[data-testid="evidence-upload-hint"]').text()).toContain(
      'no register identifier',
    )

    const noFileChosen = mountStep()
    expect(noFileChosen.get('[data-testid="evidence-hint-static"]').text()).toBe('PDF · max 10 MB')
    expect(noFileChosen.get('[data-testid="evidence-upload-hint"]').text()).toContain('Choose a PDF')

    const input = noFileChosen.get('[data-testid="evidence-file"]')
    Object.defineProperty(input.element, 'files', {
      value: [new File(['pdf'], 'volmacht.pdf', { type: 'application/pdf' })],
    })
    await input.trigger('change')
    expect(noFileChosen.get('[data-testid="evidence-hint-static"]').text()).toBe('PDF · max 10 MB')
  })

  it('rejects a non-PDF file selection with an inline error naming the file', async () => {
    const wrapper = mountStep()
    const input = wrapper.get('[data-testid="evidence-file"]')
    const badFile = new File(['exe'], 'malware.exe', { type: 'application/x-msdownload' })
    Object.defineProperty(input.element, 'files', { value: [badFile] })

    await input.trigger('change')

    expect(wrapper.get('[data-testid="evidence-file-error"]').text()).toContain('malware.exe')
    expect(wrapper.find('[data-testid="evidence-selected"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="evidence-upload"]').attributes('disabled')).toBeDefined()
  })

  it('clears the invalid-file error and resumes normal behaviour once a PDF is chosen', async () => {
    const wrapper = mountStep()
    const input = wrapper.get('[data-testid="evidence-file"]')
    const badFile = new File(['exe'], 'malware.exe', { type: 'application/x-msdownload' })
    Object.defineProperty(input.element, 'files', { value: [badFile], writable: true })
    await input.trigger('change')
    expect(wrapper.get('[data-testid="evidence-file-error"]').text()).toContain('malware.exe')

    const goodFile = new File(['pdf'], 'volmacht.pdf', { type: 'application/pdf' })
    Object.defineProperty(input.element, 'files', { value: [goodFile], writable: true })
    await input.trigger('change')

    expect(wrapper.find('[data-testid="evidence-file-error"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="evidence-selected"]').text()).toContain('volmacht.pdf')
    expect(wrapper.get('[data-testid="evidence-upload"]').attributes('disabled')).toBeUndefined()
  })

  it('clears the picker once an upload has landed, ready for the next document', async () => {
    const wrapper = mountStep()
    const file = new File(['pdf'], 'volmacht.pdf', { type: 'application/pdf' })
    const input = wrapper.get('[data-testid="evidence-file"]')
    Object.defineProperty(input.element, 'files', { value: [file] })
    await input.trigger('change')
    await wrapper.get('[data-testid="evidence-upload"]').trigger('click')

    // The parent reloads the request; the document now on file arrives as a prop.
    await wrapper.setProps({
      documents: [
        wire.evidence({
          id: 'ev-1',
          type: 'Mandate',
          validationStatus: 'Pending',
          source: 'ByParticipant',
          createdAt: '2026-07-01T09:00:00Z',
          details: { fileName: 'volmacht.pdf' },
        }),
      ],
    })

    expect(wrapper.get('[data-testid="evidence-upload"]').attributes('disabled')).toBeDefined()
    expect(wrapper.get('[data-testid="evidence-upload-hint"]').text()).toContain('Choose a PDF')
  })

  it('keeps Next enabled when unverified; pressing it explains and moves focus to the options', async () => {
    const wrapper = mountStep({ verified: false })

    const next = wrapper.get('[data-testid="wizard-next"]')
    expect(next.attributes('disabled')).toBeUndefined()
    expect(wrapper.find('[data-testid="wizard-verification-required-hint"]').exists()).toBe(false)

    await next.trigger('click')

    expect(wrapper.emitted('next')).toBeUndefined()
    expect(wrapper.get('[data-testid="wizard-verification-required-hint"]').text()).toBe(
      'Complete verification above to continue.',
    )
    expect(document.activeElement).toBe(wrapper.get('[data-testid="verification-cards"]').element)

    await wrapper.setProps({ verified: true })
    expect(wrapper.find('[data-testid="wizard-verification-required-hint"]').exists()).toBe(false)
    await next.trigger('click')
    expect(wrapper.emitted('next')).toBeTruthy()
  })

  it('shows the verify-first sentence when asked to', async () => {
    const wrapper = mountStep({ verified: false, verifyFirst: true })

    expect(wrapper.get('[data-testid="verify-first-note"]').text()).toBe(
      'Verify your organisation first. You can then sign the terms and conditions again.',
    )
  })

  describe('option tiles and drop copy (COMP-1390)', () => {
    it('offers two option tiles, eHerkenning marked RECOMMENDED, and shows only the selected path panel', async () => {
      const wrapper = mountStep({ country: 'NL', organisation: 'Acme B.V.' })

      const tiles = wrapper.findAll('[data-testid="verification-tile"]')
      expect(tiles).toHaveLength(2)
      expect(tiles[0].attributes('data-method')).toBe('eherkenning')
      expect(tiles[0].text()).toContain('RECOMMENDED')
      expect(tiles[1].text()).not.toContain('RECOMMENDED')

      expect(tiles[0].attributes('aria-checked')).toBe('true')
      expect(wrapper.get('[data-testid="verification-eherkenning"]').isVisible()).toBe(true)
      expect(wrapper.get('[data-testid="verification-document"]').isVisible()).toBe(false)

      await tiles[1].trigger('click')

      expect(tiles[1].attributes('aria-checked')).toBe('true')
      expect(tiles[0].attributes('aria-checked')).toBe('false')
      expect(wrapper.get('[data-testid="verification-eherkenning"]').isVisible()).toBe(false)
      expect(wrapper.get('[data-testid="verification-document"]').isVisible()).toBe(true)
    })

    it('has no tiles where eHerkenning does not exist: the upload panel stands alone', () => {
      const wrapper = mountStep({ country: 'DE' })

      expect(wrapper.findAll('[data-testid="verification-tile"]')).toHaveLength(0)
      expect(wrapper.get('[data-testid="verification-document"]').isVisible()).toBe(true)
    })

    it('says which file is not supported, in the drop wording', async () => {
      const wrapper = mountStep({ country: 'DE' })
      const input = wrapper.get('[data-testid="evidence-file"]')
      const file = new File(['x'], 'volmacht.docx', {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      })
      Object.defineProperty(input.element, 'files', { value: [file], configurable: true })
      await input.trigger('change')

      expect(wrapper.get('[data-testid="evidence-file-error"]').text()).toBe(
        'volmacht.docx is not supported. Upload a PDF.',
      )
    })

    it('words the could-not-match and not-completed returns as the drop does', () => {
      const mismatch = mountStep({ stepUpOutcome: 'mismatch', organisation: 'Acme B.V.' })
      expect(mismatch.get('[data-testid="stepup-mismatch"]').text()).toContain(
        'The eHerkenning account does not belong to Acme B.V.',
      )
      expect(mismatch.get('[data-testid="stepup-mismatch"]').text()).toContain(
        'nothing was verified. Try again with an account for Acme B.V., or upload documents instead.',
      )

      const abandoned = mountStep({ stepUpOutcome: 'abandoned', organisation: 'Acme B.V.' })
      expect(abandoned.get('[data-testid="stepup-abandoned"]').text()).toContain('eHerkenning was not completed')
      expect(abandoned.get('[data-testid="stepup-abandoned"]').text()).toContain(
        'You came back before the check finished, so nothing was verified yet.',
      )
    })

    it('still reads KvK number confirmed on a match', () => {
      const wrapper = mountStep({ matched: true })

      expect(wrapper.get('[data-testid="stepup-matched"]').text()).toContain('KvK number confirmed')
    })
  })

  it('offers the eHerkenning path for NL onboarding', () => {
    const wrapper = mountStep({ country: 'NL' })
    expect(wrapper.find('[data-testid="eherkenning-start"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="evidence-upload"]').exists()).toBe(true)
  })

  it('omits the eHerkenning path for BE and German onboarding — document upload only', () => {
    for (const country of ['BE', 'DE'] as const) {
      const wrapper = mountStep({ country })
      expect(wrapper.find('[data-testid="eherkenning-start"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="evidence-upload"]').exists()).toBe(true)
    }
  })

  it('mentions eHerkenning in document description only for NL onboarding', () => {
    const wrapper = mountStep({ country: 'NL' })
    const panel = wrapper.get('[data-testid="verification-document"]')
    expect(panel.text()).toContain(
      'Upload an authorisation document (volmacht), on its own or alongside eHerkenning. You can upload as many documents as the review needs.',
    )
  })

  it('omits eHerkenning from document description for BE and DE onboarding across locales', () => {
    for (const country of ['BE', 'DE'] as const) {
      i18n.global.locale.value = 'en-GB'
      const wrapperEn = mountStep({ country })
      expect(wrapperEn.get('[data-testid="verification-document"]').text()).toContain(
        'Upload an authorisation document, such as a power of attorney. You can upload as many documents as the review needs.',
      )
      expect(wrapperEn.get('[data-testid="verification-document"]').text()).not.toContain('eHerkenning')

      i18n.global.locale.value = 'nl-NL'
      const wrapperNl = mountStep({ country })
      expect(wrapperNl.get('[data-testid="verification-document"]').text()).toContain(
        'Upload een machtigingsdocument (volmacht). U kunt zoveel documenten uploaden als de beoordeling nodig heeft.',
      )
      expect(wrapperNl.get('[data-testid="verification-document"]').text()).not.toContain('eHerkenning')

      i18n.global.locale.value = 'de-DE'
      const wrapperDe = mountStep({ country })
      expect(wrapperDe.get('[data-testid="verification-document"]').text()).toContain(
        'Laden Sie eine Vollmacht hoch. Sie können so viele Dokumente hochladen, wie die Prüfung erfordert.',
      )
      expect(wrapperDe.get('[data-testid="verification-document"]').text()).not.toContain('eHerkenning')
    }
  })

  it('keeps the Dutch term "volmacht" out of the English and German upload panel for BE and DE onboarding', () => {
    for (const country of ['BE', 'DE'] as const) {
      for (const locale of ['en-GB', 'de-DE'] as const) {
        i18n.global.locale.value = locale
        const panel = mountStep({ country }).get('[data-testid="verification-document"]')
        expect(panel.text()).not.toMatch(/volmacht/i)
        expect(panel.find('[data-testid="evidence-volmacht-template"]').exists()).toBe(true)
      }
    }
  })

  it('states the recency and volmacht-condition guidance, and offers the template download', () => {
    const wrapper = mountStep()

    const guidance = wrapper.get('[data-testid="evidence-guidance"]')
    expect(guidance.text()).toContain('no older than three months')
    expect(guidance.text()).toContain('only needed when the representative is not named')

    const templateLink = wrapper.get('[data-testid="evidence-volmacht-template"]')
    expect(templateLink.attributes('href')).toBe('/templates/volmacht-template.pdf')
    expect(templateLink.attributes('download')).toBeDefined()
  })

  /**
   * The applicant wizard is a responsive surface (TDR-CORE-0048), and it collapses
   * on the app's single `desktop` breakpoint token. Tailwind's stock scale is
   * dropped, so a leftover `sm:` compiles to nothing at all — which is why the
   * absence of a stock prefix is asserted alongside the token.
   */
  describe('responsive collapse', () => {
    it('pairs the two option tiles side by side only above the desktop breakpoint', () => {
      const wrapper = mountStep({ country: 'NL' })

      // The pair by its own handle, not as a tile's parentElement: that asserted the
      // nesting rather than the layout, and one wrapper div read the wrong element, silently.
      const tiles = wrapper.get('[data-testid="verification-tiles"]')
      expect(tiles.classes()).toContain('grid')
      expect(tiles.classes()).toContain('desktop:grid-cols-2')
    })

    it('carries no stock responsive prefix anywhere in the rendered step', () => {
      const wrapper = mountStep({ country: 'NL' })

      expect(wrapper.html()).not.toMatch(STOCK_PREFIX)
    })
  })

  describe('the option tiles and the open panel match the design drop', () => {
    const tileOf = (wrapper: ReturnType<typeof mountStep>, method: string) =>
      wrapper.get(`[data-testid="verification-tile"][data-method="${method}"]`)

    it('opens each tile with a soft icon well holding a decorative svg', () => {
      const wrapper = mountStep()

      for (const method of ['eherkenning', 'document']) {
        const well = tileOf(wrapper, method).element.firstElementChild as HTMLElement
        expect(well.classList.contains('bg-accent-soft')).toBe(true)
        expect(well.classList.contains('rounded-icon')).toBe(true)
        expect(well.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
      }
    })

    it('sets RECOMMENDED as a soft mono label right of the eHerkenning icon well', () => {
      const wrapper = mountStep()

      const tile = tileOf(wrapper, 'eherkenning')
      const label = tile.get('[data-testid="verification-recommended"]')
      expect(label.classes()).toEqual(
        expect.arrayContaining(['bg-accent-soft', 'text-accent', 'font-mono']),
      )
      expect(label.classes()).not.toContain('bg-accent')
      const row = label.element.parentElement as HTMLElement
      expect(row.classList.contains('justify-between')).toBe(true)
      expect(row.firstElementChild).toBe(tile.element.firstElementChild)
      expect(label.element.previousElementSibling).toBe(tile.element.firstElementChild)
    })

    it('centres the eHerkenning panel, led by an icon well, with a bordered secondary Continue', () => {
      const wrapper = mountStep()

      const panel = wrapper.get('[data-testid="verification-eherkenning"]')
      expect(panel.classes()).toEqual(expect.arrayContaining(['items-center', 'text-center']))
      expect((panel.element.firstElementChild as HTMLElement).classList.contains('bg-accent-soft')).toBe(true)
      const start = wrapper.get('[data-testid="eherkenning-start"]')
      expect(start.classes()).toEqual(expect.arrayContaining(['border', 'border-line-strong', 'bg-white']))
      expect(start.classes()).not.toContain('bg-accent')
      expect(start.classes()).not.toContain('w-full')
      expect(start.classes()).not.toContain('self-stretch')
    })

    it('keeps the upload controls in the document panel', () => {
      const wrapper = mountStep()

      const panel = wrapper.get('[data-testid="verification-document"]')
      expect(panel.find('[data-testid="evidence-choose"]').exists()).toBe(true)
      expect(panel.find('[data-testid="evidence-upload"]').exists()).toBe(true)
      expect(panel.find('[data-testid="evidence-guidance"]').exists()).toBe(true)
    })

    it('words the Upload tile as the drop does', () => {
      const wrapper = mountStep()

      expect(tileOf(wrapper, 'document').text()).toContain(
        "Upload a copy of the representative's ID and proof of representation for manual review.",
      )
    })

    it('gives the radiogroup one tab stop, on the selected tile', async () => {
      const wrapper = mountStep()

      expect(tileOf(wrapper, 'eherkenning').attributes('tabindex')).toBe('0')
      expect(tileOf(wrapper, 'document').attributes('tabindex')).toBe('-1')
      await tileOf(wrapper, 'document').trigger('click')
      expect(tileOf(wrapper, 'eherkenning').attributes('tabindex')).toBe('-1')
      expect(tileOf(wrapper, 'document').attributes('tabindex')).toBe('0')
    })

    it.each([
      ['ArrowRight', 'eherkenning', 'document'],
      ['ArrowDown', 'eherkenning', 'document'],
      ['ArrowLeft', 'document', 'eherkenning'],
      ['ArrowUp', 'document', 'eherkenning'],
    ])('%s moves the selection and focus from %s to %s', async (key, from, to) => {
      const wrapper = mountStep()
      await tileOf(wrapper, from).trigger('click')

      await tileOf(wrapper, from).trigger('keydown', { key })

      expect(tileOf(wrapper, to).attributes('aria-checked')).toBe('true')
      expect(tileOf(wrapper, from).attributes('aria-checked')).toBe('false')
      expect(document.activeElement).toBe(tileOf(wrapper, to).element)
    })
  })
})
