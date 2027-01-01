/**
 * Renders the token cards from @basic-data-infrastructure/core-ui/theme/tokens.css itself, so a card
 * lists every type size, radius, spacing and elevation token by name and value and
 * cannot drift from what the portals ship. A card asks for a group with a
 * `<!-- @tokens type|radius|spacing|elevation -->` placeholder, or for one token's
 * value with `<!-- @value color-accent -->`.
 *
 * Swatches use inline literal values, not utilities: Tailwind does not scan the
 * generated markup, so a class like `rounded-card` here would compile to nothing.
 */

export type Token = { name: string; value: string }

/** Every `--name: value;` declaration in source order; a later one wins, as in CSS. */
export function parseTokens(css: string): Token[] {
  const byName = new Map<string, string>()
  for (const [, name, value] of css.matchAll(/^\s*--([a-z0-9-]+):\s*([^;]+);/gim)) {
    byName.delete(name)
    byName.set(name, value.trim())
  }
  return [...byName].map(([name, value]) => ({ name, value }))
}

/**
 * A token's value with every `var(--x)` replaced by x's own value and rem shown
 * in px, so `var(--radius-xl)` reads as `12px`.
 */
export function resolveValue(value: string, byName: Map<string, string>, depth = 0): string {
  if (depth > 10) throw new Error(`design-sync: var() chain too deep at "${value}"`)
  const resolved = value.replace(/var\(--([a-z0-9-]+)\)/g, (whole, name: string) => {
    const next = byName.get(name)
    return next === undefined ? whole : resolveValue(next, byName, depth + 1)
  })
  return resolved
    .replace(/(\d*\.?\d+)rem\b/g, (_, rem: string) => `${Number(rem) * 16}px`)
    .replace('calc(infinity * 1px)', 'full')
}

const LABEL = 'font-family: var(--font-mono); font-size: 11px; color: #5b6170'
const ROW = 'display: flex; align-items: center; gap: 20px; padding: 10px 0; border-bottom: 1px solid #eceef2'

const escape = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
const label = (name: string, value: string) =>
  `<span style="${LABEL}; width: 260px; flex: none">${escape(name)} · ${escape(value)}</span>`

type Resolve = (t: Token) => string

function typeRows(tokens: Token[], resolve: Resolve): string {
  return tokens
    .filter((t) => t.name.startsWith('text-') && !t.name.endsWith('--line-height'))
    .map((t) => {
      const size = resolve(t)
      const mono = t.name.startsWith('text-mono-')
      const font = mono ? 'var(--font-mono); text-transform: uppercase' : 'var(--font-sans)'
      return `<div style="${ROW}">${label(t.name, size)}<span style="font-family: ${font}; font-size: ${escape(size)}">Onboarding requests</span></div>`
    })
    .join('\n')
}

/** `var(--radius-xl)` → ` (xl)`: which Tailwind step a semantic token stands on. */
const step = (t: Token, prefix: string) => {
  const name = t.value.match(new RegExp(`^var\\(--${prefix}-([a-z0-9]+)\\)$`))?.[1]
  return name ? ` (${name})` : ''
}

function radiusRows(tokens: Token[], resolve: Resolve): string {
  return tokens
    .filter((t) => t.name.startsWith('radius-'))
    .map((t) => {
      const radius = resolve(t)
      const css = radius === 'full' ? '9999px' : radius
      return `<div style="${ROW}">${label(`rounded-${t.name.slice('radius-'.length)}`, radius + step(t, 'radius'))}<span style="width: 96px; height: 56px; border: 1px solid #c9ccd6; background: #f6f7f9; border-radius: ${escape(css)}"></span></div>`
    })
    .join('\n')
}

// The Tailwind scale the views use for most spacing (p-4, gap-2, …); Claude Design calls it --space-*.
const TAILWIND_STEPS = [1, 2, 3, 4, 5, 6, 8, 10, 12]

function spacingRows(tokens: Token[], resolve: Resolve): string {
  // The bars take the brand colour from tokens.css, so they follow a client's brand block like everything else.
  const accentToken = tokens.find((t) => t.name === 'color-accent')
  if (!accentToken) throw new Error('design-sync: tokens.css declares no --color-accent')
  const accent = escape(resolve(accentToken))
  const bar = (name: string, value: string) =>
    `<div style="${ROW}">${label(name, value)}<span style="height: 12px; background: ${accent}; opacity: 0.7; width: ${escape(value)}"></span></div>`
  const layout = tokens.filter((t) => /^(control-h|card-|panel-|row-|screen-|sidebar-|aside-)/.test(t.name))
  return [
    `<h2 style="${LABEL}; text-transform: uppercase; margin: 0 0 4px">Layout tokens (tokens.css)</h2>`,
    ...layout.map((t) => bar(`--${t.name}`, resolve(t))),
    `<h2 style="${LABEL}; text-transform: uppercase; margin: 24px 0 4px">Tailwind scale, 4px steps</h2>`,
    ...TAILWIND_STEPS.map((n) => bar(`p-${n} / gap-${n}`, `${n * 4}px`)),
  ].join('\n')
}

function elevationRows(tokens: Token[], resolve: Resolve): string {
  const shadows = tokens
    .filter((t) => /^shadow-(menu|modal)$/.test(t.name))
    .map(
      (t) =>
        `<div style="${ROW}; padding: 28px 0">${label(t.name, t.value.replace(/^var\(--(.+)\)$/, '$1'))}<span style="width: 160px; height: 72px; background: #fff; border-radius: 12px; box-shadow: ${escape(resolve(t))}"></span></div>`,
    )
  const overlay = tokens
    .filter((t) => t.name === 'color-overlay')
    .map(
      (t) =>
        `<div style="${ROW}">${label('bg-overlay', resolve(t))}<span style="position: relative; width: 160px; height: 72px; background: linear-gradient(90deg, #fff 50%, #eceef2 50%); border-radius: 12px; overflow: hidden"><span style="position: absolute; inset: 0; background: ${escape(resolve(t))}"></span></span></div>`,
    )
  return [...shadows, ...overlay].join('\n')
}

const GROUPS: Record<string, (tokens: Token[], resolve: Resolve) => string> = {
  type: typeRows,
  radius: radiusRows,
  spacing: spacingRows,
  elevation: elevationRows,
}

/**
 * Replaces each `<!-- @tokens <group> -->` in a card with that group's rows, and each
 * `<!-- @value <token> -->` with that token's value; an unknown group or token fails the build.
 * `tailwindTheme` is Tailwind's own theme.css, which our tokens may reference (`var(--radius-xl)`).
 */
export function renderTokenPlaceholders(html: string, css: string, tailwindTheme = ''): string {
  const tokens = parseTokens(css)
  const byName = new Map(parseTokens(tailwindTheme + '\n' + css).map((t) => [t.name, t.value]))
  const resolve: Resolve = (t) => resolveValue(t.value, byName)
  return html
    .replace(/<!-- @tokens ([a-z]+) -->/g, (_, group: string) => {
      const render = GROUPS[group]
      if (!render) throw new Error(`design-sync: unknown @tokens group "${group}"`)
      return render(tokens, resolve)
    })
    .replace(/<!-- @value ([a-z0-9-]+) -->/g, (_, name: string) => {
      const value = byName.get(name)
      if (value === undefined) throw new Error(`design-sync: unknown @value token "${name}"`)
      return resolveValue(value, byName)
    })
}
