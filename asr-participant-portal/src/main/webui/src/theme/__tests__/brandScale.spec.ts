import { describe, expect, it } from 'vitest'

import { BRAND_SLOTS, brandScale } from '@/theme/brandScale'

/** A brand block in tokens.css's shape, with `overrides` replacing or removing (undefined) single declarations. */
function brandBlock(overrides: Record<string, string | undefined> = {}): string {
  const declarations = BRAND_SLOTS.map((slot) => [`--color-brand-${slot}`, `#0a7d${String(slot % 100).padStart(2, '0')}`])
  const lines = declarations
    .map(([name, value]) => [name, name! in overrides ? overrides[name!] : value] as const)
    .filter(([, value]) => value !== undefined)
    .map(([name, value]) => `  ${name}: ${value};`)
  return `@theme {\n${lines.join('\n')}\n  --color-accent: var(--color-brand-600);\n}`
}

describe('reading the brand scale from tokens.css', () => {
  it('returns each slot as the block declares it, so a new client is one block edit', () => {
    const scale = brandScale(brandBlock({ '--color-brand-600': '#0A7D55' }))

    expect(Object.keys(scale).map(Number)).toEqual([...BRAND_SLOTS])
    expect(scale[600]).toBe('#0A7D55')
    expect(scale[50]).toBe('#0a7d50')
    expect(scale[500]).toBe('#0a7d00')
  })

  it('reads slot 50 and slot 500 apart, though one name begins the other', () => {
    const scale = brandScale(brandBlock({ '--color-brand-50': '#111111', '--color-brand-500': '#555555' }))

    expect(scale[50]).toBe('#111111')
    expect(scale[500]).toBe('#555555')
  })

  it('refuses a block missing a slot, naming it, rather than give PrimeVue an unpainted primary', () => {
    expect(() => brandScale(brandBlock({ '--color-brand-700': undefined }))).toThrow(
      'tokens.css declares --color-brand-700 0 times; expected once',
    )
  })

  it('refuses a slot declared twice, since which one wins would differ between CSS and the preset', () => {
    const twice = brandBlock().replace('}', '  --color-brand-300: #222222;\n}')

    expect(() => brandScale(twice)).toThrow('tokens.css declares --color-brand-300 2 times; expected once')
  })

  it.each(['var(--color-accent)', 'color-mix(in srgb, #0a7d55 50%, white)', '#0a7d5', 'teal'])(
    'refuses %s, which PrimeVue would write into its stylesheet unresolved',
    (value) => {
      expect(() => brandScale(brandBlock({ '--color-brand-400': value }))).toThrow(
        `--color-brand-400 is \`${value}\`; the PrimeVue preset needs a six-digit hex`,
      )
    },
  )
})
