import type { BackgroundTask } from '../data'

/** The state asr-service reports for a Background Task (TDR-CORE-0085). */
export type ImportTaskState = BackgroundTask['state']

/** How the import's log shows its middle step. */
export type ImportStepState = 'active' | 'done' | 'failed' | 'unknown'

/**
 * Everything the import pill and the upload panel show of an import's state, kept in one place so the two never
 * disagree. The glyph itself is ImportStateIcon's, drawn from the state.
 */
export interface ImportStatePresentation {
  /** The log's "Importing" step. */
  readonly importingStep: ImportStepState
  /** The pill's icon stroke, on the dark surface. */
  readonly pillIcon: string
  /** The upload panel's banner, on the light surface. */
  readonly bannerTone: string
}

export const IMPORT_STATE: Readonly<Record<ImportTaskState, ImportStatePresentation>> = {
  RUNNING: {
    importingStep: 'active',
    pillIcon: 'stroke-current',
    bannerTone: 'border-accent/20 bg-accent-soft text-accent',
  },
  SUCCEEDED: {
    importingStep: 'done',
    pillIcon: 'stroke-status-approved',
    bannerTone: 'border-status-approved/25 bg-status-approved-soft text-status-approved',
  },
  FAILED: {
    importingStep: 'failed',
    pillIcon: 'stroke-danger-on-dark',
    bannerTone: 'border-status-rejected/25 bg-status-rejected-soft text-status-rejected',
  },
  FAILED_UNKNOWN: {
    importingStep: 'unknown',
    pillIcon: 'stroke-current',
    bannerTone: 'border-status-review/25 bg-status-review-soft text-status-review',
  },
}
