import type { AdminOnboardingRequest } from '@/data'

/**
 * The search haystack is `legalName + applicantName + id`, joined and
 * lowercased. There is no separate short-reference field: the rendered short
 * reference is a prefix of `request.id`, so matching against the full id
 * already covers a reference search — nothing else needs to search it.
 */
function matchesSearch(request: AdminOnboardingRequest, needle: string): boolean {
  const haystack = [request.legalName, request.applicantName, request.id]
    .filter((value): value is string => !!value)
    .join(' ')
    .toLowerCase()
  return haystack.includes(needle)
}

/**
 * The free-text search that narrows WITHIN an already tab-scoped row list
 * (DELTA-2026086 §5): keeps the `rows` matching `search`, ignoring
 * leading/trailing whitespace and case; blank text keeps every row. It never
 * reaches across tabs — apply it to the output of `requestsInTab`, never to
 * the whole register.
 */
export function applyQueueSearch(rows: readonly AdminOnboardingRequest[], search: string): AdminOnboardingRequest[] {
  const needle = search.trim().toLowerCase()
  return rows.filter((request) => !needle || matchesSearch(request, needle))
}
