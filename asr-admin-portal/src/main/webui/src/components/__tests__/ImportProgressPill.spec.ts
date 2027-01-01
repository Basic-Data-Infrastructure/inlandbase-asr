import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'

import ImportProgressPill from '@basic-data-infrastructure/admin-portal/components/ImportProgressPill.vue'
import ImportStateIcon from '@basic-data-infrastructure/core-ui/components/ImportStateIcon.vue'
import { i18n } from '@/i18n'
import { onboardingDataSource, type BackgroundTask, type TaskOutcome } from '@/data'
import { POLL_INTERVAL_MS, SUCCEEDED_DISMISS_MS, useImportTask } from '@/composables/useImportTask'

/**
 * The pill reads the module-level import state, which reads the stubbed task
 * list once when the pill mounts and every POLL_INTERVAL_MS while a task runs.
 * The routes are stubs: the pill only needs to know whether it is on the
 * upload screen.
 */
let router: Router

function task(state: BackgroundTask['state'], overrides: Partial<BackgroundTask> = {}): BackgroundTask {
  return {
    id: 't1',
    kind: 'BULK_IMPORT',
    label: 'members-october.xlsx',
    total: 120,
    startedAt: '2026-10-26T10:00:00Z',
    finishedAt: state === 'RUNNING' || state === 'FAILED_UNKNOWN' ? null : '2026-10-26T10:05:00Z',
    state,
    outcome: null,
    ...overrides,
  }
}

const SUCCEEDED = task('SUCCEEDED', {
  outcome: { key: 'bulkImport.succeeded', created: ['a', 'b', 'c'], warnings: [] },
})

/** Answers each read with the next list; the last list repeats. */
function answerReads(...lists: BackgroundTask[][]) {
  const remaining = [...lists]
  return vi
    .spyOn(onboardingDataSource, 'listBackgroundTasks')
    .mockImplementation(() => Promise.resolve(remaining.length > 1 ? remaining.shift()! : remaining[0]!))
}

async function mountPillAt(path: string) {
  router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/admin/requests', component: { template: '<div />' } },
      { path: '/admin/requests/new', component: { template: '<div />' } },
    ],
  })
  await router.push(path)
  await router.isReady()
  const wrapper = mount(ImportProgressPill, { global: { plugins: [router, i18n] } })
  await flushPromises()
  return wrapper
}

async function advance(ms: number) {
  await vi.advanceTimersByTimeAsync(ms)
  await flushPromises()
}

/** A finished import as the pill finds it on page load. */
async function pillShowing(finished: BackgroundTask, path = '/admin/requests') {
  answerReads([finished])
  return mountPillAt(path)
}

