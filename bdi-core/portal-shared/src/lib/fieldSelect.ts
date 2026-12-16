/**
 * Pass-through classes that make a PrimeVue `Select` used as a form field look like the native
 * `<input>`/`<select>` fields beside it. The form's field class goes on `pt.root` and already carries
 * the field's height, border and horizontal padding; these size the inner parts to match.
 *
 * PrimeVue's own `.p-select-label` hard-codes `font-size: 1rem` and adds its own padding, and the
 * theme preset has no token for that font size, so the preset cannot fix it — these utility classes
 * can, because the `primevue` CSS layer sits below Tailwind's utilities.
 */
export const FIELD_SELECT_PT = {
  /**
   * No padding of its own (the root has it), the field text size, centred in the fixed-height root. The chosen value
   * is in the inputs' ink, not PrimeVue's grey; the placeholder keeps the inputs' placeholder colour.
   */
  label: 'self-center p-0 text-body text-ink [&.p-placeholder]:text-ink-muted in-[.p-disabled]:text-ink-secondary',
  /**
   * The chevron hugs the root's padding edge, where a native select draws its arrow, in a small square that turns
   * grey on hover as the portal's other icon buttons do. The negative margin keeps the chevron where it was.
   */
  dropdown: '-mr-1.5 grid h-7 w-7 shrink-0 cursor-pointer place-items-center self-center rounded-icon transition-colors hover:bg-line-soft',
  /** The open list: its options and search box in the field's own text size, packed as tight as a menu. */
  header: 'px-1.5 pt-1.5 pb-1',
  filter: 'h-(--control-h) text-body',
  list: 'p-1',
  option: 'px-2.5 py-1.5 text-body',
} as const

/** One option of a `FieldSelect`: the value posted back and the text shown. */
export interface FieldSelectOption<T extends string = string> {
  readonly value: T
  readonly label: string
}

/** From this many options on, a `FieldSelect` list gets a search box; a handful of options needs none. */
export const FIELD_SELECT_FILTER_FROM = 10
