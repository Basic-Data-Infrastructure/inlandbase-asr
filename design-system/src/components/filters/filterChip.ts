/** One active filter as a removable chip under the filter bar: its name, the values it holds, and how to switch it off. */
export interface FilterChip {
  readonly key: string
  readonly name: string
  readonly values: readonly string[]
  readonly remove: () => void
}
