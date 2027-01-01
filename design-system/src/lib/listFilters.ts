import { regionName } from '@/lib/format'

/**
 * Small helpers every admin list's filter bar shares, so each list keeps only its own filters.
 */

export { toggleIn } from '@/lib/setToggle'

/**
 * Returns the Country filter's options: the countries the list holds, plus any still ticked, sorted by name.
 *
 * @implNote A row without a country is filtered as `''`, offered last as Unknown, so ticking countries never makes it
 * unreachable.
 */
export function countryOptions(codes: readonly string[], ticked: ReadonlySet<string>, locale: string): string[] {
  const all = [...codes, ...ticked]
  const known = [...new Set(all.filter((code) => code !== ''))].sort((a, b) =>
    regionName(a, locale).localeCompare(regionName(b, locale), locale),
  )
  return all.includes('') ? [...known, ''] : known
}

/**
 * Returns the Participant filter's options: each participant the rows name, once, sorted by name (or id while nameless).
 *
 * @apiNote a ticked participant no longer listed stays offered, so it can be unticked.
 */
export function participantOptions(
  rows: readonly { participantId: string; participantName?: string | null }[],
  ticked: ReadonlySet<string>,
  locale: string,
): { participantId: string; name: string }[] {
  const names = new Map<string, string>()
  for (const id of ticked) names.set(id, id)
  for (const row of rows) names.set(row.participantId, row.participantName || row.participantId)
  return [...names]
    .map(([participantId, name]) => ({ participantId, name }))
    .sort((a, b) => a.name.localeCompare(b.name, locale))
}
