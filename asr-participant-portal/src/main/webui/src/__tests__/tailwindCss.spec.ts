import { describe, expect, it } from 'vitest'

import {
  compileUtilities,
  compiledDeclarations,
  declaredValues,
  escapedSelector,
  illFormedValueTokens,
  variantCandidatesIn,
} from './tailwindCss'

/**
 * The compiled-CSS readers in `tailwindCss.ts`, held against the compiler itself.
 *
 * Every responsive guard in this suite is an absence assertion built on these
 * readers. A reader that spells a selector Tailwind never emits reports a
 * finding against a legitimate utility.
 *
 * @apiNote negated, the same reader reports nothing however broken the tree is.
 * Neither failure is visible from the guards themselves, because each
 * guard compiles a candidate, searches the output for that candidate's selector
 * and reports what it did not find.
 * @implNote the corpus below is anchored against the compiler's own output
 * rather than against hand-written expected strings, because a hand-written
 * expectation is a second copy of the escaping rule.
 */

/**
 * Legitimate Tailwind utilities whose compiled selector the readers must find.
 *
 * Every one is ordinary Tailwind, and each carries something the readers have to
 * handle in its own right.
 *
 * @apiNote `desktop:aspect-[16/9]` through `desktop:z-[10]` carry a bare number
 * the property genuinely accepts — a ratio, a flex factor, a line height, a
 * stacking order — and `desktop:mt-4` adds the `calc(var(--spacing) * 4)` every
 * spacing utility in the app compiles to. They are what a property-blind "no
 * unitless numbers" rule reds, and the reason the grammar reads the property.
 * The last four are a colour, a shadow, a gradient and a string, the shapes a
 * grammar with no colour family reads as unknown tokens and unknown function
 * names.
 * @implNote the list covers four demands in turn: a character the escaper must
 * escape (`%`, `(`, `)`, `,`), a value shape the well-formedness judge must
 * admit (unitless `0`, `dvh`, a `calc()` or `minmax()` expression), a
 * multi-declaration block, and a compound variant chain.
 */
export const LEGITIMATE_CANDIDATES = [
  'desktop:basis-[48%]',
  'w-[calc(100%-2rem)]',
  'grid-cols-[minmax(0,1fr)_320px]',
  'desktop:gap-[0]',
  'desktop:h-[100dvh]',
  'size-[10px]',
  'desktop:hover:bg-surface',
  'desktop:aspect-[16/9]',
  'desktop:flex-[1]',
  'desktop:leading-[1.5]',
  'desktop:z-[10]',
  'desktop:mt-4',
  'desktop:bg-[#fff]',
  'desktop:shadow-[0_1px_2px_rgba(0,0,0,.1)]',
  'desktop:bg-[linear-gradient(to_right,#fff,#000)]',
  "desktop:content-['']",
] as const

describe('the escaped selector a compiled-CSS reader searches for', () => {
  it.each(LEGITIMATE_CANDIDATES)(
    'is the selector Tailwind actually emits for %s',
    async (candidate) => {
      const css = await compileUtilities([candidate])

      // Not `toMatch`: the reader's own search term has to occur verbatim,
      // because that term is what the guards search for.
      expect(css).toContain(`.${escapedSelector(candidate)}`)
    },
  )

  /**
   * CSS escapes a leading digit as a code point, so this cannot be shown by
   * escaping the character: `.2xl\:grid-cols-2` appears in no stylesheet. `2xl`
   * is a removed breakpoint, so no rule for it exists to find at all.
   */
  it('escapes a leading digit as a code point, as CSS requires', () => {
    expect(escapedSelector('2xl:grid-cols-2')).toBe('\\32 xl\\:grid-cols-2')
  })
})

/**
 * A candidate whose compiled value is not well-formed CSS, so the judge below
 * has something it must still flag.
 *
 * @apiNote `720pxx` is the shape that motivates the judge at all. Tailwind
 * passes a bracketed value through verbatim, so this emits a well-formed rule
 * inside a real media query declaring `max-width: 720pxx`. The media query and
 * the selector are both there, so nothing but the unit grammar can tell it from
 * the value that was meant.
 */
export const MALFORMED_CANDIDATE = 'desktop:max-w-[720pxx]'

/**
 * A missing unit, the direct sibling of `720pxx`, which paints just as little:
 * `max-width: 720` is not a length, so the browser drops the declaration.
 *
 * A separate fixture because it is what a property-blind grammar cannot see. A
 * bare number is a CSS value only where the property takes one, and `max-width`
 * does not.
 */
export const UNITLESS_LENGTH_CANDIDATE = 'desktop:max-w-[720]'

