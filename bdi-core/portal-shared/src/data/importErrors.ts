/**
 * The bulk import's failures, apart from the data seam's barrel so the mock and API sources can import them
 * without importing the barrel, which imports them back: that cycle left the barrel half-initialised after a
 * dev-server reload and turned the page white.
 */

/**
 * One row failure from the all-or-nothing bulk import. `column` is the import
 * template's column heading when the server names one, else the API field the
 * error addressed (errors address row[N].<field>).
 */
export interface ImportRowError {
  row: number
  column?: string
  /** The backend's own English sentence, kept for diagnostics; the portal renders `key` through its catalog instead. */
  message?: string
  /** The backend's translation key for the failure, when it sent one; the portal words it from its catalog. */
  key?: string
  /** The values the backend's message names (`max`, `identifier`, ...), for the catalog sentence to fill in. */
  params?: Record<string, string>
}

/** The bulk import rejected the whole file: every row error, nothing persisted. */
export class ImportValidationError extends Error {
  constructor(readonly rowErrors: ImportRowError[]) {
    super('Import rejected: one or more rows failed the intake-grade gate')
    this.name = 'ImportValidationError'
  }
}

/** Whole-file failure: not an .xlsx, unreadable workbook, missing column. */
export class ImportFileError extends Error {
  /**
   * @param message what the server called the failure (problem detail, else title, else an HTTP fallback)
   * @param detail the problem `detail` itself, only when the server sent one — the reason worth showing
   * @param code the problem code derived from RFC 9457 URN type slug (e.g. bulk-import-header-mismatch)
   * @param params optional structured problem parameters (e.g. { row: 2, column: 16 })
   */
  constructor(
    message: string,
    readonly detail?: string,
    readonly code?: string,
    readonly params?: Record<string, unknown>,
  ) {
    super(message)
    this.name = 'ImportFileError'
  }
}