describe('ImportProgressPill', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    localStorage.clear()
    useImportTask().reset()
    i18n.global.locale.value = 'en-GB'
  })

  afterEach(() => {
    useImportTask().reset()
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('renders nothing while no import runs', async () => {
    const wrapper = await pillShowing(SUCCEEDED)

    expect(wrapper.find('[data-testid="import-pill"]').exists()).toBe(false)
  })

  describe('while an import runs', () => {
    it('names how many requests it imports, with no progress bar and no way to dismiss it', async () => {
      answerReads([task('RUNNING')])
      const wrapper = await mountPillAt('/admin/requests')

      expect(wrapper.get('[data-testid="import-pill"]').attributes('data-status')).toBe('RUNNING')
      expect(wrapper.get('[data-testid="import-pill-headline"]').text()).toBe('Importing 120 requests…')
      expect(wrapper.find('[role="progressbar"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="import-pill-count"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="import-pill-dismiss"]').exists()).toBe(false)
    })

    it('shows the newest import, and how many more are running', async () => {
      answerReads([
        task('RUNNING', { id: 'older', total: 40, startedAt: '2026-10-26T09:00:00Z' }),
        task('RUNNING', { id: 'newest', total: 75, startedAt: '2026-10-26T11:00:00Z' }),
      ])
      const wrapper = await mountPillAt('/admin/requests')

      expect(wrapper.get('[data-testid="import-pill-headline"]').text()).toBe(
        'Importing 75 requests… (+1 more running)',
      )
    })

    it('words one row and one more running import in the singular', async () => {
      i18n.global.locale.value = 'de-DE'
      answerReads([
        task('RUNNING', { id: 'older', total: 1, startedAt: '2026-10-26T09:00:00Z' }),
        task('RUNNING', { id: 'newest', total: 1, startedAt: '2026-10-26T11:00:00Z' }),
      ])
      const wrapper = await mountPillAt('/admin/requests')
      await wrapper.get('[data-testid="import-pill-toggle"]').trigger('click')

      expect(wrapper.get('[data-testid="import-pill-headline"]').text()).toBe(
        '1 Antrag wird importiert… (+1 weiterer läuft)',
      )
      expect(wrapper.get('[data-testid="import-step-checked"]').text()).toBe('1 Zeile geprüft')
    })

    it('lists exactly the checked rows, the import and the end, and no row counter', async () => {
      answerReads([task('RUNNING')])
      const wrapper = await mountPillAt('/admin/requests')

      await wrapper.get('[data-testid="import-pill-toggle"]').trigger('click')

      const steps = wrapper.findAll('[data-testid^="import-step-"]')
      expect(steps.map((step) => [step.text(), step.attributes('data-state')])).toEqual([
        ['120 rows checked', 'done'],
        ['Importing', 'active'],
        ['Done', 'pending'],
      ])
      expect(wrapper.text()).not.toMatch(/\d+ \/ \d+/)
      expect(wrapper.find('[data-testid="import-pill-info"]').exists()).toBe(false)
    })

    it("draws each step's glyph with the import's one state icon, as the bar and the banner do", async () => {
      answerReads([task('RUNNING')])
      const wrapper = await mountPillAt('/admin/requests')

      await wrapper.get('[data-testid="import-pill-toggle"]').trigger('click')

      const glyphs = wrapper
        .findAll('[data-testid^="import-step-"]')
        .map((step) => step.findComponent(ImportStateIcon).props('state'))
      expect(glyphs).toEqual(['SUCCEEDED', 'RUNNING', 'PENDING'])
      expect(wrapper.findAll('[data-testid="import-pill-log"] svg')).toHaveLength(3)
    })
  })

  describe('when the import succeeds', () => {
    it('turns green with the imported count and a link to the requests, then leaves on its own', async () => {
      answerReads([task('RUNNING')], [SUCCEEDED])
      const wrapper = await mountPillAt('/admin/requests/new?tab=bulk')

      await advance(POLL_INTERVAL_MS)

      expect(wrapper.get('[data-testid="import-pill"]').attributes('data-status')).toBe('SUCCEEDED')
      expect(wrapper.get('[data-testid="import-pill-headline"]').text()).toBe('3 requests imported')
      expect(wrapper.get('[data-testid="import-pill-view"]').attributes('href')).toBe('/admin/requests?import=t1')

      await advance(SUCCEEDED_DISMISS_MS)

      expect(wrapper.find('[data-testid="import-pill"]').exists()).toBe(false)
    })

    it('says the invitations are on their way, as information rather than a step', async () => {
      answerReads([task('RUNNING')], [SUCCEEDED])
      const wrapper = await mountPillAt('/admin/requests')
      await advance(POLL_INTERVAL_MS)

      await wrapper.get('[data-testid="import-pill-toggle"]').trigger('click')

      const steps = wrapper.findAll('[data-testid^="import-step-"]')
      expect(steps.map((step) => [step.text(), step.attributes('data-state')])).toEqual([
        ['120 rows checked', 'done'],
        ['Importing', 'done'],
        ['Done', 'done'],
      ])
      expect(wrapper.get('[data-testid="import-pill-info"]').text()).toBe(
        'Invitations are being sent to the contacts.',
      )
    })

    it('stays while the admin reads the log', async () => {
      answerReads([task('RUNNING')], [SUCCEEDED])
      const wrapper = await mountPillAt('/admin/requests')
      await advance(POLL_INTERVAL_MS)

      await wrapper.get('[data-testid="import-pill-toggle"]').trigger('click')
      await advance(SUCCEEDED_DISMISS_MS * 2)

      expect(wrapper.find('[data-testid="import-pill-log"]').exists()).toBe(true)
    })
  })

  describe('outcome messages, by outcome key', () => {
    // A key from an asr-service newer than this portal's contract: outside the generated union by definition.
    const futureOutcome = { key: 'some.futureKey' } as unknown as TaskOutcome

    it.each<[string, TaskOutcome, BackgroundTask['state'], string, string | null]>([
      [
        'bulkImport.rowsRejected',
        { key: 'bulkImport.rowsRejected', errors: [] },
        'FAILED',
        'Import failed — nothing was imported.',
        null,
      ],
      [
        'bulkImport.identityServiceUnavailable',
        { key: 'bulkImport.identityServiceUnavailable' },
        'FAILED',
        'Import failed — nothing was imported.',
        'The account service did not respond; upload the file again later.',
      ],
      [
        'backgroundTask.failed',
        { key: 'backgroundTask.failed' },
        'FAILED',
        'Import failed — nothing was imported.',
        'Upload the file again.',
      ],
      [
        'backgroundTask.outcomeUnknown',
        { key: 'backgroundTask.outcomeUnknown' },
        'FAILED_UNKNOWN',
        'The outcome of this import is unknown.',
        'Check the request list before uploading again.',
      ],
      ['some.futureKey', futureOutcome, 'FAILED', 'Import failed — nothing was imported.', 'Upload the file again.'],
    ])('%s reads as the all-or-nothing message', async (_key, outcome, state, headline, detail) => {
      const wrapper = await pillShowing(task(state, { outcome }))

      expect(wrapper.get('[data-testid="import-pill-headline"]').text()).toBe(headline)
      // The detail sits in the log, so the pill keeps one height in every state.
      if (!wrapper.find('[data-testid="import-pill-log"]').exists()) {
        await wrapper.get('[data-testid="import-pill-toggle"]').trigger('click')
      }
      const shown = wrapper.find('[data-testid="import-pill-detail"]')
      if (detail === null) expect(shown.exists()).toBe(false)
      else expect(shown.text()).toBe(detail)
    })

    it('offers the request list when the outcome is unknown', async () => {
      const wrapper = await pillShowing(task('FAILED_UNKNOWN', { outcome: { key: 'backgroundTask.outcomeUnknown' } }))

      const link = wrapper.get('[data-testid="import-pill-view"]')
      expect(link.text()).toBe('View requests →')
      expect(link.attributes('href')).toBe('/admin/requests')
    })

    it('never says some rows were created', async () => {
      // Off the upload screen a failure opens its log by itself.
      const wrapper = await pillShowing(task('FAILED', { outcome: { key: 'backgroundTask.failed' } }))

      expect(wrapper.find('[data-testid="import-pill-log"]').exists()).toBe(true)
      expect(wrapper.text()).not.toMatch(/created|stopped at/i)
      expect(wrapper.get('[data-testid="import-step-importing"]').attributes('data-state')).toBe('failed')
    })
  })

  describe('when the outcome is unknown', () => {
    it('opens the log by itself on another screen, so what to check is on screen', async () => {
      answerReads([task('RUNNING')], [task('FAILED_UNKNOWN', { outcome: { key: 'backgroundTask.outcomeUnknown' } })])
      const wrapper = await mountPillAt('/admin/requests')
      await advance(POLL_INTERVAL_MS)

      expect(wrapper.get('[data-testid="import-pill"]').attributes('data-status')).toBe('FAILED_UNKNOWN')
      expect(wrapper.get('[data-testid="import-pill-detail"]').text()).toBe('Check the request list before uploading again.')
    })

    it('keeps the log shut on the upload screen', async () => {
      answerReads([task('RUNNING')], [task('FAILED_UNKNOWN', { outcome: { key: 'backgroundTask.outcomeUnknown' } })])
      const wrapper = await mountPillAt('/admin/requests/new?tab=bulk')
      await advance(POLL_INTERVAL_MS)

      expect(wrapper.find('[data-testid="import-pill-log"]').exists()).toBe(false)
    })
  })

  describe('when the import fails', () => {
    it('opens the log by itself on another screen, and offers no link back to the upload', async () => {
      answerReads([task('RUNNING')], [task('FAILED', { outcome: { key: 'backgroundTask.failed' } })])
      const wrapper = await mountPillAt('/admin/requests')
      await advance(POLL_INTERVAL_MS)

      expect(wrapper.get('[data-testid="import-pill"]').attributes('data-status')).toBe('FAILED')
      expect(wrapper.find('[data-testid="import-pill-log"]').exists()).toBe(true)
      expect(wrapper.find('[data-testid="import-pill-reupload"]').exists()).toBe(false)
      expect(wrapper.find('a[href="/admin/requests/new?tab=bulk"]').exists()).toBe(false)
    })

    it('keeps the log shut on the upload screen', async () => {
      answerReads([task('RUNNING')], [task('FAILED', { outcome: { key: 'backgroundTask.failed' } })])
      const wrapper = await mountPillAt('/admin/requests/new?tab=bulk')
      await advance(POLL_INTERVAL_MS)

      expect(wrapper.find('[data-testid="import-pill-log"]').exists()).toBe(false)
    })

    it('shuts the log it opened when the admin goes to the upload screen', async () => {
      const wrapper = await pillShowing(task('FAILED', { outcome: { key: 'bulkImport.rowsRejected', errors: [] } }))
      expect(wrapper.find('[data-testid="import-pill-log"]').exists()).toBe(true)

      await router.push('/admin/requests/new?tab=bulk')
      await flushPromises()

      // The upload panel lists the rejected rows beneath the pill; an open log would cover them.
      expect(wrapper.get('[data-testid="import-pill"]').attributes('data-status')).toBe('FAILED')
      expect(wrapper.find('[data-testid="import-pill-log"]').exists()).toBe(false)
    })

    it('lists the rejected rows in its log, laid out as the upload panel lists them', async () => {
      const wrapper = await pillShowing(
        task('FAILED', {
          outcome: {
            key: 'bulkImport.rowsRejected',
            errors: [
              { field: 'row[4].identifiers', key: 'unknown.key', column: 'KVK', params: {} },
              { field: 'row[7].legalName', key: 'onboarding.validation.legalName.notBlank', column: null, params: {} },
            ],
          },
        }),
      )

      const log = wrapper.get('[data-testid="import-pill-log"]')
      expect(log.get('[data-testid="import-errors-title"]').text()).toBe(
        '2 rows need attention — nothing was imported',
      )
      expect(log.findAll('[data-testid="import-error-item"]').map((row) => row.text())).toEqual([
        'Row 4KVK: This row was rejected.',
        'Row 7legalName: This field is required.',
      ])
    })

    it('lists no rows for a failure that rejected none', async () => {
      const wrapper = await pillShowing(task('FAILED', { outcome: { key: 'backgroundTask.failed' } }))

      expect(wrapper.get('[data-testid="import-pill-log"]').find('[data-testid="import-errors"]').exists()).toBe(false)
    })

    it('stays until the admin dismisses it', async () => {
      const wrapper = await pillShowing(task('FAILED', { outcome: { key: 'backgroundTask.failed' } }))
      await advance(SUCCEEDED_DISMISS_MS * 2)
      expect(wrapper.find('[data-testid="import-pill"]').exists()).toBe(true)

      await wrapper.get('[data-testid="import-pill-dismiss"]').trigger('click')

      expect(wrapper.find('[data-testid="import-pill"]').exists()).toBe(false)
    })
  })
})
