import type { BackgroundTask } from '@/data'
import { IMPORT_OUTCOME, importResultOf } from '@/lib/bulkImportOutcome'

type Translate = (key: string, named?: Record<string, unknown>, plural?: number) => string

/** What an import says about itself: a headline, and a sentence on what to do when it did not succeed. */
export interface ImportTaskMessage {
  readonly headline: string
  readonly detail: string | null
}

/** The outcome keys this portal words, under `importTask.outcomes`. */
const KNOWN_OUTCOMES: readonly string[] = Object.values(IMPORT_OUTCOME)

/** A key this portal does not word reads as the generic failure, whatever the task's state. */
function outcomeKeyOf(task: BackgroundTask): string {
  const key = task.outcome?.key ?? ''
  return KNOWN_OUTCOMES.includes(key) ? key : IMPORT_OUTCOME.failed
}

/**
 * The import's message, selected by its outcome key (TDR-CORE-0085): asr-service sends the key and its
 * parameters, never the words. Every failure says nothing was imported, because the commit is
 * all-or-nothing; no message speaks of some rows having been created.
 */
export function importTaskMessage(task: BackgroundTask, t: Translate, te: (key: string) => boolean): ImportTaskMessage {
  if (task.state === 'RUNNING') {
    return { headline: t('importTask.running', { total: task.total }, task.total), detail: null }
  }
  const prefix = `importTask.outcomes.${outcomeKeyOf(task)}`
  const created = importResultOf(task)?.created.length ?? 0
  return {
    headline: t(`${prefix}.headline`, { count: created }, created),
    detail: te(`${prefix}.detail`) ? t(`${prefix}.detail`) : null,
  }
}
