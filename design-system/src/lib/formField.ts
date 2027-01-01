/**
 * The look of a form field's control, shared by every form in both portals.
 *
 * A `data-tone` of `positive` (checked with a register) or `warning` (still to be checked) tints the control
 * green or orange, the same way an error tints it red. On a read-only value, `loading` makes the whole box a
 * pulsing skeleton while the value is being fetched.
 *
 * The error state hangs on `aria-invalid`, not on a prop: a control that tells a
 * screen reader it is invalid turns red, and one that does not stays plain, so the
 * two can never disagree. A PrimeVue `Select` carries `aria-invalid` on its inner
 * combobox, which the `has-aria-invalid:` variants pick up on the root.
 */
export const FIELD_CONTROL =
  'h-(--control-h-md) w-full rounded-control border border-line-strong bg-white px-3 text-body font-normal text-ink ' +
  'placeholder:text-ink-muted focus:border-accent focus:outline-none read-only:bg-canvas read-only:text-ink-secondary ' +
  'data-[tone=positive]:border-status-approved data-[tone=positive]:bg-status-approved-soft ' +
  'data-[tone=warning]:border-status-review data-[tone=warning]:bg-status-review-soft ' +
  'aria-invalid:border-status-rejected aria-invalid:bg-status-rejected-soft ' +
  'has-aria-invalid:border-status-rejected has-aria-invalid:bg-status-rejected-soft'

/** A value the applicant sees but cannot change here (country, contact e-mail, a read-only identifier). */
export const FIELD_READONLY =
  'flex h-(--control-h-md) items-center rounded-control border border-line bg-canvas px-3 text-body font-normal text-ink-secondary ' +
  'data-[tone=loading]:bg-line-soft data-[tone=loading]:motion-safe:animate-pulse ' +
  'data-[tone=positive]:border-status-approved data-[tone=positive]:bg-status-approved-soft ' +
  'data-[tone=warning]:border-status-review data-[tone=warning]:bg-status-review-soft ' +
  'aria-invalid:border-status-rejected aria-invalid:bg-status-rejected-soft'
