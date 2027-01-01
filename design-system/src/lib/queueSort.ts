import type { AdminOnboardingRequest } from '@/data'

/**
 * COMP-417: sortable column headers over a tab's row list. Each column has
 * its own comparator; a request missing the sorted field always sorts to the
 * end, in either direction, rather than colliding with a default value that
 * would otherwise look like real data.
 */
export const SORT_KEYS = ['organisation', 'country', 'reference', 'status', 'created', 'lastActivity'] as const
export type SortKey = (typeof SORT_KEYS)[number]
export type SortDirection = 'asc' | 'desc'

export interface SortState {
  key: SortKey
  direction: SortDirection
}

/** The date the Created column shows and sorts on. */
export function created(request: AdminOnboardingRequest): string {
  return request.createdAt
}

/** The date the Last update column shows and sorts on. */
export function lastActivity(request: AdminOnboardingRequest): string | null {
  return request.updatedAt ?? request.submittedAt
}

/**
 * Resolves the raw field value of a `status`/`country` row to the localized
 * label its cell actually renders — `status.<STATUS>` via i18n for the
 * status chip, `Intl.DisplayNames` region name for the country. Sorting on
 * these labels (rather than the enum/ISO code) is what keeps the visible
 * order alphabetical to the reader in the active locale.
 */
export interface QueueSortLabels {
  locale: string
  statusLabel: (status: string) => string
  countryLabel: (code: string) => string
}

/**
 * The single per-key decision point every `SortKey` must make, so a new key
 * can't compile without an explicit choice for each field below:
 * - `field`: how to read the sortable value off a request.
 * - `label`: which `QueueSortLabels` resolver turns that raw value into the
 *   localized label its cell actually renders — `status`/`country` sort on
 *   that label rather than the raw enum/ISO code. `'none'` sorts on the raw
 *   field value, and has to be written out: a label-backed column that
 *   forgot to say so is exactly the COMP-497/COMP-520 bug, so there is no
 *   default to fall through to.
 * - `collate`: `'locale'` compares under `labels.locale`, case- and
 *   accent-insensitive (`sensitivity: 'base'`) — for `organisation`,
 *   `status` and `country`, so a Turkish "i", a German umlaut or a label's
 *   own casing never puts two rows in an order the reader wouldn't expect
 *   from their own locale. `'raw'` compares as plain strings — for
 *   `reference`, `created` and `lastActivity`, whose request ids and ISO 8601
 *   timestamps sort correctly without locale-aware collation.
 *
 * `Record<SortKey, ...>` makes the compiler reject a `SortKey` added to
 * `SORT_KEYS` without a matching entry here.
 */
interface SortKeyConfig {
  field: (request: AdminOnboardingRequest) => string | null
  label: 'status' | 'country' | 'none'
  collate: 'locale' | 'raw'
}

/**
 * The resolver behind each `label`/`collate` choice, as `Record`s over the
 * variants themselves — so widening either union (a third labelled column, a
 * numeric collation) also fails to compile until its behaviour is written
 * down here. An `if`-chain would instead fall through to the last branch and
 * sort the new variant as an unlabelled raw string, silently.
 */
const LABEL_RESOLVER: Record<
  SortKeyConfig['label'],
  (raw: string, labels: QueueSortLabels) => string
> = {
  status: (raw, labels) => labels.statusLabel(raw),
  country: (raw, labels) => labels.countryLabel(raw),
  none: (raw) => raw,
}

const COLLATOR: Record<
  SortKeyConfig['collate'],
  (a: string, b: string, labels: QueueSortLabels) => number
> = {
  locale: (a, b, labels) => a.localeCompare(b, labels.locale, { sensitivity: 'base' }),
  raw: (a, b) => (a < b ? -1 : a > b ? 1 : 0),
}

/**
 * Exported for test only: lets `queueSort.spec.ts` assert the table stays
 * exhaustive (`SORT_KEYS` and this table's keys never drift apart) without
 * duplicating the config itself.
 */
export const SORT_KEY_CONFIG: Record<SortKey, SortKeyConfig> = {
  organisation: { field: (request) => request.legalName, label: 'none', collate: 'locale' },
  country: { field: (request) => request.intakeCountry, label: 'country', collate: 'locale' },
  reference: { field: (request) => request.id, label: 'none', collate: 'raw' },
  status: { field: (request) => request.status, label: 'status', collate: 'locale' },
  created: { field: created, label: 'none', collate: 'raw' },
  lastActivity: { field: lastActivity, label: 'none', collate: 'raw' },
}

/**
 * Resolves the raw field value of `key` to the value it actually collates
 * on: the localized label its `config.label` resolver returns (the same label
 * StatusChip/`regionName` render), or the raw value under `'none'`.
 * Called once per row up front (decorate) rather than from inside the
 * comparator, so an O(n log n) sort resolves each label O(n) times instead
 * of O(n log n) times.
 */
function sortableValue(config: SortKeyConfig, raw: string, labels: QueueSortLabels): string {
  return LABEL_RESOLVER[config.label](raw, labels)
}

/**
 * Compares two already-decorated values under `config.collate`.
 */
function compareValues(
  config: SortKeyConfig,
  a: string,
  b: string,
  labels: QueueSortLabels,
): number {
  return COLLATOR[config.collate](a, b, labels)
}

/**
 * Sorts `rows` by `sort.key`/`sort.direction`, tie-broken by request id so the
 * order is stable across re-renders. A request with no value for the sorted
 * field always sorts last, regardless of direction. `status` and `country`
 * sort by the localized label `labels` resolves for them — the same label
 * StatusChip/`regionName` render — not by the raw enum/ISO code.
 *
 * Decorate-sort-undecorate: each row's sortable value is resolved once, up
 * front, into a `Map` keyed by the row object itself, rather than re-resolved
 * from inside the comparator on every pairwise comparison — the label
 * resolvers run O(n) times instead of O(n log n) times. Keying on identity
 * rather than on `id` is deliberate: `id` is optional (`tieBreak` already
 * defends with `a.id ?? ''`) and not guaranteed unique, so an id-keyed map
 * would silently collapse two rows into one decorated value.
 */
export function sortRequests(
  rows: readonly AdminOnboardingRequest[],
  sort: SortState,
  labels: QueueSortLabels,
): AdminOnboardingRequest[] {
  const config = SORT_KEY_CONFIG[sort.key]
  const sign = sort.direction === 'asc' ? 1 : -1
  const decorated = new Map<AdminOnboardingRequest, string | undefined>(
    rows.map((row) => {
      const raw = config.field(row)
      return [row, raw === null ? undefined : sortableValue(config, raw, labels)]
    }),
  )
  return [...rows].sort((a, b) => {
    const valueA = decorated.get(a)
    const valueB = decorated.get(b)
    if (valueA === undefined && valueB === undefined) return tieBreak(a, b)
    if (valueA === undefined) return 1
    if (valueB === undefined) return -1
    const compared = compareValues(config, valueA, valueB, labels)
    return compared !== 0 ? compared * sign : tieBreak(a, b)
  })
}

function tieBreak(a: AdminOnboardingRequest, b: AdminOnboardingRequest): number {
  return (a.id ?? '').localeCompare(b.id ?? '')
}
