/** Returns a copy of `set` with `value` in it or out of it; a filter's Set changes by replacement, so Vue sees it. */
export function toggleIn<T>(set: ReadonlySet<T>, value: T, on: boolean): Set<T> {
  const next = new Set(set)
  if (on) next.add(value)
  else next.delete(value)
  return next
}
