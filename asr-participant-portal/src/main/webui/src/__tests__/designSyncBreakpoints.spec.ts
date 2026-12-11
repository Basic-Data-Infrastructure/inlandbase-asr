import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import { REMOVED_STOCK_BREAKPOINTS } from './responsiveContract'
import { compileUtilities, escapedSelector, variantCandidatesIn } from './tailwindCss'

/**
 * The checked-in design-system cards under `design-sync/`, which are the artefact
 * a design-alignment pass looks at.
 *
 * @apiNote every card links the app's own `src/assets/main.css` and is built
 * with `@tailwindcss/vite` (`design-sync/vite.config.ts`). It therefore inherits
 * the app's breakpoint contract (TDR-CORE-0048): two tokens, `desktop:` and `wide:`, and the
 * stock scale removed. A card still written with `sm:` / `lg:` compiles to no rule. It
 * renders its one-column fallback at every width, with no build error and no
 * warning.
 */
const CARDS = resolve(process.cwd(), 'design-sync')

const cardFiles = readdirSync(CARDS).filter((file) => file.endsWith('.html'))

describe('the design-sync cards honour the app breakpoint contract', () => {
  it('finds cards to check at all', () => {
    // A glob that silently matched nothing would make every case below vacuous.
    expect(cardFiles.length).toBeGreaterThan(20)
  })

  /**
   * Candidates come from `variantCandidatesIn`, the extractor the case below and
   * the source guards also use.
   *
   * @apiNote what counts as a class here therefore cannot differ from what
   * counts as one anywhere else.
   */
  it.each(cardFiles)('%s names no removed stock breakpoint prefix', (file) => {
    const html = readFileSync(join(CARDS, file), 'utf8')

    const stock = REMOVED_STOCK_BREAKPOINTS.flatMap((removed) =>
      variantCandidatesIn(html, removed),
    )
    expect(stock).toEqual([])
  })

  it.each(cardFiles)('%s compiles a real rule for every responsive class', async (file) => {
    const html = readFileSync(join(CARDS, file), 'utf8')
    const breakpoints = [
      { variant: 'desktop', width: '431px' },
      { variant: 'wide', width: '835px' },
    ]

    for (const { variant, width } of breakpoints) {
      const responsive = variantCandidatesIn(html, variant)
      if (responsive.length === 0) continue

      const css = await compileUtilities(responsive)

      // A card carrying a layout prefix has to paint at its breakpoint; a prefix
      // whose token was removed emits no media query and no rule at all.
      expect(css).toMatch(new RegExp(String.raw`@media\s*\(\s*width\s*>=\s*${width}\s*\)`))
      for (const candidate of responsive) expect(css).toContain(escapedSelector(candidate))
    }
  })
})
