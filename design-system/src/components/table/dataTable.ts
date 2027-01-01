import type { InjectionKey } from 'vue'

/**
 * How dense a {@link DataTable} is: `default` for a page's list, `compact` for a list inside a dashboard card.
 */
export type DataTableDensity = 'default' | 'compact'

/**
 * Below which container width the rows stack (name on top, the other cells under it, ⋮ centred on the right)
 * instead of keeping their columns. Only the participant portal stacks; the admin portal is desktop only and keeps
 * its columns, switching to a narrow column set of its own (in the table's `grid`).
 */
export type DataTableStack = 'lg' | '3xl'

/** What a table's header, rows and cells read from the {@link DataTable} they sit in. */
export interface DataTableContext {
  /** The column classes every row shares, e.g. `grid-cols-(--user-list-cols) @max-user-list/list:grid-cols-(…)`. */
  grid: string
  density: DataTableDensity
  stack?: DataTableStack
}

export const DATA_TABLE: InjectionKey<DataTableContext> = Symbol('dataTable')

/** The look of each density: the padding of the header and the rows, and the gap between columns. */
export const DENSITY = {
  default: { header: 'px-5 py-3', row: 'px-5 py-3.5', gap: 'gap-3' },
  compact: { header: 'px-4 py-2.5', row: 'px-4 py-2.5', gap: 'gap-2' },
} as const satisfies Record<DataTableDensity, { header: string; row: string; gap: string }>

/**
 * Stacking, per breakpoint. Written out in full: Tailwind only builds the classes it can read in the source.
 * `row` lays a stacked row out as a column (with room on the right for the ⋮ menu) and turns the grid on above the
 * breakpoint; `header` hides the column names while the rows stack (the first row then takes the top corners).
 * `actions` centres the ⋮ menu on the right of the stacked row and gives its trigger a larger tap target.
 */
export const STACK = {
  lg: {
    row: 'flex flex-col items-start gap-1.5 @max-lg/list:has-[>[data-table-actions]]:pr-14 @max-lg/list:nth-2:rounded-t-card @lg/list:grid @lg/list:items-center @lg/list:gap-3',
    hover: '@lg/list:hover:bg-canvas',
    header: 'hidden gap-3 @lg/list:grid',
    heading: '@max-lg/list:flex-wrap',
    headingAside: '@lg/list:hidden',
    actions: 'absolute inset-y-0 right-1.5 my-auto h-fit @max-lg/list:[&_button[aria-haspopup=menu]]:size-(--control-h-lg) @lg/list:relative @lg/list:inset-auto',
  },
  '3xl': {
    row: 'flex flex-col items-start gap-1.5 @max-3xl/list:has-[>[data-table-actions]]:pr-14 @max-3xl/list:nth-2:rounded-t-card @3xl/list:grid @3xl/list:items-center @3xl/list:gap-3',
    hover: '@3xl/list:hover:bg-canvas',
    header: 'hidden gap-3 @3xl/list:grid',
    heading: '@max-3xl/list:flex-wrap',
    headingAside: '@3xl/list:hidden',
    actions: 'absolute inset-y-0 right-1.5 my-auto h-fit @max-3xl/list:[&_button[aria-haspopup=menu]]:size-(--control-h-lg) @3xl/list:relative @3xl/list:inset-auto',
  },
} as const satisfies Record<DataTableStack, {
  row: string
  hover: string
  header: string
  heading: string
  headingAside: string
  actions: string
}>
