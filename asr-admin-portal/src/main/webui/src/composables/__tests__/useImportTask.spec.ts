import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'

import { onboardingDataSource, type BackgroundTask } from '@/data'
import {
  DISMISSED_TASKS_STORAGE_KEY,
  MAX_UNLISTED_POLLS,
  POLL_INTERVAL_MS,
  SUCCEEDED_DISMISS_MS,
  useImportTask,
} from '@/composables/useImportTask'

/**
 * The import notice follows GET /v1/background-tasks through the data source,
 * stubbed here with fake timers: one read when the page loads, a read every
 * POLL_INTERVAL_MS while a task runs, and none otherwise.
 */
function task(id: string, state: BackgroundTask['state'], overrides: Partial<BackgroundTask> = {}): BackgroundTask {
  return {
    id,
    kind: 'BULK_IMPORT',
    label: `${id}.xlsx`,
    total: 120,
    startedAt: '2026-10-26T10:00:00Z',
    finishedAt: state === 'RUNNING' || state === 'FAILED_UNKNOWN' ? null : '2026-10-26T10:05:00Z',
    state,
    outcome: null,
    ...overrides,
  }
}

const succeeded = (id: string) =>
  task(id, 'SUCCEEDED', { outcome: { key: 'bulkImport.succeeded', created: ['a', 'b'], warnings: [] } })

/** Answers each read with the next list; the last list repeats. */
function answerReads(...lists: BackgroundTask[][]) {
  const remaining = [...lists]
  return vi
    .spyOn(onboardingDataSource, 'listBackgroundTasks')
    .mockImplementation(() => Promise.resolve(remaining.length > 1 ? remaining.shift()! : remaining[0]!))
}

async function advance(ms: number) {
  await vi.advanceTimersByTimeAsync(ms)
  await flushPromises()
}

