import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'

import NewRequestView from '../NewRequestView.vue'
import BulkUploadPanel from '../BulkUploadPanel.vue'
import { routes } from '@/router'
import { i18n } from '@/i18n'
import { ApiError, ImportFileError, ImportValidationError, onboardingDataSource } from '@/data'
import { resetMockOnboardingData } from '@/data/mock'
import { POLL_INTERVAL_MS, useImportTask } from '@/composables/useImportTask'
import { importResultOf } from '@/lib/bulkImportOutcome'

// The bulk-upload tab is exercised through NewRequestView — the bulk tab and
// the single form share one screen — rather than as a standalone view.

// Panels left mounted by one test would keep their document listeners alive
// into the next, so every wrapper is unmounted after its test.
enableAutoUnmount(afterEach)
// The background import a submit starts is module-level; one left running would leak into the next test.
afterEach(() => useImportTask().reset())

let pinia: Pinia
let router: Router

async function mountBulk(options: { attachTo?: Element } = {}) {
  router.push('/admin/requests/new?tab=bulk')
  await router.isReady()
  const wrapper = mount(NewRequestView, {
    attachTo: options.attachTo,
    global: { plugins: [pinia, router, i18n] },
  })
  await flushPromises()
  return wrapper
}

// `bytes` is a parameter because an empty file is one of the two things the
// panel now rejects locally, and its size is the only thing telling it apart.
async function chooseFile(wrapper: VueWrapper, name: string, bytes: BlobPart[] = ['stub']) {
  const input = wrapper.find('[data-testid="file-input"]')
  Object.defineProperty(input.element, 'files', {
    value: [new File(bytes, name)],
    configurable: true,
  })
  await input.trigger('change')
}

async function selectCountryAndChooseFile(wrapper: VueWrapper, name: string) {
  await wrapper.find('[data-testid="bulk-country"]').setValue('NL')
  await chooseFile(wrapper, name)
}

async function dropFile(wrapper: VueWrapper, name: string, bytes: BlobPart[] = ['stub']) {
  await wrapper
    .find('[data-testid="upload-dropzone"]')
    .trigger('drop', { dataTransfer: { files: [new File(bytes, name)] } })
}

/** The happy path: a country and a file the panel accepts, so submit is live. */
async function readyToSubmit(wrapper: VueWrapper) {
  await selectCountryAndChooseFile(wrapper, 'onboarding-nl.xlsx')
}

/**
 * Drives the panel's own submit path rather than clicking the button, because
 * @vue/test-utils' trigger() is a no-op on a disabled element: a "nothing was
 * uploaded" assertion made through the button passes even when the refusal it
 * claims to prove has been deleted. This one reds if the panel would submit.
 */
async function attemptSubmit(wrapper: VueWrapper) {
  await (wrapper.findComponent(BulkUploadPanel).vm as unknown as { submit: () => Promise<void> })
    .submit()
  await flushPromises()
}

