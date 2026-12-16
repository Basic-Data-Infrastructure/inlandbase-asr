import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import { parseTokens, renderTokenPlaceholders, resolveValue } from '../../design-sync/tokens'

const TOKENS_CSS = readFileSync(resolve(process.cwd(), 'node_modules/@basic-data-infrastructure/core-ui/src/theme/tokens.css'), 'utf8')
const TAILWIND_THEME = readFileSync(resolve(process.cwd(), 'node_modules/tailwindcss/theme.css'), 'utf8')

describe('the design-sync token cards', () => {
  it('reads every declaration, a later one replacing an earlier one as CSS does', () => {
    const css = '@theme {\n  --radius-card: 12px;\n  --text-meta: 13px;\n}\n:root {\n  --radius-card: 13px;\n}'

    expect(parseTokens(css)).toEqual([
      { name: 'text-meta', value: '13px' },
      { name: 'radius-card', value: '13px' },
    ])
  })

  it('resolves a token through Tailwind`s own scale and shows rem in px', () => {
    const byName = new Map([
      ['radius-xl', '0.75rem'],
      ['radius-card', 'var(--radius-xl)'],
    ])

    expect(resolveValue('var(--radius-card)', byName)).toBe('12px')
    expect(resolveValue('calc(infinity * 1px)', byName)).toBe('full')
  })

  it.each([
    ['type', 'text-meta · 13px'],
    ['radius', 'rounded-card · 12px (xl)'],
    ['spacing', '--card-padding · 26px'],
    ['elevation', 'shadow-modal · shadow-2xl'],
  ])('lists the %s tokens of the real tokens.css by name and value', (group, row) => {
    const html = renderTokenPlaceholders(`<!-- @tokens ${group} -->`, TOKENS_CSS, TAILWIND_THEME)

    expect(html).toContain(row)
  })

  it('shows one row per radius token, so a new token cannot go missing from the card', () => {
    const radii = parseTokens(TOKENS_CSS).filter((t) => t.name.startsWith('radius-'))

    const html = renderTokenPlaceholders('<!-- @tokens radius -->', TOKENS_CSS)

    expect(html.match(/rounded-[a-z]+ · /g)).toHaveLength(radii.length)
  })

  it('writes one token`s value where a card asks for it, so a swatch label cannot go stale', () => {
    expect(renderTokenPlaceholders('<!-- @value color-ink-muted -->', TOKENS_CSS)).toBe('#6d7280')
    expect(renderTokenPlaceholders('<!-- @value radius-card -->', TOKENS_CSS, TAILWIND_THEME)).toBe('12px')
    expect(() => renderTokenPlaceholders('<!-- @value color-nope -->', TOKENS_CSS)).toThrow('unknown @value token "color-nope"')
  })

  it('paints the spacing bars in the brand colour tokens.css declares, so they follow a new brand block', () => {
    const otherBrand = '@theme {\n  --color-brand-600: #0a7d55;\n  --color-accent: var(--color-brand-600);\n  --card-padding: 26px;\n}'

    const html = renderTokenPlaceholders('<!-- @tokens spacing -->', otherBrand)

    expect(html).toContain('background: #0a7d55;')
  })

  it('fails the build on a group it does not know, rather than leaving the card empty', () => {
    expect(() => renderTokenPlaceholders('<!-- @tokens colour -->', TOKENS_CSS)).toThrow('unknown @tokens group "colour"')
  })
})
