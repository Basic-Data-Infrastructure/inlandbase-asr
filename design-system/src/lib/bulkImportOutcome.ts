import type { BackgroundTask, ImportRowError, ImportSucceeded, TaskOutcome } from '../data'

/** The outcome keys asr-service sends for a bulk import's Background Task (TDR-CORE-0085), each worded under `importTask.outcomes`. */
export const IMPORT_OUTCOME = {
  /** The commit created every row. */
  succeeded: 'bulkImport.succeeded',
  /** The commit's own gate rejected rows; nothing was created. */
  rowsRejected: 'bulkImport.rowsRejected',
  /** The account service did not answer; nothing was created. */
  identityServiceUnavailable: 'bulkImport.identityServiceUnavailable',
  /** The task failed for another reason; nothing was created. */
  failed: 'backgroundTask.failed',
  /** The task stopped reporting; whether it committed is not known. */
  outcomeUnknown: 'backgroundTask.outcomeUnknown',
} as const satisfies Record<string, TaskOutcome['key']>

export type ImportOutcomeKey = (typeof IMPORT_OUTCOME)[keyof typeof IMPORT_OUTCOME]

/** Where a bulk import's error sits: its 1-based sheet row and, when it names one, the field within that row. */
export interface RowAddress {
  readonly row: number
  readonly field: string | undefined
}

const ROW_ADDRESS = /^row\[(\d+)\](?:\.(.+))?$/

/** Reads an import error's `row[N]` or `row[N].<field>` address; null for a field that addresses no row. */
export function parseRowAddress(field: string): RowAddress | null {
  const match = ROW_ADDRESS.exec(field)
  return match ? { row: Number(match[1]), field: match[2] } : null
}

/** The created ids and duplicate warnings of a `bulkImport.succeeded` task; null for any other outcome. */
export function importResultOf(task: BackgroundTask): ImportSucceeded | null {
  if (task.state !== 'SUCCEEDED' || task.outcome?.key !== IMPORT_OUTCOME.succeeded) return null
  return task.outcome
}

/**
 * The row errors of a `bulkImport.rowsRejected` task, shaped as a 400's row errors are, so both render
 * in the one inline layout; null for any other outcome. A row error not addressed as `row[N]` is dropped,
 * as the 400 path drops it.
 */
export function rejectedRowsOf(task: BackgroundTask): ImportRowError[] | null {
  if (task.outcome?.key !== IMPORT_OUTCOME.rowsRejected) return null
  return task.outcome.errors.flatMap((row) => {
    const address = parseRowAddress(row.field)
    if (!address) return []
    return [{ row: address.row, column: row.column ?? address.field, key: row.key, params: row.params }]
  })
}
