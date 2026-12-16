import { computed, reactive, type ComputedRef } from 'vue'

import { onboardingDataSource, type BackgroundTask, type ImportAccepted } from '@/data'
import { IMPORT_OUTCOME } from '@/lib/bulkImportOutcome'

/**
 * The admin's bulk imports as asr-service reports them (GET /v1/background-tasks, TDR-CORE-0085), for the
 * import progress pill the admin shell mounts on every screen. Module-level like `useToasts`, so the
 * upload panel that starts an import and the shell that shows it read the same state without a store
 * or prop-drilling.
 *
 * The list is read once when the page loads, then every {@link POLL_INTERVAL_MS} while a task runs, and
 * not at all otherwise. asr-service reports no progress inside a running import, so neither does this.
 *
 * Which tasks are shown:
 *   - a running one, always;
 *   - a failed one, or one whose outcome is unknown, until the admin dismisses it — remembered in
 *     localStorage, so a dismissed failure stays gone after a reload;
 *   - a succeeded one only when this page saw it finish, and for {@link SUCCEEDED_DISMISS_MS} after;
 *     one found already finished on page load is old news.
 * The newest of those by its start is the one on screen.
 */
export const POLL_INTERVAL_MS = 3000

/** A succeeded import leaves on its own; a failed one stays until dismissed. */
export const SUCCEEDED_DISMISS_MS = 8000

/** How recently an import must have ended for the upload panel to take it over from the pill. */
export const ADOPT_ENDED_WITHIN_MS = 5 * 60_000

/** Where the dismissed tasks' ids are kept, so a dismissed failure is never shown again. */
export const DISMISSED_TASKS_STORAGE_KEY = 'asr.admin.dismissedBackgroundTasks'

/**
 * How many answers of the list in a row may leave out a task known to run before it is given up on:
 * shown as of unknown outcome, and no longer polled for. Without it, an accepted upload the list never
 * shows would keep the page polling for good.
 */
export const MAX_UNLISTED_POLLS = 10

/** The task on screen, and how many other tasks are running beside it. */
export interface ShownImport {
  readonly task: BackgroundTask
  readonly moreRunning: number
}

const state = reactive<{
  tasks: BackgroundTask[]
  /** Succeeded tasks this page saw finish, still within their time on screen. */
  announced: string[]
  dismissed: string[]
  /** The mock toolbar's held state, shown as it is, whatever the list says. */
  held: BackgroundTask | null
}>({ tasks: [], announced: [], dismissed: [], held: null })

/** Tasks known to be running: seen running in the list, or accepted by an upload the list may not show yet. */
const runningIds = new Set<string>()
/** For each running task the last answers left out, how many answers in a row did. */
const unlistedPolls = new Map<string, number>()
/** Running tasks given up on, kept on screen as of unknown outcome until the list reports them or the page is fresh. */
const givenUp = new Set<string>()
let pollTimer: ReturnType<typeof setTimeout> | null = null
const announceTimers = new Map<string, ReturnType<typeof setTimeout>>()

function writeDismissed(ids: string[]) {
  state.dismissed = ids
  localStorage.setItem(DISMISSED_TASKS_STORAGE_KEY, JSON.stringify(ids))
}

/**
 * Forgets the dismissed ids of tasks no longer known: the list only reports tasks within its visibility
 * window, and one that has left it is never listed, so never shown, again.
 */
function pruneDismissed() {
  const known = new Set(state.tasks.map((task) => task.id))
  const stored = readDismissed()
  const kept = stored.filter((id) => known.has(id))
  if (kept.length !== stored.length) writeDismissed(kept)
}

function readDismissed(): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(DISMISSED_TASKS_STORAGE_KEY) ?? '[]')
    return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

function stopPolling() {
  if (pollTimer) clearTimeout(pollTimer)
  pollTimer = null
}

function announce(id: string) {
  if (state.announced.includes(id)) return
  state.announced.push(id)
  announceTimers.set(
    id,
    setTimeout(() => forget(id), SUCCEEDED_DISMISS_MS),
  )
}

function forget(id: string) {
  clearTimeout(announceTimers.get(id))
  announceTimers.delete(id)
  state.announced = state.announced.filter((announced) => announced !== id)
}

/** A running task this answer of the list left out: still running, or given up on after too many such answers. */
function missedBy(task: BackgroundTask): BackgroundTask {
  const misses = (unlistedPolls.get(task.id) ?? 0) + 1
  if (misses < MAX_UNLISTED_POLLS) {
    unlistedPolls.set(task.id, misses)
    return task
  }
  unlistedPolls.delete(task.id)
  runningIds.delete(task.id)
  givenUp.add(task.id)
  return { ...task, state: 'FAILED_UNKNOWN', outcome: { key: IMPORT_OUTCOME.outcomeUnknown } }
}

