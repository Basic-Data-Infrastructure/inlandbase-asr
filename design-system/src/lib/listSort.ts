import { ref } from 'vue'

/** A sort value; null always sorts last, whichever way the column runs. */
export type SortValue = string | number | null

/** A list's sort: the column it sorts on, and which way. */
export interface SortState<K extends string> {
  key: K
  direction: 'asc' | 'desc'
}

/** Returns a copy of the rows ordered by one column; the sort is stable, so equal values keep the server's order. */
export function sortRows<T, K extends string>(rows: readonly T[], sort: SortState<K> | null, valueOf: (row: T, key: K) => SortValue): T[] {
  if (!sort) return [...rows]
  const dir = sort.direction === 'asc' ? 1 : -1
  return [...rows].sort((a, b) => {
    const x = valueOf(a, sort.key)
    const y = valueOf(b, sort.key)
    if (x === null && y === null) return 0
    if (x === null) return 1
    if (y === null) return -1
    return x < y ? -dir : x > y ? dir : 0
  })
}

/**
 * Returns a list's sort state and a toggle for its sortable columns; no sort keeps the server's order.
 *
 * @implNote The first click on a column sorts ascending, the next descending. `initial` is the order the list opens in.
 */
export function useListSort<K extends string>(initial: SortState<K> | null = null) {
  const sortState = ref<SortState<K> | null>(initial)
  function toggleSort(key: K) {
    const current = sortState.value
    sortState.value =
      current?.key === key ? { key, direction: current.direction === 'asc' ? 'desc' : 'asc' } : { key, direction: 'asc' }
  }
  function ariaSort(key: K): 'ascending' | 'descending' | 'none' {
    if (sortState.value?.key !== key) return 'none'
    return sortState.value.direction === 'asc' ? 'ascending' : 'descending'
  }
  return { sortState, toggleSort, ariaSort }
}
