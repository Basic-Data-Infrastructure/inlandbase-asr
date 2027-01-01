/**
 * The marker badge's element id for `field` (COMP-826). A call site points its
 * control's `aria-describedby` here, so the badge that tells a sighted reader
 * why Submit did nothing reaches a screen-reader user too. Derived from the
 * field name rather than hand-written per call site, so the two ends cannot
 * drift into a dangling idref.
 */
export function requiredMarkerId(field: string): string {
  return `required-${field}`
}