describe('the well-formedness judge over a compiled declaration block', () => {
  it.each(LEGITIMATE_CANDIDATES)('reports nothing against %s', async (candidate) => {
    const declarations = await compiledDeclarations(candidate)

    expect(declarations).not.toBe('')
    expect(illFormedValueTokens(declarations)).toEqual([])
  })

  it('still flags a value Tailwind passed through verbatim', async () => {
    const declarations = await compiledDeclarations(MALFORMED_CANDIDATE)

    // Named, not merely non-empty: the finding has to say what it objected to,
    // or a red is undiagnosable.
    expect(illFormedValueTokens(declarations)).toEqual(['720pxx'])
  })

  it('still flags a length written with no unit at all', async () => {
    const declarations = await compiledDeclarations(UNITLESS_LENGTH_CANDIDATE)

    // The rule and the media query are both emitted, so only the grammar can
    // tell this from the value that was meant.
    expect(declarations).toBe('max-width: 720;')
    expect(illFormedValueTokens(declarations)).toEqual(['720'])
  })

  /**
   * The same number, the same grammar, a property that takes it — so the
   * discrimination is the property and not the shape of the token.
   */
  it('admits the same bare number where the property accepts one', () => {
    expect(illFormedValueTokens('z-index: 720;')).toEqual([])
  })

  /**
   * A grammar wide enough to admit a colour must not admit a typo'd colour
   * function: `rgbaa(0,0,0,.1)` compiles verbatim exactly as `720pxx` does.
   */
  it('still flags a value function no CSS spec defines', async () => {
    const declarations = await compiledDeclarations('desktop:bg-[rgbaa(0,0,0,.1)]')

    expect(illFormedValueTokens(declarations)).toEqual(['rgbaa'])
  })

  /**
   * `!important` is part of every declaration's value grammar, not a token to
   * object to.
   *
   * The judge must therefore not be what fails on a candidate carrying one.
   */
  it('admits an !important flag', () => {
    expect(illFormedValueTokens('margin-top: 4px !important;')).toEqual([])
  })

  /**
   * Every `size-*` utility compiles to two declarations.
   *
   * @apiNote a reader keeping everything after the first colon yields `10px;
   * height: 10px` for it, a string no unit grammar accepts. The judge then
   * reports a finding against a legitimate utility, while wearing the shape of a
   * grammar problem.
   */
  it('reads every declaration of a multi-declaration block separately', async () => {
    expect(declaredValues(await compiledDeclarations('size-[10px]'))).toEqual(['10px', '10px'])
  })

  it('reads the one value of a single-declaration block', async () => {
    expect(declaredValues(await compiledDeclarations('desktop:max-w-[720px]'))).toEqual(['720px'])
  })
})

/**
 * The extractor that derives the candidate list every responsive guard runs
 * over.
 *
 * @apiNote it cannot be shown against the app's own tree. No screen carries a
 * compound variant today, so the tree is silent about whether the extractor can
 * express one, and a synthetic text is the only thing that can say.
 */
describe('the variant candidates a source names', () => {
  it('expresses a compound variant chain as one candidate', () => {
    expect(variantCandidatesIn('<div class="desktop:hover:bg-surface">', 'desktop')).toEqual([
      'desktop:hover:bg-surface',
    ])
  })

  it('reads an arbitrary value, a negative utility and a dotted one', () => {
    const text = 'desktop:max-w-[720px] desktop:-mt-4 desktop:grid-cols-[1.05fr_0.95fr]'

    expect(variantCandidatesIn(text, 'desktop')).toEqual([
      'desktop:-mt-4',
      'desktop:grid-cols-[1.05fr_0.95fr]',
      'desktop:max-w-[720px]',
    ])
  })

  /**
   * The shapes an absence guard must not miss.
   *
   * @apiNote `designSyncBreakpoints.spec.ts` asserts a removed prefix is absent
   * from every card. A card written with `lg:!p-0` therefore reads as clean
   * unless the extractor sees the important flag and the bare arbitrary value.
   */
  it('reads an important flag and a bare arbitrary value as candidates', () => {
    const text = 'desktop:!p-0 desktop:!-mt-4 desktop:[color:red]'

    expect(variantCandidatesIn(text, 'desktop')).toEqual([
      'desktop:!-mt-4',
      'desktop:!p-0',
      'desktop:[color:red]',
    ])
  })

  /**
   * Prose, not a candidate. Feeding `` `desktop:` `` from a doc comment to the
   * compiler reds every case downstream for no defect.
   */
  it('reads a bare variant named in prose as no candidate at all', () => {
    expect(variantCandidatesIn('`desktop:` is the app’s only breakpoint', 'desktop')).toEqual([])
  })

  it('deduplicates and sorts, so the derived list is stable', () => {
    expect(variantCandidatesIn('desktop:px-9 desktop:gap-3 desktop:px-9', 'desktop')).toEqual([
      'desktop:gap-3',
      'desktop:px-9',
    ])
  })
})
