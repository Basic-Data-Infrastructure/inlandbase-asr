import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { MAIN_CSS } from './tailwindCss'

/**
 * COMP-1201: one app-wide base rule eases interactive-element colour changes
 * in instead of letting them snap, rather than a transition utility sprinkled
 * onto every button/link/input.
 *
 * @apiNote asserted straight off the source text rather than compiled Tailwind
 * output: the rule is plain CSS (no Tailwind utility exists for a multi-property
 * transition-property list), so there is nothing for the Tailwind compiler to
 * build here — `main.css` itself is the emitted artifact.
 */
describe('interactive-element transition rule', () => {
  const css = readFileSync(MAIN_CSS, 'utf8')

  /** Every `transition-property` declaration in the stylesheet, in source order. */
  const transitionPropertyDeclarations = [
    ...css.matchAll(/transition-property:\s*([^;]+);/g),
  ].map((match) => match[1])

  it('declares a base transition of exactly background-color, border-color, filter at ~0.12s ease', () => {
    const baseRuleMatch = css.match(
      /:where\([^)]*\bbutton\b[^)]*\)\s*\{([^}]+)\}/,
    )
    expect(baseRuleMatch).not.toBeNull()
    const body = baseRuleMatch![1]

    expect(body).toMatch(/transition-property:\s*background-color,\s*border-color,\s*filter\s*;/)
    expect(body).toMatch(/transition-duration:\s*0\.12s\s*;/)
    expect(body).toMatch(/transition-timing-function:\s*ease\s*;/)
  })

  it('never transitions a layout-affecting property anywhere in the stylesheet', () => {
    const jankProperties = /\b(width|height|top|left|right|bottom|position)\b/

    for (const declaration of transitionPropertyDeclarations) {
      expect(declaration).not.toMatch(jankProperties)
    }
  })

  it('disables the transition under prefers-reduced-motion, unlayered so it always wins', () => {
    const reducedMotionBlock = css.match(
      /@media\s*\(\s*prefers-reduced-motion:\s*reduce\s*\)\s*\{([\s\S]+?)\n\}/,
    )
    expect(reducedMotionBlock).not.toBeNull()
    expect(reducedMotionBlock![1]).toMatch(/transition:\s*none\s*;/)

    // Not nested inside `@layer tailwind-base { ... }`: an unlayered rule
    // always beats every layered one, so this cannot be re-overridden by the
    // `primevue` layer that sits later in the declared `@layer` order.
    const layerBodyMatch = css.match(/@layer tailwind-base\s*\{([\s\S]+?)\n\}/)
    expect(layerBodyMatch).not.toBeNull()
    expect(layerBodyMatch![1]).not.toMatch(/prefers-reduced-motion/)
  })

  it('places the base rule in the tailwind-base layer, ahead of primevue in the declared order', () => {
    const layerOrder = css.match(/@layer\s+([\w,\s-]+);/)
    expect(layerOrder).not.toBeNull()
    const layers = layerOrder![1].split(',').map((name) => name.trim())
    expect(layers.indexOf('tailwind-base')).toBeLessThan(layers.indexOf('primevue'))

    expect(css).toMatch(/@layer tailwind-base\s*\{[\s\S]*transition-property[\s\S]*?\n\}/)
  })
})
