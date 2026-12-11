import { expect } from 'vitest'

import type { VueWrapper } from '@vue/test-utils'

/**
 * The app's responsive contract, expressed once for every spec that asserts it.
 *
 * @apiNote TDR-CORE-0048 leaves exactly two breakpoints, `desktop` and `wide`, and removes
 * Tailwind's stock scale. A leftover `sm:` / `lg:` therefore compiles to no rule
 * at all: the screen renders its unprefixed fallback at every width, with no
 * build error. Several specs guard against that, over rendered HTML and over the
 * sources. The pattern lives here so none of them can widen its own copy while
 * the others go on passing over a real leftover.
 */

/**
 * The stock Tailwind breakpoint variants TDR-CORE-0048 removes.
 *
 * @apiNote also the case list for the compiled-CSS proofs that each one paints
 * nothing, so the guards and the proofs cannot disagree about which prefixes are
 * dead.
 */
export const REMOVED_STOCK_BREAKPOINTS = ['sm', 'md', 'lg', 'xl', '2xl'] as const

/**
 * A pattern matching `<variant>:<utility>`, anywhere in a body of text, for any
 * of `variants`.
 *
 * @apiNote the trailing `[-a-z[]` keeps this off an ordinary colon — an inline
 * `style="…"`, a URL scheme, a Vue `v-bind` argument — by requiring a utility
 * name, a negative-value dash or an arbitrary-value bracket after it. The dash
 * admits `lg:-mt-4`, a negative utility behind a dead breakpoint, and the
 * optional `!` admits `lg:!p-0`, which Tailwind writes with the flag inside the
 * variant; without either the guard reads a dead prefix as clean.
 */
export function variantPattern(variants: readonly string[]): RegExp {
  return new RegExp(`\\b(?:${variants.join('|')}):!?[-a-z[]`)
}

/** A dead stock prefix, found anywhere in a source file or rendered screen. */
export const STOCK_PREFIX = variantPattern(REMOVED_STOCK_BREAKPOINTS)

/**
 * The same, plus both live tokens — for a screen that carries no responsive
 * variant at all, by decision rather than by oversight.
 */
export const ANY_RESPONSIVE_PREFIX = variantPattern([
  ...REMOVED_STOCK_BREAKPOINTS,
  'desktop',
  'wide',
])

/**
 * Either live breakpoint variant: the pattern the surface denylist scans for.
 *
 * @implNote shaped like {@link STOCK_PREFIX} rather than a bare `desktop:`, so it
 * stays off the `--breakpoint-desktop: 431px` declaration in `main.css`. A bare
 * pattern reads that declaration as a responsive utility on a stylesheet.
 */
export const LIVE_RESPONSIVE_PREFIX = variantPattern(['desktop', 'wide'])

/**
 * Asserts the content-column contract on the element `testid` names.
 *
 * The column runs full width below the breakpoint and is capped at `ceiling`
 * above it.
 *
 * @apiNote page padding is the phone's 20px below the breakpoint and 36px above
 * it. One contract at two ceilings — `max-w-content` (880px) for the request
 * list and the details page, 720px for the wizard — so it is stated once rather
 * than spelt out per screen, four `toContain` calls at a time.
 * @param ceiling the desktop width cap as the `max-w-` class spells it, e.g.
 * `content` or `[720px]`
 */
export function expectContentColumn(wrapper: VueWrapper, testid: string, ceiling: string): void {
  const column = wrapper.get(`[data-testid="${testid}"]`).classes()

  expect(column).toContain('max-w-full')
  expect(column).toContain(`desktop:max-w-${ceiling}`)
  expect(column).toContain('px-5')
  expect(column).toContain('desktop:px-9')
}

/**
 * The utilities a layout container carries at each of the three layout tiers.
 *
 * @apiNote classes are written mobile-first. An unprefixed class is the Mobile
 * layout, a `desktop:` class the Tablet layout, and a `wide:` class the full
 * layout. Each list is written without its prefix.
 */
export interface LayoutTiers {
  mobile?: readonly string[]
  tablet?: readonly string[]
  wide?: readonly string[]
}

/**
 * Asserts that `classes` carries every utility `tiers` names, each under the
 * prefix of its tier.
 *
 * @apiNote the class list is the compiled contract. The breakpoint specs prove
 * each `desktop:` and `wide:` utility paints at its width, so a view spec need
 * only prove the container names them. No viewport is involved.
 */
export function expectLayoutTiers(classes: readonly string[], tiers: LayoutTiers): void {
  const expected = [
    ...(tiers.mobile ?? []),
    ...(tiers.tablet ?? []).map((utility) => `desktop:${utility}`),
    ...(tiers.wide ?? []).map((utility) => `wide:${utility}`),
  ]

  expect(classes).toEqual(expect.arrayContaining(expected))
}

/**
 * Options for `expectWideSet`, naming what a compiled class list cannot say on
 * its own.
 *
 * @apiNote `shadowed` lists utilities (written without prefix) that a `wide:`
 * utility overrides, so they paint below wide only. `defaults` lists utilities
 * (without prefix) that restore a CSS initial value, which the pre-change
 * desktop set expressed by carrying no class at all.
 */
export interface WideSetOptions {
  shadowed?: readonly string[]
  defaults?: readonly string[]
}

/**
 * Asserts that the layout a container paints at wide and above is exactly
 * `desktopSet`, the class set it carried before it became responsive.
 *
 * @apiNote at wide every unprefixed and `desktop:` utility applies unless a
 * `wide:` utility overrides it, and every `wide:` utility applies. Unlike
 * `expectLayoutTiers`, an exact comparison also catches a tablet utility that
 * leaks into the desktop layout.
 */
export function expectWideSet(
  classes: readonly string[],
  desktopSet: readonly string[],
  options: WideSetOptions = {},
): void {
  const shadowed = new Set(options.shadowed ?? [])
  const defaults = new Set(options.defaults ?? [])
  const effective = new Set<string>()
  for (const cls of classes) {
    const utility = cls.replace(/^(?:desktop|wide):/, '')
    if (!cls.startsWith('wide:') && shadowed.has(utility)) continue
    if (defaults.has(utility)) continue
    effective.add(utility)
  }

  expect([...effective].sort()).toEqual([...desktopSet].sort())
}