describe('BulkUploadView (bulk tab of NewRequestView)', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    resetMockOnboardingData()
    pinia = createPinia()
    setActivePinia(pinia)
    router = createRouter({ history: createMemoryHistory(), routes })
    i18n.global.locale.value = 'en-GB'
  })

  it('locks the upload step until a country is selected', async () => {
    const wrapper = await mountBulk()

    expect(wrapper.find('[data-testid="upload-locked"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="bulk-submit"]').attributes('disabled')).toBeDefined()

    await wrapper.find('[data-testid="bulk-country"]').setValue('NL')

    expect(wrapper.find('[data-testid="upload-locked"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="upload-dropzone"]').exists()).toBe(true)
  })

  it('shows the chosen file and enables submission', async () => {
    const wrapper = await mountBulk()

    await readyToSubmit(wrapper)

    expect(wrapper.find('[data-testid="file-card"]').text()).toContain('onboarding-nl.xlsx')
    expect(wrapper.find('[data-testid="bulk-submit"]').attributes('disabled')).toBeUndefined()
  })

  // The mock's task list reports the accepted import running on the first read and finished on the next,
  // POLL_INTERVAL_MS later: the rows land all at once, when the task succeeds.
  describe('an accepted upload', () => {
    beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }))
    afterEach(() => vi.useRealTimers())

    it('imports the sheet in the background and reports created rows plus duplicate warnings', async () => {
      const wrapper = await mountBulk()
      const before = (await onboardingDataSource.listOnboardingRequests()).length

      await readyToSubmit(wrapper)
      await wrapper.find('[data-testid="bulk-submit"]').trigger('click')
      await flushPromises()

      expect(wrapper.find('[data-testid="import-task-banner"]').attributes('data-status')).toBe('RUNNING')
      expect((await onboardingDataSource.listOnboardingRequests()).length).toBe(before)

      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS)
      await flushPromises()

      expect(wrapper.find('[data-testid="import-task-banner"]').attributes('data-status')).toBe('SUCCEEDED')
      expect(wrapper.find('[data-testid="import-warnings"]').text()).toContain(
        'An onboarding request with KvK number 68750110 is already in progress.',
      )
      expect(wrapper.find('[data-testid="import-warnings"]').text()).not.toContain('Waalhaven')
      expect((await onboardingDataSource.listOnboardingRequests()).length).toBe(before + 3)
    })

    // Tier-2 equivalent of the old browser E2E's "the queue grew by exactly the
    // imported row count, never a partial import": the persistence
    // half is already proven at tier 1 by BulkImportResourceTest, so here the
    // seam boundary itself is what needs proving — one upload, and the count
    // the finished task reports matches what actually landed.
    it('lands the reported rows through one all-or-nothing call to the import seam', async () => {
      const importSpy = vi.spyOn(onboardingDataSource, 'importOnboardingRequests')
      const wrapper = await mountBulk()
      const before = (await onboardingDataSource.listOnboardingRequests()).length

      await readyToSubmit(wrapper)
      await wrapper.find('[data-testid="bulk-submit"]').trigger('click')
      await flushPromises()
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS)
      await flushPromises()

      const after = (await onboardingDataSource.listOnboardingRequests()).length
      const accepted = await importSpy.mock.results[0]!.value
      const [finished] = await onboardingDataSource.listBackgroundTasks()
      expect(finished!.id).toBe(accepted.taskId)
      expect(importResultOf(finished!)?.created).toHaveLength(after - before)
      expect(importSpy).toHaveBeenCalledOnce()
      expect(wrapper.find('[data-testid="import-task-banner"]').attributes('data-status')).toBe('SUCCEEDED')
    })
  })

  it('lists the row errors when the whole file is rejected, and hard-blocks resubmission', async () => {
    const wrapper = await mountBulk()
    const before = (await onboardingDataSource.listOnboardingRequests()).length

    await selectCountryAndChooseFile(wrapper, 'invalid-rows.xlsx')
    await wrapper.find('[data-testid="bulk-submit"]').trigger('click')
    await flushPromises()

    const issues = wrapper.find('[data-testid="import-errors"]')
    expect(issues.text()).toContain('Row 4')
    expect(issues.text()).toContain('must be a valid email address')
    expect((await onboardingDataSource.listOnboardingRequests()).length).toBe(before)

    // The report still names an invalid row: submit is blocked, not just left
    // clickable-but-doomed, until the admin picks a different file.
    expect(wrapper.find('[data-testid="bulk-submit"]').attributes('disabled')).toBeDefined()

    // Accepting a different sheet is what supersedes the report; removing the
    // file only brings the picker back (see the next test).
    await wrapper.find('[data-testid="remove-file"]').trigger('click')
    await chooseFile(wrapper, 'onboarding-nl.xlsx')
    expect(wrapper.find('[data-testid="import-errors"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="bulk-submit"]').attributes('disabled')).toBeUndefined()
  })

  // Removing the file is how the admin gets back to the picker while they fix
  // the sheet the report describes (COMP-877), so the report has to outlive the
  // file card: it is a verdict on the sheet, not on the card holding it.
  it('keeps the row-error report when the file is removed, and brings the picker back', async () => {
    const wrapper = await mountBulk()

    await selectCountryAndChooseFile(wrapper, 'invalid-rows.xlsx')
    await wrapper.find('[data-testid="bulk-submit"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="import-errors"]').exists()).toBe(true)

    await wrapper.find('[data-testid="remove-file"]').trigger('click')

    expect(wrapper.find('[data-testid="import-errors"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="file-card"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="upload-dropzone"]').exists()).toBe(true)

    await chooseFile(wrapper, 'onboarding-nl.xlsx')

    expect(wrapper.find('[data-testid="import-errors"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="bulk-submit"]').attributes('disabled')).toBeUndefined()
  })

  // A file the panel refuses locally never reached the server, so it is no
  // verdict on the report the server did give: the row-error list has to stay
  // until a file is actually accepted. Removing the file keeps that report and
  // renders the dropzone again, so this is the route a user actually has.
  it('keeps the server row-error report while a locally refused file is chosen', async () => {
    const wrapper = await mountBulk()

    await selectCountryAndChooseFile(wrapper, 'invalid-rows.xlsx')
    await wrapper.find('[data-testid="bulk-submit"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="import-errors"]').exists()).toBe(true)

    await wrapper.find('[data-testid="remove-file"]').trigger('click')
    await chooseFile(wrapper, 'requests.pdf')

    expect(wrapper.find('[data-testid="import-errors"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="file-rejected-detail"]').text()).toBe(
      'requests.pdf was not read, so no rows were processed.',
    )

    // Accepting a file is what supersedes the report — and it clears the
    // refusal with it.
    await chooseFile(wrapper, 'onboarding-nl.xlsx')

    expect(wrapper.find('[data-testid="import-errors"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="file-rejected"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="file-card"]').text()).toContain('onboarding-nl.xlsx')
  })

  // The real backend resolves every NotBlank constraint to the same bare "must not be blank", so the column
  // carrying the violation is the only thing telling two failures in one row apart.
  it('names the offending column, so two bare violations in one row stay distinguishable', async () => {
    vi.spyOn(onboardingDataSource, 'importOnboardingRequests').mockRejectedValue(
      new ImportValidationError([
        { row: 4, column: 'Naam', message: 'must not be blank' },
        { row: 4, column: 'Contact volledige naam', message: 'must not be blank' },
      ]),
    )
    const wrapper = await mountBulk()

    await selectCountryAndChooseFile(wrapper, 'invalid-rows.xlsx')
    await wrapper.find('[data-testid="bulk-submit"]').trigger('click')
    await flushPromises()

    const columns = wrapper.findAll('[data-testid="import-error-column"]').map((c) => c.text())
    expect(columns).toEqual(['Naam:', 'Contact volledige naam:'])
  })

  // Row and column can both repeat (two violations on one cell), so they cannot identify an entry. Vue only
  // flags duplicate keys when an already-mounted keyed list is patched, hence the in-place update.
  it('shows two errors sharing row and column, each with its own message, without duplicate keys', async () => {
    vi.spyOn(onboardingDataSource, 'importOnboardingRequests').mockRejectedValue(
      new ImportValidationError([{ row: 1, column: 'Adres', message: 'first' }]),
    )
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const wrapper = await mountBulk()

    await selectCountryAndChooseFile(wrapper, 'invalid-rows.xlsx')
    await wrapper.find('[data-testid="bulk-submit"]').trigger('click')
    await flushPromises()

    const panel = wrapper.findComponent(BulkUploadPanel).vm as unknown as {
      rowErrors: { row: number; column: string; message: string; key?: string; params?: Record<string, string> }[]
    }
    panel.rowErrors = [
      { row: 4, column: 'Naam', message: 'must not be blank', key: 'onboarding.validation.legalName.notBlank' },
      { row: 4, column: 'Naam', message: 'too long', key: 'onboarding.validation.legalName.size', params: { max: '100' } },
    ]
    await flushPromises()

    const list = wrapper.find('[data-testid="import-errors"]')
    expect(list.findAll('[data-testid="import-error-column"]').map((c) => c.text())).toEqual(['Naam:', 'Naam:'])
    expect(list.text()).toContain('This field is required.')
    expect(list.text()).toContain('The organisation name must be at most 100 characters.')
    expect(warn.mock.calls.flat().join(' ')).not.toContain('Duplicate keys')
  })

  async function rejectWith(errors: { row: number; column: string; message: string; key?: string }[]) {
    vi.spyOn(onboardingDataSource, 'importOnboardingRequests').mockRejectedValue(new ImportValidationError(errors))
    const wrapper = await mountBulk()
    await selectCountryAndChooseFile(wrapper, 'invalid-rows.xlsx')
    await wrapper.find('[data-testid="bulk-submit"]').trigger('click')
    await flushPromises()
    return wrapper
  }

  it('counts distinct rows in the heading, not errors', async () => {
    const wrapper = await rejectWith([
      { row: 3, column: 'applicantEmail', message: 'must not be blank' },
      { row: 3, column: 'applicantEmail', message: 'must be a well-formed email address' },
    ])
    expect(wrapper.get('[data-testid="import-errors-title"]').text()).toBe(
      '1 row needs attention — nothing was imported',
    )
  })

  it('uses the plural heading for errors on several rows', async () => {
    const wrapper = await rejectWith([
      { row: 2, column: 'legalName', message: 'must not be blank' },
      { row: 3, column: 'applicantEmail', message: 'must not be blank' },
    ])
    expect(wrapper.get('[data-testid="import-errors-title"]').text()).toBe(
      '2 rows need attention — nothing was imported',
    )
  })

  it('renders two violations on the same cell as separate items without a duplicate-key warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const wrapper = await rejectWith([
      { row: 3, column: 'applicantEmail', message: 'must not be blank', key: 'onboarding.validation.applicantEmail.notBlank' },
      {
        row: 3,
        column: 'applicantEmail',
        message: 'must be a well-formed email address',
        key: 'onboarding.validation.applicantEmail.email',
      },
    ])
    // Vue checks keys only when a keyed list is patched, not on first mount, so re-render the list.
    const panel = wrapper.findComponent(BulkUploadPanel).vm as unknown as { rowErrors: { row: number; column: string; message: string }[] }
    const same = panel.rowErrors
    panel.rowErrors = [{ row: 9, column: 'legalName', message: 'first' }, ...same, { row: 8, column: 'legalName', message: 'last' }]
    await flushPromises()
    panel.rowErrors = same
    await flushPromises()
    const items = wrapper.findAll('[data-testid="import-error-item"]')
    expect(items).toHaveLength(2)
    expect(items[0]!.text()).toContain('This field is required.')
    expect(items[1]!.text()).toContain('must be a valid email address')
    expect(warn.mock.calls.filter((c) => String(c[0]).includes('Duplicate key'))).toEqual([])
  })

  // A wrong extension no longer reaches the backend (COMP-813), so the
  // whole-file failure is now provoked the way the real server provokes it:
  // an accepted .xlsx whose contents the parser cannot read.
  it('reports a whole-file failure when the server cannot read the workbook', async () => {
    vi.spyOn(onboardingDataSource, 'importOnboardingRequests').mockRejectedValueOnce(
      new ImportFileError('Only .xlsx files are accepted'),
    )
    const wrapper = await mountBulk()

    await selectCountryAndChooseFile(wrapper, 'not-really-a-workbook.xlsx')
    await wrapper.find('[data-testid="bulk-submit"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="import-file-error"]').exists()).toBe(true)
  })

  it.each([
    'The header row must match the import template exactly, in order: Naam, KvK',
    'The workbook must contain exactly one sheet, but carries 2',
  ])('shows the server reason beneath the generic message: %s', async (reason) => {
    vi.spyOn(onboardingDataSource, 'importOnboardingRequests').mockRejectedValueOnce(
      new ImportFileError('Bad Request', reason),
    )
    const wrapper = await mountBulk()

    await selectCountryAndChooseFile(wrapper, 'requests.xlsx')
    await wrapper.find('[data-testid="bulk-submit"]').trigger('click')
    await flushPromises()

    // Exactly the generic message: the reason is a line of its own, not appended to it.
    expect(wrapper.find('[data-testid="import-file-error"]').text()).toBe(i18n.global.t('bulk.fileError'))
    expect(wrapper.find('[data-testid="import-file-error-reason"]').text()).toBe(reason)
  })

  it.each([
    ['only a title', 'Bad Request'],
    ['nothing', 'The request failed with HTTP 400'],
  ])('shows only the generic message when the server sent %s', async (_label, message) => {
    vi.spyOn(onboardingDataSource, 'importOnboardingRequests').mockRejectedValueOnce(
      new ImportFileError(message),
    )
    const wrapper = await mountBulk()

    await selectCountryAndChooseFile(wrapper, 'requests.xlsx')
    await wrapper.find('[data-testid="bulk-submit"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="import-file-error"]').text()).toContain(
      i18n.global.t('bulk.fileError'),
    )
    expect(wrapper.find('[data-testid="import-file-error-reason"]').exists()).toBe(false)
  })

  // A banner about the last submit is a verdict on the file that was held at
  // the time, so it must not outlive removing that file — otherwise the admin
  // is back at the picker with a failure still shouting about a sheet that is
  // no longer there (COMP-881). The row-error report is the deliberate
  // exception (COMP-877): it lists the rows to fix, which is exactly what the
  // admin needs while the picker is open.
  it('clears the whole-file failure when the file is removed, and brings the picker back', async () => {
    vi.spyOn(onboardingDataSource, 'importOnboardingRequests').mockRejectedValueOnce(
      new ImportFileError('Bad Request', 'The workbook could not be read'),
    )
    const wrapper = await mountBulk()

    await selectCountryAndChooseFile(wrapper, 'not-really-a-workbook.xlsx')
    await wrapper.find('[data-testid="bulk-submit"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="import-file-error"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="import-file-error-reason"]').exists()).toBe(true)
    // The file survives a failed submit — which is what makes remove reachable.
    expect(wrapper.find('[data-testid="file-card"]').exists()).toBe(true)

    await wrapper.find('[data-testid="remove-file"]').trigger('click')

    expect(wrapper.find('[data-testid="import-file-error"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="import-file-error-reason"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="upload-dropzone"]').exists()).toBe(true)
  })

  it('clears the transport-level failure when the file is removed, and brings the picker back', async () => {
    vi.spyOn(onboardingDataSource, 'importOnboardingRequests').mockRejectedValueOnce(
      new ApiError(502, 'The backend is unreachable', 'upstream-unreachable'),
    )
    const wrapper = await mountBulk()

    await selectCountryAndChooseFile(wrapper, 'requests.xlsx')
    await wrapper.find('[data-testid="bulk-submit"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="upload-error"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="file-card"]').exists()).toBe(true)

    await wrapper.find('[data-testid="remove-file"]').trigger('click')

    expect(wrapper.find('[data-testid="upload-error"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="upload-dropzone"]').exists()).toBe(true)
  })

  // The server answers a non-.xlsx name with a whole-file 400 after the upload
  // has already crossed the wire; the same rule applied locally spares the
  // round-trip and names the file that was refused.
  it('rejects a file whose name is not .xlsx without asking the server', async () => {
    const importSpy = vi.spyOn(onboardingDataSource, 'importOnboardingRequests')
    const wrapper = await mountBulk()

    await selectCountryAndChooseFile(wrapper, 'requests.pdf')

    const rejected = wrapper.find('[data-testid="file-rejected"]')
    expect(rejected.exists()).toBe(true)
    expect(rejected.find('[data-testid="file-rejected-title"]').text()).toBe(
      'Unsupported file format. Please upload an .xlsx file.',
    )
    expect(rejected.find('[data-testid="file-rejected-detail"]').text()).toBe(
      'requests.pdf was not read, so no rows were processed.',
    )
    expect(wrapper.find('[data-testid="file-card"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="bulk-submit"]').attributes('disabled')).toBeDefined()

    await attemptSubmit(wrapper)

    expect(importSpy).not.toHaveBeenCalled()
  })

  // BulkImportService.parse lowercases the filename before its endsWith check,
  // so a locally stricter test would refuse files the server accepts.
  it('accepts an .xlsx whatever the case of its extension', async () => {
    const wrapper = await mountBulk()

    await selectCountryAndChooseFile(wrapper, 'REQUESTS.XLSX')

    expect(wrapper.find('[data-testid="file-rejected"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="file-card"]').text()).toContain('REQUESTS.XLSX')
  })

  // An empty workbook can only fail, and the server pays a whole upload to say
  // so; the size is knowable here without opening the file.
  it('rejects a zero-byte .xlsx without asking the server', async () => {
    const importSpy = vi.spyOn(onboardingDataSource, 'importOnboardingRequests')
    const wrapper = await mountBulk()

    await wrapper.find('[data-testid="bulk-country"]').setValue('NL')
    await chooseFile(wrapper, 'empty.xlsx', [])

    const rejected = wrapper.find('[data-testid="file-rejected"]')
    expect(rejected.exists()).toBe(true)
    expect(rejected.find('[data-testid="file-rejected-title"]').text()).toBe(
      '"empty.xlsx" is empty. Upload the filled-in .xlsx template.',
    )
    expect(rejected.find('[data-testid="file-rejected-detail"]').text()).toBe(
      'empty.xlsx was not read, so no rows were processed.',
    )
    expect(wrapper.find('[data-testid="file-card"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="bulk-submit"]').attributes('disabled')).toBeDefined()

    await attemptSubmit(wrapper)

    expect(importSpy).not.toHaveBeenCalled()
  })

  // The dropzone's own copy says "Drop your Excel file here", so a drop has to
  // do what Choose file does, through the same local refusal rules.
  describe('dropping a file on the dropzone', () => {
    it('accepts a dropped .xlsx like a chosen one', async () => {
      const wrapper = await mountBulk()
      await wrapper.find('[data-testid="bulk-country"]').setValue('NL')

      await dropFile(wrapper, 'members.xlsx')

      expect(wrapper.find('[data-testid="file-card"]').text()).toContain('members.xlsx')
      expect(wrapper.find('[data-testid="file-card"]').text()).toContain(i18n.global.t('bulk.fileReady'))
      expect(wrapper.find('[data-testid="bulk-submit"]').attributes('disabled')).toBeUndefined()
    })

    it('refuses a dropped non-.xlsx without asking the server', async () => {
      const importSpy = vi.spyOn(onboardingDataSource, 'importOnboardingRequests')
      const wrapper = await mountBulk()
      await wrapper.find('[data-testid="bulk-country"]').setValue('NL')

      await dropFile(wrapper, 'members.csv')

      expect(wrapper.find('[data-testid="file-rejected-title"]').text()).toBe(i18n.global.t('bulk.rejected.notXlsx'))
      expect(wrapper.find('[data-testid="file-rejected-detail"]').text()).toBe(
        i18n.global.t('bulk.rejected.notRead', { name: 'members.csv' }),
      )
      expect(wrapper.find('[data-testid="file-card"]').exists()).toBe(false)
      await attemptSubmit(wrapper)
      expect(importSpy).not.toHaveBeenCalled()
    })

    it('refuses a dropped zero-byte .xlsx as empty', async () => {
      const wrapper = await mountBulk()
      await wrapper.find('[data-testid="bulk-country"]').setValue('NL')

      await dropFile(wrapper, 'empty.xlsx', [])

      expect(wrapper.find('[data-testid="file-rejected-title"]').text()).toBe(
        i18n.global.t('bulk.rejected.empty', { name: 'empty.xlsx' }),
      )
      expect(wrapper.find('[data-testid="file-rejected-detail"]').text()).toBe(
        i18n.global.t('bulk.rejected.notRead', { name: 'empty.xlsx' }),
      )
      expect(wrapper.find('[data-testid="file-card"]').exists()).toBe(false)
    })

    it('default-prevents dragover and dragenter so the browser allows the drop', async () => {
      const wrapper = await mountBulk()
      await wrapper.find('[data-testid="bulk-country"]').setValue('NL')
      const zone = wrapper.find('[data-testid="upload-dropzone"]').element

      for (const type of ['dragover', 'dragenter']) {
        const event = new Event(type, { cancelable: true, bubbles: true })
        zone.dispatchEvent(event)
        expect(event.defaultPrevented).toBe(true)
      }
    })

    it('ignores a drop that carries no files', async () => {
      const wrapper = await mountBulk()
      await wrapper.find('[data-testid="bulk-country"]').setValue('NL')

      await wrapper.find('[data-testid="upload-dropzone"]').trigger('drop', { dataTransfer: { files: [] } })

      expect(wrapper.find('[data-testid="file-card"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="file-rejected"]').exists()).toBe(false)
    })
  })

  // The refusal is the design drop's red box (2026-09-21, state
  // bulkFormatError): a title naming the reason and a second line naming the
  // file that was not read, above the dropzone so it is read before the admin
  // picks again.
  describe('the local refusal box', () => {
    const NOT_XLSX_TITLE = 'Unsupported file format. Please upload an .xlsx file.'
    const notRead = (name: string) => `${name} was not read, so no rows were processed.`

    function refusal(wrapper: VueWrapper) {
      const box = wrapper.find('[data-testid="file-rejected"]')
      return {
        box,
        title: box.find('[data-testid="file-rejected-title"]'),
        detail: box.find('[data-testid="file-rejected-detail"]'),
      }
    }

    it.each(['organisations.xls', 'notes.txt'])('refuses a chosen %s as an unsupported format', async (name) => {
      const wrapper = await mountBulk()

      await selectCountryAndChooseFile(wrapper, name)

      const { box, title, detail } = refusal(wrapper)
      expect(box.attributes('role')).toBe('alert')
      expect(title.text()).toBe(NOT_XLSX_TITLE)
      expect(detail.text()).toBe(notRead(name))
    })

    it('refuses a dropped members.csv as an unsupported format', async () => {
      const wrapper = await mountBulk()
      await wrapper.find('[data-testid="bulk-country"]').setValue('NL')

      await dropFile(wrapper, 'members.csv')

      expect(refusal(wrapper).title.text()).toBe(NOT_XLSX_TITLE)
      expect(refusal(wrapper).detail.text()).toBe(notRead('members.csv'))
    })

    it('refuses an empty .xlsx with its own title and the same second line', async () => {
      const wrapper = await mountBulk()
      await wrapper.find('[data-testid="bulk-country"]').setValue('NL')

      await chooseFile(wrapper, 'members.xlsx', [])

      expect(refusal(wrapper).title.text()).toBe('"members.xlsx" is empty. Upload the filled-in .xlsx template.')
      expect(refusal(wrapper).detail.text()).toBe(notRead('members.xlsx'))
    })

    it('sits above the dropzone in Step 2', async () => {
      const wrapper = await mountBulk()

      await selectCountryAndChooseFile(wrapper, 'notes.txt')

      const box = refusal(wrapper).box.element
      const dropzone = wrapper.find('[data-testid="upload-dropzone"]').element
      expect(box.parentElement).toBe(dropzone.parentElement)
      expect(box.compareDocumentPosition(dropzone) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    it.each([
      [
        'nl-NL',
        'Niet-ondersteund bestandsformaat. Upload een .xlsx-bestand.',
        '"leeg.xlsx" is leeg. Upload het ingevulde .xlsx-sjabloon.',
        (name: string) => `${name} is niet gelezen, dus er zijn geen rijen verwerkt.`,
      ],
      [
        'de-DE',
        'Nicht unterstütztes Dateiformat. Bitte laden Sie eine .xlsx-Datei hoch.',
        '"leeg.xlsx" ist leer. Laden Sie die ausgefüllte .xlsx-Vorlage hoch.',
        (name: string) => `${name} wurde nicht gelesen, daher wurden keine Zeilen verarbeitet.`,
      ],
    ])('speaks %s for both reasons', async (locale, notXlsxTitle, emptyTitle, detail) => {
      i18n.global.locale.value = locale as typeof i18n.global.locale.value
      const wrapper = await mountBulk()
      await wrapper.find('[data-testid="bulk-country"]').setValue('NL')

      await chooseFile(wrapper, 'notes.txt')
      expect(refusal(wrapper).title.text()).toBe(notXlsxTitle)
      expect(refusal(wrapper).detail.text()).toBe(detail('notes.txt'))

      await chooseFile(wrapper, 'leeg.xlsx', [])
      expect(refusal(wrapper).title.text()).toBe(emptyTitle)
      expect(refusal(wrapper).detail.text()).toBe(detail('leeg.xlsx'))
    })

    it('re-renders in the new language when the locale switches while it is up', async () => {
      const wrapper = await mountBulk()
      await selectCountryAndChooseFile(wrapper, 'notes.txt')
      expect(refusal(wrapper).title.text()).toBe(NOT_XLSX_TITLE)

      i18n.global.locale.value = 'nl-NL'
      await flushPromises()

      expect(refusal(wrapper).title.text()).toBe('Niet-ondersteund bestandsformaat. Upload een .xlsx-bestand.')
      expect(refusal(wrapper).detail.text()).toBe('notes.txt is niet gelezen, dus er zijn geen rijen verwerkt.')
    })
  })

  // A refusal that outlives the file it was about would read as a verdict on
  // the new one, so the panel has to be usable again straight away.
  it('drops the local rejection as soon as a valid sheet is chosen', async () => {
    const wrapper = await mountBulk()

    await wrapper.find('[data-testid="bulk-country"]').setValue('NL')
    await chooseFile(wrapper, 'empty.xlsx', [])
    expect(wrapper.find('[data-testid="file-rejected"]').exists()).toBe(true)

    await chooseFile(wrapper, 'onboarding-nl.xlsx')

    expect(wrapper.find('[data-testid="file-rejected"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="file-card"]').text()).toContain('onboarding-nl.xlsx')
    expect(wrapper.find('[data-testid="bulk-submit"]').attributes('disabled')).toBeUndefined()

    await wrapper.find('[data-testid="bulk-submit"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="import-task-banner"]').exists()).toBe(true)
  })

  it('shows a transport-level failure instead of rethrowing it', async () => {
    vi.spyOn(onboardingDataSource, 'importOnboardingRequests').mockRejectedValueOnce(
      new ApiError(502, 'The backend is unreachable', 'upstream-unreachable'),
    )
    const wrapper = await mountBulk()

    await selectCountryAndChooseFile(wrapper, 'requests.xlsx')
    await wrapper.find('[data-testid="bulk-submit"]').trigger('click')
    await flushPromises()

    const shown = wrapper.find('[data-testid="upload-error"]').text()
    expect(shown).toContain('The server cannot be reached right now. Please try again later.')
    expect(shown).not.toContain('The backend is unreachable')
  })

  it('downloads the import template, saving it under the coupled filename', async () => {
    const blob = new Blob(['workbook'], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })
    vi.spyOn(onboardingDataSource, 'downloadImportTemplate').mockResolvedValueOnce(blob)
    const createUrl = vi.fn(() => 'blob:stub')
    const revokeUrl = vi.fn()
    vi.stubGlobal('URL', { ...URL, createObjectURL: createUrl, revokeObjectURL: revokeUrl })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

    const wrapper = await mountBulk()
    await wrapper.find('[data-testid="bulk-country"]').setValue('NL')
    await wrapper.find('[data-testid="download-template"]').trigger('click')
    await flushPromises()

    expect(onboardingDataSource.downloadImportTemplate).toHaveBeenCalledOnce()
    expect(createUrl).toHaveBeenCalledWith(blob)
    expect(click).toHaveBeenCalledOnce()
    expect(wrapper.find('[data-testid="template-error"]').exists()).toBe(false)

    // The object URL is revoked on the next tick, not synchronously.
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(revokeUrl).toHaveBeenCalledWith('blob:stub')

    vi.unstubAllGlobals()
  })

  it('shows an error when the template download fails', async () => {
    vi.spyOn(onboardingDataSource, 'downloadImportTemplate').mockRejectedValueOnce(
      new ApiError(502, 'The backend is unreachable', 'upstream-unreachable'),
    )

    const wrapper = await mountBulk()
    await wrapper.find('[data-testid="bulk-country"]').setValue('NL')
    await wrapper.find('[data-testid="download-template"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="template-error"]').exists()).toBe(true)
  })

  it('clears a stale template-download failure once the dropzone is shown again', async () => {
    vi.spyOn(onboardingDataSource, 'downloadImportTemplate').mockRejectedValueOnce(
      new ApiError(502, 'The backend is unreachable', 'upstream-unreachable'),
    )

    const wrapper = await mountBulk()
    await wrapper.find('[data-testid="bulk-country"]').setValue('NL')
    await wrapper.find('[data-testid="download-template"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="template-error"]').exists()).toBe(true)

    await chooseFile(wrapper, 'onboarding-nl.xlsx')
    await wrapper.find('[data-testid="remove-file"]').trigger('click')

    expect(wrapper.find('[data-testid="template-error"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="upload-dropzone"]').exists()).toBe(true)
  })

  it('switches back to the single-form tab on the same screen', async () => {
    const wrapper = await mountBulk()

    expect(wrapper.find('[data-testid="tab-bulk"]').attributes('aria-selected')).toBe('true')

    await wrapper.find('[data-testid="tab-single"]').trigger('click')
    await flushPromises()

    expect(router.currentRoute.value.path).toBe('/admin/requests/new')
    expect(router.currentRoute.value.query.tab).toBeUndefined()
    expect(wrapper.find('[data-testid="field-legalName"]').exists()).toBe(true)
  })

  // A file dropped beside the dropzone would otherwise make the browser open it
  // and navigate away from the half-filled form; only the dropzone accepts files.
  describe('drag and drop outside the dropzone', () => {
    function fire(type: 'dragover' | 'drop', target: EventTarget, files: File[] = []) {
      const event = new Event(type, { cancelable: true, bubbles: true })
      Object.defineProperty(event, 'dataTransfer', { value: { files, dropEffect: 'copy' } })
      target.dispatchEvent(event)
      return event
    }

    it('default-prevents dragover and drop outside the dropzone while mounted', async () => {
      await mountBulk()

      expect(fire('dragover', document.body).defaultPrevented).toBe(true)
      expect(fire('drop', document.body).defaultPrevented).toBe(true)
    })

    it('shows the no-drop cursor outside the dropzone and leaves it alone on the dropzone', async () => {
      const host = document.body.appendChild(document.createElement('div'))
      const wrapper = await mountBulk({ attachTo: host })
      await wrapper.find('[data-testid="bulk-country"]').setValue('NL')

      const outside = fire('dragover', wrapper.find('[data-testid="bulk-country"]').element)
      const onDropzone = fire('dragover', wrapper.find('[data-testid="upload-dropzone"]').element)

      expect((outside as DragEvent).dataTransfer?.dropEffect).toBe('none')
      expect((onDropzone as DragEvent).dataTransfer?.dropEffect).toBe('copy')
    })

    // Attached, so a drop on the panel's own country select really bubbles past
    // the document listener on its way out.
    it('does not accept a file dropped next to the dropzone', async () => {
      const host = document.body.appendChild(document.createElement('div'))
      const wrapper = await mountBulk({ attachTo: host })
      await wrapper.find('[data-testid="bulk-country"]').setValue('NL')

      const nextToDropzone = wrapper.find('[data-testid="bulk-country"]').element
      const drop = fire('drop', nextToDropzone, [new File(['stub'], 'members.xlsx')])
      await flushPromises()

      expect(drop.defaultPrevented).toBe(true)

      expect(wrapper.find('[data-testid="file-card"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="file-rejected"]').exists()).toBe(false)
    })

    it('restores the browser defaults once the panel unmounts', async () => {
      const wrapper = await mountBulk()
      expect(fire('dragover', document.body).defaultPrevented).toBe(true)
      wrapper.unmount()

      expect(fire('dragover', document.body).defaultPrevented).toBe(false)
      expect(fire('drop', document.body).defaultPrevented).toBe(false)
    })

    it('restores the browser defaults when switching to the single tab', async () => {
      await mountBulk()
      expect(fire('dragover', document.body).defaultPrevented).toBe(true)
      await router.replace('/admin/requests/new')
      await flushPromises()

      expect(fire('dragover', document.body).defaultPrevented).toBe(false)
      expect(fire('drop', document.body).defaultPrevented).toBe(false)
    })
  })
})
