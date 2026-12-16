/**
 * The shared client-side half of the two-tier validation model (COMP-789/790,
 * `portal-shared/design/DESIGN.md` § Form validation). Submit stays reachable; on a press the form
 * asks these primitives what it can judge on its own, and a problem they report
 * blocks the request instead of being sent for the server to reject.
 *
 * The split is deliberate: only checks the client can make with certainty live
 * here — required-ness and shape. Duplicates, registration facts and any check
 * the backend adds ahead of the frontend stay server-authoritative and are
 * rendered from the response.
 *
 * The public register (COMP-790), the wizard (COMP-791) and the admin/resubmit
 * forms (COMP-792) all consume this module, so nothing here knows about any one
 * screen's fields.
 */

/** An i18n message key with the parameters its sentence interpolates. */
export interface FieldMessage {
  readonly key: string
  readonly params?: Readonly<Record<string, unknown>>
}

/**
 * Why a field blocks Submit. Both tiers render the same loud way after a failed
 * press — the distinction is what the summary says and what a caller may count.
 */
export type FieldProblemKind = 'missing' | 'malformed'

/** One field that blocks Submit, and the sentence to show for it. */
export interface FieldProblem {
  /** Payload property name; also the `field-<name>` test id of its control. */
  readonly name: string
  readonly kind: FieldProblemKind
  /** i18n key for the field's own label, so the summary can name the field. */
  readonly labelKey: string
  readonly message: FieldMessage
}

/** One required field, as the form currently holds it. */
export interface RequiredFieldSpec {
  readonly name: string
  readonly labelKey: string
  /** The current raw value; whitespace-only counts as absent. */
  readonly value: string
  /**
   * Shape check for a non-empty value, returning the message for a malformed
   * one. Absent for a field with no format to mirror.
   */
  readonly formatError?: (value: string) => FieldMessage | undefined
}

/** The sentence shown for a required field left empty. */
export const MISSING_FIELD_MESSAGE_KEY = 'common.errors.fieldRequired'

/** What the client holds against one field: why it blocks, and what to say. */
export interface FieldVerdict {
  readonly kind: FieldProblemKind
  readonly message: FieldMessage
}

/**
 * What the applicant has actually entered in a field: the value trimmed, or
 * `undefined` when it holds nothing but whitespace. The trim-and-skip-empty
 * rule stated once for its three actual callers (COMP-880), not for the whole
 * client-side tier — several views trim ad hoc for their own purposes and do
 * not derive from this function.
 *
 * Two consequences follow from it wherever it is actually called, and neither
 * is restated at those call sites: padding is never part of a value a rule
 * judges, and "nothing entered" is a question of required-ness, never of
 * format — so a format rule is only ever asked about a value that is really
 * there. {@link fieldVerdict} applies it for the fields a form submits;
 * `idFieldFormatError` and `emailDomainAcceptable` apply it for themselves,
 * because a blur handler calls them directly.
 */
export function enteredValue(raw: string): string | undefined {
  const trimmed = raw.trim()
  return trimmed === '' ? undefined : trimmed
}

/**
 * What the client holds against one field right now, or `undefined` when it
 * holds nothing. It applies {@link enteredValue} for the fields a form submits
 * and turns "nothing entered" into `missing`, so a format rule is only ever
 * asked about a non-empty, trimmed value.
 *
 * The submit summary reaches it through {@link requiredFieldProblems}; a form's
 * blur handler calls it directly and shows only the `malformed` half, because an
 * untouched field is "not yet entered", not wrong.
 */
export function fieldVerdict(field: RequiredFieldSpec): FieldVerdict | undefined {
  const entered = enteredValue(field.value)
  if (entered === undefined) return { kind: 'missing', message: { key: MISSING_FIELD_MESSAGE_KEY } }
  const malformed = field.formatError?.(entered)
  return malformed ? { kind: 'malformed', message: malformed } : undefined
}

/**
 * Everything the client can hold against the form right now, in the order the
 * fields were given — which is the form's own render order, so the head of the
 * list is "the first problem" the applicant is sent to.
 */
export function requiredFieldProblems(fields: readonly RequiredFieldSpec[]): FieldProblem[] {
  const problems: FieldProblem[] = []
  for (const field of fields) {
    const verdict = fieldVerdict(field)
    if (verdict) {
      problems.push({
        name: field.name,
        kind: verdict.kind,
        labelKey: field.labelKey,
        message: verdict.message,
      })
    }
  }
  return problems
}

/**
 * The element id of the message shown for `field` (COMP-805). A control points
 * its `aria-describedby` here so the sentence a sighted reader sees beneath the
 * field is announced with the field itself. Derived from the field name, like
 * `requiredMarkerId`, so the two ends cannot drift into a dangling idref.
 */
export function fieldMessageId(field: string): string {
  return `message-${field}`
}

/**
 * The one way a field's control is addressed from outside its own template: by
 * the `field-<name>` test id every consuming form already puts on it (COMP-805).
 * The focus jump after a failed press and the summary's own entry-to-field links
 * both resolve through here, so a form that renames a control breaks one lookup
 * rather than two that can disagree.
 *
 * The test id therefore belongs on the element that takes focus. A component whose
 * root is only a wrapper — a PrimeVue Select's root `div` — passes it through to
 * its focusable part (`pt.label`) together with the `aria-*` wiring, so focus and
 * the announcement land on the same element.
 *
 * Deliberately module-private (COMP-868): {@link focusFieldControl} is the only
 * caller, and it is the whole reason a caller wants a control at all. Export it
 * again when a second use appears, not before.
 */
function fieldControl(
  root: ParentNode | null | undefined,
  field: string,
): HTMLElement | null {
  return root?.querySelector<HTMLElement>(`[data-testid="field-${field}"]`) ?? null
}

/**
 * Moves focus (and, where the browser supports it, the viewport) to one field's
 * control, reporting whether there was anything to move to. A control that is not
 * rendered is a no-op rather than a throw — a summary may legitimately name a
 * field this screen does not show.
 */
export function focusFieldControl(root: ParentNode | null | undefined, field: string): boolean {
  const control = fieldControl(root, field)
  if (!control) return false
  control.focus()
  control.scrollIntoView?.({ block: 'center' })
  return true
}

/**
 * Moves focus to the control of the first problem, so a failed press lands the
 * applicant on something they can fix. A problem whose control is not rendered is
 * skipped rather than throwing — the summary still names it.
 */
export function focusFirstProblem(
  root: ParentNode | null | undefined,
  problems: readonly FieldProblem[],
): void {
  for (const problem of problems) {
    if (focusFieldControl(root, problem.name)) return
  }
}
