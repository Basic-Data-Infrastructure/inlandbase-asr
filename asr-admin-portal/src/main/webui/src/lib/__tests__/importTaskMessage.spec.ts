import { describe, expect, it } from 'vitest'

import type { BackgroundTask, TaskOutcome } from '@/data'
import { importTaskMessage } from '@/lib/importTaskMessage'

import deDE from '@/i18n/locales/de-DE.json'
import enGB from '@/i18n/locales/en-GB.json'
import nlNL from '@/i18n/locales/nl-NL.json'

type MessageTree = { [key: string]: string | MessageTree }

function messageAt(tree: MessageTree, path: string): string | MessageTree | undefined {
  return path.split('.').reduce<string | MessageTree | undefined>(
    (node, segment) => (typeof node === 'object' ? node[segment] : undefined),
    tree,
  )
}

const catalogs = { 'en-GB': enGB, 'nl-NL': nlNL, 'de-DE': deDE } as Record<string, MessageTree>

/** One message set per outcome key asr-service sends for a bulk import (TDR-CORE-0085). */
const OUTCOME_HEADLINES = [
  'importTask.outcomes.bulkImport.succeeded.headline',
  'importTask.outcomes.bulkImport.rowsRejected.headline',
  'importTask.outcomes.bulkImport.identityServiceUnavailable.headline',
  'importTask.outcomes.bulkImport.identityServiceUnavailable.detail',
  'importTask.outcomes.backgroundTask.failed.headline',
  'importTask.outcomes.backgroundTask.failed.detail',
  'importTask.outcomes.backgroundTask.outcomeUnknown.headline',
  'importTask.outcomes.backgroundTask.outcomeUnknown.detail',
]

/** The proposal's messages about a partly created import and a row counter: the import is all-or-nothing. */
const REMOVED = [
  'importTask.failure',
  'importTask.failed',
  'importTask.steps.accounts',
  'bulk.jobFailed',
  'bulk.jobSucceeded',
  'bulk.created',
  // The pill offers no way back to the upload screen.
  'importTask.reupload',
  // "job" is the glossary's word to avoid for a Background Task.
  'importJob',
  'bulk.jobRunning',
]

describe('import task messages', () => {
  it.each(Object.keys(catalogs))('%s words every import outcome key', (locale) => {
    for (const key of OUTCOME_HEADLINES) {
      expect(typeof messageAt(catalogs[locale]!, key), `${locale} ${key}`).toBe('string')
    }
  })

  it.each(Object.keys(catalogs))('%s words no partly created import', (locale) => {
    for (const key of REMOVED) {
      expect(messageAt(catalogs[locale]!, key), `${locale} ${key}`).toBeUndefined()
    }
  })

  describe('an outcome key this portal does not word', () => {
    const t = (key: string) => key
    const te = () => true
    const ended = (state: BackgroundTask['state']): BackgroundTask => ({
      id: 't1',
      kind: 'BULK_IMPORT',
      label: 't1.xlsx',
      total: 3,
      startedAt: '2026-10-26T10:00:00Z',
      finishedAt: '2026-10-26T10:05:00Z',
      state,
      // A key from an asr-service newer than this portal's contract: outside the generated union by definition.
      outcome: { key: 'bulkImport.somethingNew' } as unknown as TaskOutcome,
    })

    it.each(['SUCCEEDED', 'FAILED', 'FAILED_UNKNOWN'] as const)(
      'words a %s task with the backgroundTask.failed text',
      (state) => {
        expect(importTaskMessage(ended(state), t, te)).toEqual({
          headline: 'importTask.outcomes.backgroundTask.failed.headline',
          detail: 'importTask.outcomes.backgroundTask.failed.detail',
        })
      },
    )
  })
})