/** Takes in one answer of the list: announces what this page saw succeed, and polls on while anything runs. */
function receive(tasks: BackgroundTask[]) {
  const listed = new Map(tasks.map((listed) => [listed.id, listed]))
  // An accepted upload the list does not show yet keeps its placeholder, so the pill does not blink out —
  // for a while: one the list keeps leaving out ends as of unknown outcome, and is no longer polled for.
  const placeholders = state.tasks
    .filter((known) => !listed.has(known.id) && (runningIds.has(known.id) || givenUp.has(known.id)))
    .map((known) => (runningIds.has(known.id) ? missedBy(known) : known))
  for (const listedTask of tasks) {
    unlistedPolls.delete(listedTask.id)
    givenUp.delete(listedTask.id)
    if (listedTask.state === 'RUNNING') {
      runningIds.add(listedTask.id)
      continue
    }
    if (runningIds.delete(listedTask.id) && listedTask.state === 'SUCCEEDED') announce(listedTask.id)
  }
  state.tasks = [...placeholders, ...tasks]
  pruneDismissed()
  if (runningIds.size > 0) schedulePoll()
}

function schedulePoll() {
  stopPolling()
  pollTimer = setTimeout(poll, POLL_INTERVAL_MS)
}

async function poll() {
  stopPolling()
  try {
    receive(await onboardingDataSource.listBackgroundTasks())
  } catch (error) {
    // One unanswered read is no verdict on a running import: read again while one is known to run.
    console.error('Reading the background tasks failed', error)
    if (runningIds.size > 0) schedulePoll()
  }
}

/** The page has loaded: read the list once, and on only while a task runs. */
function load(): Promise<void> {
  state.dismissed = readDismissed()
  return poll()
}

/**
 * An upload was accepted: show its task as running at once, labelled with the uploaded file's name as
 * asr-service labels it, and follow it from the list straight away.
 */
function track(accepted: ImportAccepted, label: string) {
  const id = accepted.taskId
  runningIds.add(id)
  state.tasks = [
    {
      id,
      kind: 'BULK_IMPORT',
      label,
      total: accepted.total,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      state: 'RUNNING',
      outcome: null,
    },
    ...state.tasks.filter((known) => known.id !== id),
  ]
  void poll()
}

const visible = computed(() =>
  state.tasks.filter((candidate) => {
    if (state.dismissed.includes(candidate.id)) return false
    switch (candidate.state) {
      case 'RUNNING':
      case 'FAILED':
      case 'FAILED_UNKNOWN':
        return true
      default:
        return state.announced.includes(candidate.id)
    }
  }),
)

const current: ComputedRef<ShownImport | null> = computed(() => {
  if (state.held) return { task: state.held, moreRunning: 0 }
  const newest = [...visible.value].sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0]
  if (!newest) return null
  const moreRunning = state.tasks.filter((other) => other.state === 'RUNNING' && other.id !== newest.id).length
  return { task: newest, moreRunning }
})

/** One task as the list last reported it, e.g. the one the upload panel started. */
function taskById(id: string): BackgroundTask | undefined {
  if (state.held?.id === id) return state.held
  return state.tasks.find((known) => known.id === id)
}

/** Keeps a succeeded import on screen while the admin reads its details. */
function hold() {
  const shown = current.value?.task
  if (shown?.state === 'SUCCEEDED') {
    clearTimeout(announceTimers.get(shown.id))
    announceTimers.delete(shown.id)
  }
}

/** Takes the shown task off screen for good. */
function dismiss() {
  if (state.held) {
    state.held = null
    return
  }
  const shown = current.value?.task
  if (!shown) return
  forget(shown.id)
  writeDismissed([...readDismissed().filter((id) => id !== shown.id), shown.id])
}

/** Puts a task on screen as it is, with no reads: the mock toolbar's import states hold still to be looked at. */
function show(task: BackgroundTask) {
  state.held = task
}

/** Forgets everything but the dismissed ids, and stops reading: a fresh page, for tests and the mock toolbar. */
function reset() {
  stopPolling()
  // Every announced task, a held one too: hold() has already let go of its timer.
  for (const id of [...state.announced, ...announceTimers.keys()]) forget(id)
  runningIds.clear()
  unlistedPolls.clear()
  givenUp.clear()
  state.tasks = []
  state.held = null
}

export function useImportTask() {
  return { current, load, track, taskById, hold, dismiss, show, reset }
}
