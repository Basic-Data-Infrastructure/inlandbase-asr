import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia, type Pinia } from 'pinia'

import TermsAndConditionsTab from '@basic-data-infrastructure/admin-portal/views/admin/TermsAndConditionsTab.vue'
import { i18n } from '@/i18n'
import { ApiError, UpstreamTimeoutError, onboardingDataSource, type TermsAndConditions } from '@/data'
import { resetMockOnboardingData } from '@/data/mock'
import { useTermsAndConditionsStore } from '@/stores/termsAndConditions'

/** One uploaded version, as the list reads it: its document and file name follow from locale and version. */
const terms = (id: string, version: string, locale: string, isCurrent: boolean): TermsAndConditions => ({
  id,
  version,
  locale,
  isCurrent,
  documentId: `doc-${id}`,
  fileName: `terms_${locale}_${version}.pdf`,
  createdAt: '2026-01-01T00:00:00Z',
})

const UNREACHABLE_DETAIL = 'The backend is unreachable'
const TIMEOUT_DETAIL = 'The backend did not answer in time'
const UNREACHABLE_NL = 'De server is op dit moment niet bereikbaar. Probeer het later opnieuw.'
const TIMEOUT_EN =
  'The server did not answer in time. Your action may still have been processed; check before you try again.'

let pinia: Pinia

/** Mounted with the upload dialog open, as the header's "Upload new version" button leaves it. */
async function mountTab(uploadOpen = true) {
  const wrapper = mount(TermsAndConditionsTab, {
    props: { uploadOpen },
    global: { plugins: [pinia, i18n] },
  })
  await flushPromises()
  return wrapper
}

async function fillAndSubmit(wrapper: VueWrapper, version = '9.9.9') {
  await wrapper.find('input[type="text"]').setValue(version)
  const fileInput = wrapper.find('input[type="file"]')
  Object.defineProperty(fileInput.element, 'files', {
    value: [new File(['%PDF-1.5'], 'terms.pdf', { type: 'application/pdf' })],
    configurable: true,
  })
  await fileInput.trigger('change')
  await wrapper.find('form').trigger('submit.prevent')
  await flushPromises()
}