describe('useImportTask', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    localStorage.clear()
    useImportTask().reset()
  })

  afterEach(() => {
    useImportTask().reset()
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  describe('reading the task list', () => {
    it('reads once on page load and not again while nothing runs', async () => {
      const list = answerReads([succeeded('done')])

      await useImportTask().load()
      await advance(POLL_INTERVAL_MS * 10)

      expect(list).toHaveBeenCalledTimes(1)
    })

    it('reads every 3 s while a task runs, and stops on the first answer with none running', async () => {
      const list = answerReads([task('t1', 'RUNNING')], [task('t1', 'RUNNING')], [succeeded('t1')])

      await useImportTask().load()
      expect(list).toHaveBeenCalledTimes(1)
      // The 3 s is the ticket's number, written out: a test reading POLL_INTERVAL_MS would pass whatever it is.
      await advance(2999)
      expect(list).toHaveBeenCalledTimes(1)
      await advance(1)
      expect(list).toHaveBeenCalledTimes(2)
      await advance(3000)
      expect(list).toHaveBeenCalledTimes(3)
      await advance(POLL_INTERVAL_MS * 10)

      expect(list).toHaveBeenCalledTimes(3)
    })

    it('starts reading at once when an upload is accepted', async () => {
      const list = answerReads([])
      await useImportTask().load()
      list.mockClear()
      list.mockResolvedValue([task('t1', 'RUNNING')])

      useImportTask().track({ taskId: 't1', total: 120 }, 't1.xlsx')
      await flushPromises()

      expect(list).toHaveBeenCalledTimes(1)
      await advance(POLL_INTERVAL_MS)
      expect(list).toHaveBeenCalledTimes(2)
    })

    it('gives up on an accepted task the list keeps leaving out: its outcome is unknown and reading stops', async () => {
      const list = answerReads([])
      await useImportTask().load()

      useImportTask().track({ taskId: 't1', total: 120 }, 't1.xlsx')
      await flushPromises()
      await advance(POLL_INTERVAL_MS * (MAX_UNLISTED_POLLS + 5))

      expect(list).toHaveBeenCalledTimes(1 + MAX_UNLISTED_POLLS)
      expect(useImportTask().current.value?.task).toMatchObject({
        id: 't1',
        state: 'FAILED_UNKNOWN',
        outcome: { key: 'backgroundTask.outcomeUnknown' },
      })
    })

    it('keeps following an accepted task the list shows before it is given up on', async () => {
      answerReads([], [], [], [task('t1', 'RUNNING')], [succeeded('t1')])
      await useImportTask().load()

      useImportTask().track({ taskId: 't1', total: 120 }, 't1.xlsx')
      await flushPromises()
      await advance(POLL_INTERVAL_MS * 3)

      expect(useImportTask().current.value?.task).toMatchObject({ id: 't1', state: 'SUCCEEDED' })
    })

    it('shows the accepted task as running before the list has answered', async () => {
      answerReads([])
      await useImportTask().load()
      vi.mocked(onboardingDataSource.listBackgroundTasks).mockReturnValue(new Promise(() => {}))

      useImportTask().track({ taskId: 't1', total: 120 }, 't1.xlsx')

      expect(useImportTask().current.value?.task).toMatchObject({ id: 't1', state: 'RUNNING', total: 120 })
    })
  })

  describe('which task is shown', () => {
    it('shows the newest task by its start, and counts the other running ones', async () => {
      answerReads([
        task('older', 'RUNNING', { startedAt: '2026-10-26T09:00:00Z' }),
        task('newest', 'RUNNING', { startedAt: '2026-10-26T11:00:00Z' }),
        task('middle', 'RUNNING', { startedAt: '2026-10-26T10:00:00Z' }),
      ])

      await useImportTask().load()

      expect(useImportTask().current.value?.task.id).toBe('newest')
      expect(useImportTask().current.value?.moreRunning).toBe(2)
    })

    it('does not show a success it finds already finished on page load', async () => {
      answerReads([succeeded('done')])

      await useImportTask().load()

      expect(useImportTask().current.value).toBeNull()
    })

    it('announces a success it saw happen, and lets it go after a while', async () => {
      answerReads([task('t1', 'RUNNING')], [succeeded('t1')])
      await useImportTask().load()

      await advance(POLL_INTERVAL_MS)
      expect(useImportTask().current.value?.task).toMatchObject({ id: 't1', state: 'SUCCEEDED' })

      await advance(SUCCEEDED_DISMISS_MS)
      expect(useImportTask().current.value).toBeNull()
    })

    it('keeps a success on screen while the admin reads it', async () => {
      answerReads([task('t1', 'RUNNING')], [succeeded('t1')])
      await useImportTask().load()
      await advance(POLL_INTERVAL_MS)

      useImportTask().hold()
      await advance(SUCCEEDED_DISMISS_MS * 2)

      expect(useImportTask().current.value?.task.id).toBe('t1')
    })

    it.each(['FAILED', 'FAILED_UNKNOWN'] as const)('shows a %s task it finds on page load', async (state) => {
      answerReads([task('t1', state, { outcome: { key: 'backgroundTask.failed' } })])

      await useImportTask().load()

      expect(useImportTask().current.value?.task).toMatchObject({ id: 't1', state })
    })
  })

  describe('dismissing', () => {
    it('remembers a dismissed failure in localStorage and never shows it again, also after the page reloads', async () => {
      answerReads([task('t1', 'FAILED', { outcome: { key: 'backgroundTask.failed' } })])
      await useImportTask().load()

      useImportTask().dismiss()

      expect(useImportTask().current.value).toBeNull()
      expect(JSON.parse(localStorage.getItem(DISMISSED_TASKS_STORAGE_KEY)!)).toEqual(['t1'])
      useImportTask().reset()
      await useImportTask().load()
      expect(useImportTask().current.value).toBeNull()
    })

    it('forgets a dismissed id once the list no longer reports its task', async () => {
      localStorage.setItem(DISMISSED_TASKS_STORAGE_KEY, JSON.stringify(['gone', 't1']))
      answerReads([task('t1', 'FAILED', { outcome: { key: 'backgroundTask.failed' } })])

      await useImportTask().load()

      expect(JSON.parse(localStorage.getItem(DISMISSED_TASKS_STORAGE_KEY)!)).toEqual(['t1'])
      expect(useImportTask().current.value).toBeNull()
    })

    it('keeps a dismissed given-up task dismissed though the list never reports it', async () => {
      answerReads([])
      await useImportTask().load()
      useImportTask().track({ taskId: 't1', total: 120 }, 't1.xlsx')
      await flushPromises()
      await advance(POLL_INTERVAL_MS * MAX_UNLISTED_POLLS)

      useImportTask().dismiss()
      useImportTask().track({ taskId: 't2', total: 1 }, 't2.xlsx')
      await flushPromises()

      expect(JSON.parse(localStorage.getItem(DISMISSED_TASKS_STORAGE_KEY)!)).toContain('t1')
    })

    it('shows the next task once the newest is dismissed', async () => {
      answerReads([
        task('newer', 'FAILED', { startedAt: '2026-10-26T11:00:00Z' }),
        task('older', 'FAILED_UNKNOWN', { startedAt: '2026-10-26T10:00:00Z' }),
      ])
      await useImportTask().load()

      useImportTask().dismiss()

      expect(useImportTask().current.value?.task.id).toBe('older')
    })
  })
})
