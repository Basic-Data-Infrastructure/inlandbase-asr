import { afterEach, describe, expect, it } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'

import RegisterExtractUpload from '../RegisterExtractUpload.vue'
import { i18n } from '@/i18n'
import type { Evidence } from '@/data'
import * as wire from '@/data/mock/wire'

/**
 * The register-extract upload card: it accepts only a PDF, emits the chosen
 * file, and clears its picker once the upload lands.
 */
let mountedWrappers: VueWrapper[] = []

function mountUpload(documents: Evidence[] = []) {
  const wrapper = mount(RegisterExtractUpload, {
    props: { documents },
    global: { plugins: [i18n] },
    attachTo: document.body,
  })
  mountedWrappers.push(wrapper)
  return wrapper
}

async function pick(wrapper: VueWrapper, file: File) {
  const input = wrapper.get('[data-testid="register-extract-file"]')
  Object.defineProperty(input.element, 'files', { value: [file], configurable: true })
  await input.trigger('change')
}

const PDF = new File(['pdf'], 'uittreksel.pdf', { type: 'application/pdf' })
const extract: Evidence = wire.evidence({ validationStatus: 'Pending', source: 'ByParticipant', createdAt: '2026-07-01T09:00:00Z', id: 'ev-1', type: 'RegisterExtractDocument', details: { fileName: 'uittreksel.pdf' } })

describe('RegisterExtractUpload', () => {
  afterEach(() => {
    mountedWrappers.forEach((wrapper) => wrapper.unmount())
    mountedWrappers = []
  })

  it('rejects a non-PDF pick with an inline error naming the file, leaving nothing to upload', async () => {
    const wrapper = mountUpload()

    await pick(wrapper, new File(['png'], 'scan.png', { type: 'image/png' }))

    expect(wrapper.get('[data-testid="register-extract-file-error"]').text()).toContain('scan.png')
    expect(wrapper.get('[data-testid="register-extract-submit"]').attributes('disabled')).toBeDefined()
  })

  it('emits the picked PDF on upload', async () => {
    const wrapper = mountUpload()

    await pick(wrapper, PDF)
    await wrapper.get('[data-testid="register-extract-submit"]').trigger('click')

    expect(wrapper.find('[data-testid="register-extract-file-error"]').exists()).toBe(false)
    expect(wrapper.emitted('upload')).toEqual([[PDF]])
  })

  it('clears the picker once the upload has landed, and keeps it while none has', async () => {
    const wrapper = mountUpload()
    await pick(wrapper, PDF)

    await wrapper.setProps({ documents: [] })
    expect(wrapper.get('[data-testid="register-extract-choose"]').text()).toBe('uittreksel.pdf')

    await wrapper.setProps({ documents: [extract] })
    expect(wrapper.get('[data-testid="register-extract-choose"]').text()).not.toBe('uittreksel.pdf')
    expect(wrapper.get('[data-testid="register-extract-submit"]').attributes('disabled')).toBeDefined()
  })
})
