import type { AdminOnboardingRequest } from '@/data'
import { foldText, matchesRegisterNumber } from '@/lib/searchText'

/**
 * The search haystack is `legalName + applicantName + id`, joined,
 * lowercased and stripped of accents. There is no separate short-reference field: the rendered short
 * reference is a prefix of `request.id`, so matching against the full id
 * already covers a reference search — nothing else needs to search it. Each register number (KvK, EUID) is searched on
 * its own, dots and spaces ignored.
 */
function matchesSearch(request: AdminOnboardingRequest, needle: string): boolean {
  const haystack = [request.legalName, request.applicantName, request.id]
    .filter((value): value is string => !!value)
    .join(' ')
  return (
    foldText(haystack).includes(needle) ||
    (request.identifiers ?? []).some(
      ({ label }) => foldText(label).includes(needle) || matchesRegisterNumber(label, needle),
    )
  )
}

/**
 * The free-text search that narrows WITHIN an already tab-scoped row list
 * (DELTA-2026086 §5): keeps the `rows` matching `search`, ignoring
 * leading/trailing whitespace, case and accents; blank text keeps every row. It never
 * reaches across tabs — apply it to the output of `requestsInTab`, never to
 * the whole register.
 */
export function applyQueueSearch(rows: readonly AdminOnboardingRequest[], search: string): AdminOnboardingRequest[] {
  const needle = foldText(search.trim())
  return rows.filter((request) => !needle || matchesSearch(request, needle))
}