describe('TermsAndConditionsTab', () => {
  beforeEach(() => {
    resetMockOnboardingData()
    pinia = createPinia()
    setActivePinia(pinia)
    i18n.global.locale.value = 'en-GB'
  })

  afterEach(() => {
    vi.restoreAllMocks()
    i18n.global.locale.value = 'en-GB'
  })

  describe('an unreachable or timed-out backend', () => {
    it('keeps a failed list load as the error object and shows it in Dutch, not the backend\'s detail', async () => {
      vi.spyOn(onboardingDataSource, 'listTermsAndConditions').mockRejectedValueOnce(
        new ApiError(502, UNREACHABLE_DETAIL, 'upstream-unreachable'),
      )
      i18n.global.locale.value = 'nl-NL'

      const wrapper = await mountTab(false)

      const store = useTermsAndConditionsStore()
      expect(store.loadError).toBeInstanceOf(ApiError)
      expect((store.loadError as ApiError).code).toBe('upstream-unreachable')
      const shown = wrapper.get('[data-testid="terms-load-error"]').text()
      expect(shown).toContain(UNREACHABLE_NL)
      expect(shown).not.toContain(UNREACHABLE_DETAIL)
    })

    it('shows a timed-out list load in English, not the backend\'s detail', async () => {
      vi.spyOn(onboardingDataSource, 'listTermsAndConditions').mockRejectedValueOnce(
        new UpstreamTimeoutError(TIMEOUT_DETAIL),
      )

      const wrapper = await mountTab(false)

      expect(useTermsAndConditionsStore().loadError).toBeInstanceOf(UpstreamTimeoutError)
      const shown = wrapper.get('[data-testid="terms-load-error"]').text()
      expect(shown).toContain(TIMEOUT_EN)
      expect(shown).not.toContain(TIMEOUT_DETAIL)
    })

    it('keeps a failed upload as the error object and shows it in Dutch, not the backend\'s detail', async () => {
      i18n.global.locale.value = 'nl-NL'
      const wrapper = await mountTab()
      vi.spyOn(onboardingDataSource, 'createTermsAndConditions').mockRejectedValueOnce(
        new ApiError(502, UNREACHABLE_DETAIL, 'upstream-unreachable'),
      )

      await fillAndSubmit(wrapper, 'unreachable-version')

      expect(useTermsAndConditionsStore().uploadError).toBeInstanceOf(ApiError)
      const shown = wrapper.get('[data-testid="upload-error"]').text()
      expect(shown).toContain(UNREACHABLE_NL)
      expect(shown).not.toContain(UNREACHABLE_DETAIL)
    })

    it('shows a timed-out upload in English, not the backend\'s detail', async () => {
      const wrapper = await mountTab()
      vi.spyOn(onboardingDataSource, 'createTermsAndConditions').mockRejectedValueOnce(
        new UpstreamTimeoutError(TIMEOUT_DETAIL),
      )

      await fillAndSubmit(wrapper, 'timed-out-version')

      expect(useTermsAndConditionsStore().uploadError).toBeInstanceOf(UpstreamTimeoutError)
      const shown = wrapper.get('[data-testid="upload-error"]').text()
      expect(shown).toContain(TIMEOUT_EN)
      expect(shown).not.toContain(TIMEOUT_DETAIL)
    })
  })

  it('leaves the list unchanged and renders an upload-error message when the upload is rejected', async () => {
    const wrapper = await mountTab()
    const before = (await onboardingDataSource.listTermsAndConditions()).length

    vi.spyOn(onboardingDataSource, 'createTermsAndConditions').mockRejectedValueOnce(
      new ApiError(415, "Terms and Conditions uploads must be 'application/pdf', got 'text/plain'"),
    )

    await fillAndSubmit(wrapper, 'rejected-version')

    expect(wrapper.find('[data-testid="upload-error"]').text()).toContain(
      i18n.global.t('details.actionFailed'),
    )
    expect((await onboardingDataSource.listTermsAndConditions()).length).toBe(before)
  })

  it('adds the created version to the list on a successful upload, with no error shown', async () => {
    const wrapper = await mountTab()
    const before = (await onboardingDataSource.listTermsAndConditions()).length

    await fillAndSubmit(wrapper, 'accepted-version')

    expect(wrapper.find('[data-testid="upload-error"]').exists()).toBe(false)
    expect((await onboardingDataSource.listTermsAndConditions()).length).toBe(before + 1)
  })

  // The e2e suite reaches a version row through the `terms-row-` prefix and
  // filters by locale and file name, so every row must carry it. The suffix is
  // the id, not the version: one version can exist in several locales.
  it('gives every listed version its own terms-row testid', async () => {
    const wrapper = await mountTab(false)
    const terms = await onboardingDataSource.listTermsAndConditions()
    expect(terms.length).toBeGreaterThan(1)

    const rows = wrapper.findAll('[data-testid^="terms-row-"]')
    expect(rows.map((row) => row.attributes('data-testid')).sort()).toEqual(
      terms.map((tc) => `terms-row-${tc.id}`).sort(),
    )
    for (const tc of terms) {
      const row = wrapper.get(`[data-testid="terms-row-${tc.id}"]`)
      expect(row.text()).toContain(tc.version)
      expect(row.text()).toContain(tc.fileName)
    }
  })

  it('groups the rows by language, English, Dutch, German, oldest version first', async () => {
    vi.spyOn(onboardingDataSource, 'listTermsAndConditions').mockResolvedValueOnce([
      terms('de-1', '1.0.0', 'de', true),
      terms('en-2', '2.0.0', 'en', true),
      terms('nl-1', '1.0.0', 'nl', true),
      terms('en-10', '10.0.0', 'en', false),
      terms('en-1', '1.0.0', 'en', false),
    ])
    const wrapper = await mountTab(false)

    const order = wrapper.findAll('[data-testid^="terms-row-"]').map((row) => row.attributes('data-testid'))
    expect(order).toEqual(['terms-row-en-1', 'terms-row-en-2', 'terms-row-en-10', 'terms-row-nl-1', 'terms-row-de-1'])
    expect(wrapper.get('[data-testid="terms-row-nl-1"]').text()).toContain('Nederlands (nl)')
  })

  it('sets an inactive version current from its row menu, and offers no menu on the current one', async () => {
    vi.spyOn(onboardingDataSource, 'listTermsAndConditions').mockResolvedValueOnce([
      terms('en-1', '1.0.0', 'en', false),
      terms('en-2', '2.0.0', 'en', true),
    ])
    const setCurrent = vi.spyOn(onboardingDataSource, 'setCurrentTermsAndConditions').mockResolvedValueOnce()
    const wrapper = await mountTab(false)
    expect(wrapper.find('[data-testid="terms-menu-en-2"]').exists()).toBe(false)

    await wrapper.get('[data-testid="terms-menu-en-1"]').trigger('click')
    await wrapper.get('[data-testid="terms-set-current-en-1"]').trigger('click')
    await flushPromises()

    expect(setCurrent).toHaveBeenCalledWith('en-1')
    expect(wrapper.get('[data-testid="terms-row-en-1"]').text()).toContain('Current')
    expect(wrapper.get('[data-testid="terms-row-en-2"]').text()).toContain('Inactive')
  })

  it('closes the upload dialog after a successful upload, and keeps it open on a rejected one', async () => {
    const wrapper = await mountTab()
    await fillAndSubmit(wrapper, 'accepted-version')
    expect(wrapper.emitted('update:uploadOpen')).toEqual([[false]])

    const rejected = await mountTab()
    vi.spyOn(onboardingDataSource, 'createTermsAndConditions').mockRejectedValueOnce(new ApiError(415, 'not a pdf'))
    await fillAndSubmit(rejected, 'rejected-version')
    expect(rejected.emitted('update:uploadOpen')).toBeUndefined()
  })

  it('Submit is reachable with version and file empty (COMP-792); a press names both and posts nothing', async () => {
    const create = vi.spyOn(onboardingDataSource, 'createTermsAndConditions')
    const wrapper = await mountTab()

    expect(wrapper.get('[data-testid="field-version"]').attributes('aria-required')).toBe('true')
    expect(wrapper.find('form').text()).not.toContain('*')
    const submit = wrapper.find('form').get('[data-testid="terms-upload-submit"]')
    expect(submit.attributes('type')).toBe('submit')
    expect(submit.attributes('disabled')).toBeUndefined()

    await wrapper.find('form').trigger('submit.prevent')
    await flushPromises()

    // Loud tier: a failed press names both gaps and posts nothing.
    expect(wrapper.find('[data-testid="error-version"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="error-file"]').exists()).toBe(true)
    expect(create).not.toHaveBeenCalled()
  })

  it('clears the version error the moment a value is typed', async () => {
    const wrapper = await mountTab()

    await wrapper.find('form').trigger('submit.prevent')
    await flushPromises()
    expect(wrapper.find('[data-testid="error-version"]').exists()).toBe(true)

    await wrapper.find('input[type="text"]').setValue('1.0.0')

    expect(wrapper.find('[data-testid="error-version"]').exists()).toBe(false)
  })

  describe('the PDF dropzone', () => {
    const pdf = (name = 'terms.pdf', bytes = 8) => new File(['x'.repeat(bytes)], name, { type: 'application/pdf' })

    async function drop(wrapper: VueWrapper, file: File) {
      await wrapper.find('[data-testid="terms-dropzone"]').trigger('drop', { dataTransfer: { files: [file] } })
    }

    it('takes a dropped PDF, confirms it by name and size, and uploads that file', async () => {
      const create = vi.spyOn(onboardingDataSource, 'createTermsAndConditions')
      const wrapper = await mountTab()
      const file = pdf('tc-v3-en.pdf', 227 * 1024)

      await drop(wrapper, file)

      expect(wrapper.find('[data-testid="terms-file-chosen"]').text()).toBe('Ready')
      expect(wrapper.find('[data-testid="terms-file-meta"]').text()).toBe('tc-v3-en.pdf · 227 KB')
      expect(wrapper.find('[data-testid="terms-choose-file"]').exists()).toBe(false)

      await wrapper.find('input[type="text"]').setValue('3.0.0')
      await wrapper.find('form').trigger('submit.prevent')
      await flushPromises()
      expect(create).toHaveBeenCalledWith('3.0.0', 'en', file)
    })

    it('shows the drop prompt while a file is dragged over it', async () => {
      const wrapper = await mountTab()
      const zone = wrapper.find('[data-testid="terms-dropzone"]')

      await zone.trigger('dragenter')
      expect(zone.attributes('data-state')).toBe('dragging')
      expect(wrapper.find('[data-testid="terms-dropzone-title"]').text()).toBe('Drop the PDF here')

      await zone.trigger('dragleave')
      expect(zone.attributes('data-state')).toBe('empty')
    })

    it('refuses a file that is not a PDF, naming it, and posts nothing', async () => {
      const create = vi.spyOn(onboardingDataSource, 'createTermsAndConditions')
      const wrapper = await mountTab()

      await drop(wrapper, new File(['x'], 'notes.docx', { type: 'application/msword' }))

      expect(wrapper.find('[data-testid="error-file-rejected"]').text()).toBe(
        'notes.docx is not a PDF. Choose a PDF file.',
      )
      expect(wrapper.find('[data-testid="terms-dropzone"]').attributes('data-state')).toBe('error')

      await wrapper.find('input[type="text"]').setValue('3.0.0')
      await wrapper.find('form').trigger('submit.prevent')
      await flushPromises()
      expect(create).not.toHaveBeenCalled()
    })

    it('refuses a PDF over 10 MB, and drops a file chosen before it', async () => {
      const wrapper = await mountTab()
      await drop(wrapper, pdf('ok.pdf'))

      await drop(wrapper, pdf('huge.pdf', 10 * 1024 * 1024 + 1))

      expect(wrapper.find('[data-testid="error-file-rejected"]').text()).toBe(
        'huge.pdf is larger than 10 MB. Choose a smaller PDF.',
      )
      expect(wrapper.find('[data-testid="terms-dropzone-title"]').text()).toBe('Terms and conditions')
    })

    it('refuses a PDF of exactly 10 MB, since the server counts the form fields in its 10 MB too', async () => {
      const wrapper = await mountTab()

      await drop(wrapper, pdf('edge.pdf', 10 * 1024 * 1024))

      expect(wrapper.find('[data-testid="error-file-rejected"]').exists()).toBe(true)
    })

    it('clears a refusal once an acceptable PDF is chosen', async () => {
      const wrapper = await mountTab()
      await drop(wrapper, new File(['x'], 'notes.txt', { type: 'text/plain' }))

      await drop(wrapper, pdf())

      expect(wrapper.find('[data-testid="error-file-rejected"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="terms-dropzone"]').attributes('data-state')).toBe('chosen')
    })

    it('removes a chosen file, bringing the picker back, so Upload has nothing to send', async () => {
      const create = vi.spyOn(onboardingDataSource, 'createTermsAndConditions')
      const wrapper = await mountTab()
      await drop(wrapper, pdf())

      await wrapper.find('[data-testid="terms-file-remove"]').trigger('click')

      expect(wrapper.find('[data-testid="terms-dropzone"]').attributes('data-state')).toBe('empty')
      expect(wrapper.find('[data-testid="terms-choose-file"]').exists()).toBe(true)
      await wrapper.find('input[type="text"]').setValue('3.0.0')
      await wrapper.find('form').trigger('submit.prevent')
      await flushPromises()
      expect(create).not.toHaveBeenCalled()
      expect(wrapper.find('[data-testid="error-file"]').exists()).toBe(true)
    })

    it('opens the chosen file itself for viewing, before anything is sent', async () => {
      const open = vi.spyOn(window, 'open').mockReturnValue(null)
      // jsdom has no object URLs; give it a stand-in for this test only, and put the originals back after,
      // so no later test runs against the stand-in.
      const { createObjectURL, revokeObjectURL } = URL
      const createUrl = vi.fn(() => 'blob:chosen')
      URL.createObjectURL = createUrl
      URL.revokeObjectURL = vi.fn()
      try {
        const wrapper = await mountTab()
        const file = pdf()
        await drop(wrapper, file)

        await wrapper.find('[data-testid="terms-file-view"]').trigger('click')

        expect(createUrl).toHaveBeenCalledWith(file)
        expect(open).toHaveBeenCalledWith('blob:chosen', '_blank', 'noopener')
      } finally {
        URL.createObjectURL = createObjectURL
        URL.revokeObjectURL = revokeObjectURL
        open.mockRestore()
      }
    })
  })

  it('titles the upload dialog with the named type-scale token, not an arbitrary literal', async () => {
    const wrapper = await mountTab()

    const headings = wrapper.findAll('h2')
    expect(headings).toHaveLength(1)
    expect(headings[0]!.classes()).toContain('text-modal-title')
  })

  describe('literals follow the active locale', () => {
    it('shows the version placeholder from the nl catalog', async () => {
      i18n.global.locale.value = 'nl-NL'

      const wrapper = await mountTab()

      expect(wrapper.get('[data-testid="field-version"]').attributes('placeholder')).toBe('bijv. 1.0.0')
    })

    it('shows the nl uploading label on the submit button while an upload is in flight', async () => {
      i18n.global.locale.value = 'nl-NL'
      vi.spyOn(onboardingDataSource, 'createTermsAndConditions').mockReturnValue(new Promise(() => {}))
      const wrapper = await mountTab()

      await fillAndSubmit(wrapper)

      expect(wrapper.get('[data-testid="terms-upload-submit"]').text()).toBe('Uploaden...')
    })
  })
})
