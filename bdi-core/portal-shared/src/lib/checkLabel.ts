import type { Translate } from './evidenceVocabulary'

/** The slice of a check result (or submit blocker) a label is derived from. */
export interface CheckLabelSource {
  checkId?: string
  messageKey?: string
  defaultMessage?: string
}

/**
 * The one label for a check, in the reader's language.
 *
 * Lookup order, first hit wins:
 * 1. the backend's `messageKey`, when this portal's catalog has it;
 * 2. `onboarding.evaluation.<checkId>` — the catalog's own namespace for check
 *    ids, which also rescues a payload (a mock, a plugin) whose `messageKey`
 *    names a namespace the catalog does not have;
 * 3. the backend's English `defaultMessage`, trimmed, when it is not blank;
 * 4. the `checkId` itself, so a row is never nameless.
 */
export function checkLabel(t: Translate, te: (key: string) => boolean, check: CheckLabelSource): string {
  if (check.messageKey && te(check.messageKey)) return t(check.messageKey)
  const byId = check.checkId ? `onboarding.evaluation.${check.checkId}` : undefined
  if (byId && te(byId)) return t(byId)
  return check.defaultMessage?.trim() || check.checkId || ''
}
