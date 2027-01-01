/** The slots of the brand scale, as PrimeVue names a colour ramp. */
export const BRAND_SLOTS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950] as const

export type BrandSlot = (typeof BRAND_SLOTS)[number]
export type BrandScale = Readonly<Record<BrandSlot, string>>

/**
 * The brand scale `tokensCss` declares, read from its `--color-brand-<slot>` tokens.
 *
 * tokens.css is the one place a client's colour is set; the PrimeVue preset takes its ramp from here rather than
 * holding a copy.
 *
 * @apiNote the value is returned exactly as written. A browser could resolve `var()` or `color-mix()`, but the preset
 * hands these strings to PrimeVue, which writes them into its own stylesheet; so only a literal hex is accepted.
 * @throws Error naming the slot, when a slot is missing, declared twice or not a six-digit hex — a preset without its
 * primary colours would render every PrimeVue button and focus ring unpainted, which no test of the screens notices
 */
export function brandScale(tokensCss: string): BrandScale {
  const scale = {} as Record<BrandSlot, string>
  for (const slot of BRAND_SLOTS) {
    const declarations = [...tokensCss.matchAll(new RegExp(`--color-brand-${slot}:\\s*([^;]+);`, 'g'))]
    if (declarations.length !== 1) {
      throw new Error(`tokens.css declares --color-brand-${slot} ${declarations.length} times; expected once`)
    }
    const value = declarations[0]![1]!.trim()
    if (!/^#[0-9a-f]{6}$/i.test(value)) {
      throw new Error(`--color-brand-${slot} is \`${value}\`; the PrimeVue preset needs a six-digit hex`)
    }
    scale[slot] = value
  }
  return scale
}
