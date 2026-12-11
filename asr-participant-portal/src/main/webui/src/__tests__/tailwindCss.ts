import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'

import { compile } from 'tailwindcss'

/**
 * The app's own sources, and the stylesheet that declares its `@theme` tokens.
 *
 * @implNote vitest's root is `src/main/webui`, so both resolve from
 * `process.cwd()`; the transform does not leave `import.meta.url` as a `file:`
 * URL.
 */
export const SRC = resolve(process.cwd(), 'src')
/** Source this portal compiles from its installed core-ui package (ADR-00033, bdi-core/portal-shared/README.md). */
export const SHARED_SRC = resolve(process.cwd(), 'node_modules/@basic-data-infrastructure/core-ui/src')
/**
 * Reusable portal package sources, read from their installed packages for cross-portal token coverage. The library
 * source is not in this repository after the split (TDR-INLANDBASE-0100). admin-portal is a dev dependency for that reason only.
 */
export const PARTICIPANT_PORTAL_SRC = resolve(process.cwd(), 'node_modules/@basic-data-infrastructure/participant-portal/src')
export const ADMIN_PORTAL_SRC = resolve(process.cwd(), 'node_modules/@basic-data-infrastructure/admin-portal/src')
/**
 * The admin app sources (ADR-00033). Both portal package trees are included above so design-system
 * checks cover reusable sources after the split.
 */
export const ADMIN_SRC = resolve(process.cwd(), '../../../../asr-admin-portal/src/main/webui/src')
/** Every tree whose sources are styled by this stylesheet. */
export const SOURCE_ROOTS = [SRC, PARTICIPANT_PORTAL_SRC, SHARED_SRC, ADMIN_SRC, ADMIN_PORTAL_SRC] as const
export const MAIN_CSS = join(SRC, 'assets/main.css')
/** The design tokens both portals' `main.css` import, declared by core-ui. */
export const TOKENS_CSS = join(SHARED_SRC, 'theme/tokens.css')
const TOKENS_IMPORT = "@import '@basic-data-infrastructure/core-ui/theme/tokens.css';"

/**
 * `main.css` with its tokens import replaced by `tokens.css` itself, read afresh
 * on every call: the stylesheet as Tailwind sees it.
 *
 * @apiNote callers splice and parse token declarations as text, which an
 * unresolved `@import` would hide from them.
 * @throws Error when `main.css` no longer imports the package's `tokens.css`
 */
export function readMainCss(): string {
  const main = readFileSync(MAIN_CSS, 'utf8')
  if (!main.includes(TOKENS_IMPORT)) throw new Error(`main.css no longer has \`${TOKENS_IMPORT}\``)
  return main.replace(TOKENS_IMPORT, () => readFileSync(TOKENS_CSS, 'utf8'))
}
const requireFrom = createRequire(join(process.cwd(), 'package.json'))

/**
 * Compiles `source` — or the app's real `main.css` — over `candidates` and
 * returns the CSS Tailwind emits.
 *
 * @apiNote a colour utility whose `@theme` token is undeclared emits no rule at
 * all. A caller can therefore assert what a class paints, rather than that its
 * name is present.
 * @implNote the compilation is not memoised: a memo would need a key over the
 * candidates and the source together. A `@fontsource/` import is stubbed empty,
 * because it contributes no utilities and pulls in binary woff2 references.
 * @param source the stylesheet to compile, omitted meaning the app's real
 * `main.css`, read afresh on every call
 */
export async function compileUtilities(candidates: string[], source?: string): Promise<string> {
  const compiler = await compile(source ?? readMainCss(), {
    base: dirname(MAIN_CSS),
    async loadStylesheet(id: string, base: string) {
      if (id.startsWith('@fontsource/')) return { path: id, base, content: '' }
      const path = requireFrom.resolve(id)
      return { path, base: dirname(path), content: readFileSync(path, 'utf8') }
    },
  })
  return compiler.build(candidates)
}

/**
 * Every custom property `source` declares, mapped by exact name to its declared
 * value.
 *
 * The one declaration grammar every reader of a stylesheet shares: the rules
 * lifted into jsdom, the token-value lookup below, and the compiled-CSS lookup
 * in `themeTokens.spec.ts`.
 *
 * @apiNote exact keys, not a per-token search: a token whose declaration text
 * ends with another's (`--color-ink:` inside `--brand--color-ink:`) must not
 * answer for it with a plausible colour.
 * @implNote a declaration is recognised only when terminated by `;`; a case in
 * `themeTokens.spec.ts` pins that bound.
 */
export function declaredTokens(source: string): ReadonlyMap<string, string> {
  return new Map(
    [...source.matchAll(/(--[a-z0-9-]+):\s*([^;{}]+);/g)].map((match) => [
      match[1],
      match[2].trim(),
    ]),
  )
}

/**
 * The compiled utilities for `candidates`, reduced to rules jsdom can apply.
 *
 * @implNote each candidate's own rule is lifted out of its `@layer` block, and
 * its `var(--color-…)` references replaced by the values the same stylesheet
 * declares. jsdom drops a layered rule and resolves no custom property. A
 * candidate whose token is undeclared has no rule to lift, so nothing is
 * injected and the element computes to no background.
 */
export function compiledUtilityCss(candidates: string[], source?: string): Promise<string> {
  return liftedUtilityCss(candidates, '', source)
}

/**
 * The same for `hover:` utilities, re-selected without their `:hover` pseudo, so
 * jsdom applies them at rest.
 *
 * @apiNote read an element's resting paint first and inject this afterwards:
 * alongside the resting utilities the hover paint wins and the resting value is
 * unreadable.
 */
export function hoverUtilityCss(candidates: string[], source?: string): Promise<string> {
  return liftedUtilityCss(candidates, ':hover', source)
}

/**
 * An arbitrary value as a class carries it: bracketed, and holding anything but
 * a closing bracket, whitespace or a quote that would end the attribute.
 */
const ARBITRARY_VALUE = String.raw`\[[^\]\s"']+\]`

/**
 * Every candidate in `text` that opens with the variant `variant`, deduplicated
 * and sorted.
 *
 * A whole variant chain is one candidate (`desktop:hover:bg-surface`), and so is
 * a negative utility (`desktop:-mt-4`).
 *
 * @apiNote the utility shape keeps prose out, so `` `desktop:` `` in a doc
 * comment names no candidate. Truncating a chain to `desktop:hover` names a
 * class no source wrote and that compiles to no rule, so the guards built on
 * this list report a finding against nothing; admitting prose reds every
 * downstream case.
 * @implNote an important flag (`desktop:!p-0`, `desktop:!-mt-4`) and a bare
 * arbitrary value (`desktop:[color:red]`) are candidates too. The absence
 * guards built on this list read a shape it misses as a clean tree, so a
 * narrower utility shape hides exactly the class it fails to see; cases in
 * `tailwindCss.spec.ts` pin all three.
 * @param variant a plain variant name, used as literal regex text
 */
export function variantCandidatesIn(text: string, variant: string): string[] {
  const utility = String.raw`-?[a-z][a-zA-Z0-9./-]*(?:${ARBITRARY_VALUE})?`
  const candidate = new RegExp(
    String.raw`\b${variant}:(?:[a-z][a-z0-9-]*:)*!?(?:${utility}|${ARBITRARY_VALUE})`,
    'g',
  )
  return [...new Set([...text.matchAll(candidate)].map((match) => match[0]))].sort()
}

/**
 * A character CSS cannot carry unescaped in an identifier.
 *
 * Anything outside `[A-Za-z0-9_-]` and the non-ASCII range, which is the set
 * `CSS.escape` — and therefore Tailwind's own class-name escaper — escapes.
 */
const NON_IDENTIFIER_CHARACTER = /[^A-Za-z0-9_\-\u0080-\uFFFF]/g

/**
 * `candidate` as it appears escaped in the selector Tailwind emits for it —
 * `desktop:max-w-[720px]` as `desktop\:max-w-\[720px\]`.
 *
 * A leading digit is escaped as a code point, because CSS forbids an identifier
 * starting `\2`: `2xl:grid-cols-2` is emitted as `\32 xl\:grid-cols-2`.
 *
 * @apiNote the escape set is the complement of the identifier set, so it cannot
 * fall behind a character an author writes. An enumerated set omitting `%`, `(`,
 * `)` or `,` searches for a selector no stylesheet contains, and every guard
 * built on this reader then reports a finding against a legitimate utility such
 * as `desktop:basis-[48%]` — or, negated, reports nothing at all.
 */
export function escapedSelector(candidate: string): string {
  const escaped = candidate.replace(NON_IDENTIFIER_CHARACTER, (character) => `\\${character}`)
  // Digits are U+0030..U+0039, so the hex code point of digit d is `3d`.
  return /^\d/.test(escaped) ? `\\3${escaped[0]} ${escaped.slice(1)}` : escaped
}

/** The rule Tailwind emits for `candidate`, capturing its declarations. */
function rulePattern(candidate: string, pseudo: string): RegExp {
  // The escaped selector's backslashes are literal text in the stylesheet, so
  // they have to be escaped again to be searched for.
  const asPattern = escapedSelector(candidate).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`\\.${asPattern}${pseudo}\\s*\\{([^}]*)\\}`)
}

/**
 * The declarations inside `candidate`'s own compiled rule, trimmed — or the
 * empty string when Tailwind emits no rule for it at all.
 *
 * @apiNote Tailwind v4 passes an arbitrary value through verbatim, so
 * `max-w-[720pxx]` compiles to a well-formed rule inside a real media query.
 * Reading the value back is the only way a caller can judge it.
 * @implNote the pattern tolerates any pseudo-class the candidate's own variants
 * add, because `desktop:hover:bg-surface` is emitted as
 * `.desktop\:hover\:bg-surface:hover`.
 */
export async function compiledDeclarations(candidate: string, source?: string): Promise<string> {
  const css = await compileUtilities([candidate], source)
  return rulePattern(candidate, '(?::[a-z-]+)*').exec(css)?.[1].trim() ?? ''
}

/**
 * The CSS units a length, angle or time may carry.
 *
 * The `<dimension>` units of CSS Values and Units 4, less the ones no utility
 * plausibly reaches for.
 *
 * @apiNote listed from the spec, not from the values the app writes today, so
 * the first legitimate `pt` or `dvh` anyone writes is not a finding.
 */
const CSS_UNITS = [
  '%',
  'cap',
  'ch',
  'cm',
  'deg',
  'dvh',
  'dvw',
  'em',
  'ex',
  'fr',
  'grad',
  'ic',
  'in',
  'lh',
  'lvh',
  'lvw',
  'mm',
  'ms',
  'pc',
  'pt',
  'px',
  'q',
  'rad',
  'rem',
  'rlh',
  's',
  'svh',
  'svw',
  'turn',
  'vb',
  'vh',
  'vi',
  'vmax',
  'vmin',
  'vw',
]

/** The number shape every numeric CSS token is built on. */
const NUMBER = '-?(?:\\d+(?:\\.\\d+)?|\\.\\d+)'

/**
 * A number carrying a unit — `720px`, `100dvh`, `48%`.
 *
 * `max-w-[720pxx]` compiles verbatim into a real media query with a real
 * selector, so nothing but this grammar tells that typo from the value meant.
 */
const CSS_DIMENSION_TOKEN = new RegExp(`^${NUMBER}(?:${CSS_UNITS.join('|')})$`)

/**
 * A number carrying no unit — `0`, `1`, `1.5`, `.5`.
 *
 * Admitted only where the property accepts one, because the two failures pull in
 * opposite directions.
 *
 * @apiNote requiring a unit everywhere flags `gap-[0]`, `flex-[1]`,
 * `leading-[1.5]` and `z-[10]`, all legitimate. Admitting one everywhere
 * legitimises `max-w-[720]`, which paints nothing because `max-width: 720` is
 * not a length. Only the property tells the two apart.
 */
const CSS_NUMBER_TOKEN = new RegExp(`^${NUMBER}$`)

/**
 * Unitless zero, which every `<length>` accepts — the one bare number CSS
 * admits regardless of property, so `gap-[0]` needs no property to be listed.
 */
const CSS_ZERO_TOKEN = new RegExp(`^-?0(?:\\.0+)?$`)

/** A `<ratio>`, as `aspect-ratio` takes one — `16/9`. */
const CSS_RATIO_TOKEN = new RegExp(`^${NUMBER}/${NUMBER}$`)

/**
 * The properties whose value grammar admits a bare `<number>` or `<integer>`,
 * from those properties' own specs.
 *
 * @apiNote CSS defines a finite set of such properties, so enumerating them is
 * safe where enumerating characters is not; a property missing here reds a
 * legitimate utility and the red names the property to add.
 */
const UNITLESS_NUMBER_PROPERTIES = [
  'aspect-ratio',
  'border-image-outset',
  'border-image-slice',
  'border-image-width',
  'column-count',
  'columns',
  'fill-opacity',
  'flex',
  'flex-grow',
  'flex-shrink',
  'font-size-adjust',
  'font-weight',
  'grid-column',
  'grid-column-end',
  'grid-column-start',
  'grid-row',
  'grid-row-end',
  'grid-row-start',
  'line-height',
  'opacity',
  'order',
  'orphans',
  'scale',
  'stroke-opacity',
  'stroke-width',
  'tab-size',
  'widows',
  'z-index',
  'zoom',
]

/**
 * The value functions an arbitrary utility may name — the CSS math, grid-track,
 * colour and gradient functions, plus the substitution functions Tailwind's own
 * output uses.
 *
 * @apiNote a name off this list is a finding: `minmaxx(0,1fr)` compiles verbatim
 * exactly as `720pxx` does, so admitting any identifier before a bracket lets it
 * through. The colour and gradient families are one CSS-Color-4 family, without
 * which `bg-[#fff]` and `shadow-[0_1px_2px_rgba(0,0,0,.1)]` are findings.
 */
const CSS_VALUE_FUNCTIONS = [
  'calc',
  'clamp',
  'color',
  'color-mix',
  'conic-gradient',
  'env',
  'fit-content',
  'hsl',
  'hsla',
  'hwb',
  'lab',
  'lch',
  'linear-gradient',
  'max',
  'min',
  'minmax',
  'oklab',
  'oklch',
  'radial-gradient',
  'repeat',
  'repeating-conic-gradient',
  'repeating-linear-gradient',
  'repeating-radial-gradient',
  'rgb',
  'rgba',
  'url',
  'var',
]

/**
 * A hex colour, in the lengths CSS Color 4 defines — `#fff`, `#ffff`,
 * `#ffffff`, `#ffffff80`.
 *
 * @apiNote a shape, not a list: `#f0f0f0` cannot be enumerated in advance, and
 * the length constraint is what keeps `#fffff` a finding.
 */
const CSS_HEX_COLOUR = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/

/**
 * A quoted `<string>`, as `content-['']` compiles to.
 *
 * @implNote a string containing whitespace is split by `VALUE_ATOM` and so is
 * not recognised; teaching the atom splitter to respect quotes costs the
 * `calc()` handling below.
 */
const CSS_STRING = /^"[^"]*"$|^'[^']*'$/

/** The `!important` flag, part of a declaration's value as CSS parses it. */
const CSS_IMPORTANT = /^!important$/i

/**
 * The `<color>` keywords, as distinct from a named colour: these two have no hex
 * equivalent, so a stylesheet reaches for them by name.
 */
const CSS_COLOUR_KEYWORDS = ['currentcolor', 'transparent']

/**
 * The `<position>` and gradient-line vocabulary.
 *
 * `linear-gradient(to right, …)` carries `to` and a side keyword as ordinary
 * value tokens.
 */
const CSS_POSITION_KEYWORDS = ['bottom', 'center', 'left', 'right', 'to', 'top']

/**
 * The keyword values a length or track-size position accepts.
 *
 * Kept short and spec-derived, like the unit list, so a typo (`autoo`) is still
 * a finding.
 */
const CSS_VALUE_KEYWORDS = ['auto', 'inherit', 'initial', 'max-content', 'min-content', 'revert', 'unset']

/** The arithmetic operators a `calc()` expression is written with. */
const CSS_MATH_OPERATORS = ['+', '-', '*', '/']

/** A custom-property name, as `var()` names one. */
const CUSTOM_PROPERTY = /^--[a-zA-Z0-9-]+$/

/**
 * A value split into the smallest pieces the grammar judges: a word, or one of
 * the punctuation marks that structure a function call.
 *
 * @implNote `calc(100% - 2rem)` carries whitespace inside one value, so
 * whitespace alone cannot split it, and keeping the brackets as atoms preserves
 * which word was a function name.
 */
const VALUE_ATOM = /[^\s,()]+|[(),]/g

/** One declaration of a compiled rule: the property it sets, and its value. */
interface CssDeclaration {
  readonly property: string
  readonly value: string
}

/**
 * The declarations in `declarations`, in order, each split into its property and
 * its value.
 *
 * The property is kept because CSS value grammar is per-property: `720` is a
 * valid `z-index` and not a valid `max-width`.
 *
 * @implNote each `;`-separated declaration is split at its first colon, so
 * `size-[10px]`, which compiles to `width: 10px; height: 10px`, yields two pairs
 * rather than one value no CSS grammar accepts.
 */
function declaredDeclarations(declarations: string): CssDeclaration[] {
  return declarations
    .split(';')
    .map((declaration) => declaration.trim())
    .filter((declaration) => declaration.includes(':'))
    .map((declaration) => ({
      property: declaration.slice(0, declaration.indexOf(':')).trim(),
      value: declaration.slice(declaration.indexOf(':') + 1).trim(),
    }))
}

/**
 * The same declarations reduced to their values, for a caller asserting what a
 * utility paints rather than judging it.
 */
export function declaredValues(declarations: string): string[] {
  return declaredDeclarations(declarations).map((declaration) => declaration.value)
}

/**
 * Every token of `declarations` that is not a well-formed CSS value, in the
 * order they appear — empty when the whole block is well-formed.
 *
 * The judge every arbitrary-value guard shares, returning the offending text so
 * a red names what it objected to.
 */
export function illFormedValueTokens(declarations: string): string[] {
  return declaredDeclarations(declarations).flatMap(illFormedTokensOfDeclaration)
}

function illFormedTokensOfDeclaration({ property, value }: CssDeclaration): string[] {
  const atoms = [...value.matchAll(VALUE_ATOM)].map((match) => match[0])
  const illFormed: string[] = []
  let depth = 0

  atoms.forEach((atom, index) => {
    if (atom === '(') {
      depth += 1
      return
    }
    if (atom === ')') {
      depth -= 1
      return
    }
    if (atom === ',') return
    // A word immediately followed by `(` is a function name, not a value.
    if (atoms[index + 1] === '(') {
      if (!CSS_VALUE_FUNCTIONS.includes(atom.toLowerCase())) illFormed.push(atom)
      return
    }
    // Inside a function the function's own grammar governs, not the property's,
    // and every function on the list above takes bare numbers: `calc(x * 4)`,
    // `repeat(3, 1fr)`, `rgba(0,0,0,.1)`. Judging those against the property
    // reds `mt-4` — which compiles to `calc(var(--spacing) * 4)` — on every
    // spacing utility in the app.
    const insideFunction = depth > 0
    if (!isWellFormedValueAtom(atom, property, insideFunction)) illFormed.push(atom)
  })

  return illFormed
}

function isWellFormedValueAtom(atom: string, property: string, insideFunction: boolean): boolean {
  const word = atom.toLowerCase()
  if (CSS_NUMBER_TOKEN.test(atom)) {
    return CSS_ZERO_TOKEN.test(atom) || insideFunction || admitsBareNumber(property)
  }
  if (CSS_RATIO_TOKEN.test(atom)) return property === 'aspect-ratio'
  return (
    CSS_DIMENSION_TOKEN.test(atom) ||
    CSS_HEX_COLOUR.test(atom) ||
    CSS_STRING.test(atom) ||
    CSS_IMPORTANT.test(atom) ||
    CSS_VALUE_KEYWORDS.includes(word) ||
    CSS_COLOUR_KEYWORDS.includes(word) ||
    CSS_POSITION_KEYWORDS.includes(word) ||
    CSS_MATH_OPERATORS.includes(atom) ||
    CUSTOM_PROPERTY.test(atom)
  )
}

/**
 * Whether `property`'s value grammar admits a bare number: one of the properties
 * listed above, or any custom property.
 *
 * @apiNote CSS gives `--*` no value grammar at all, and Tailwind writes half its
 * output through one (`--tw-leading: 1.5`). Only the bare-number rule is relaxed
 * for a custom property; a typo'd unit or function name inside one is still a
 * finding.
 */
function admitsBareNumber(property: string): boolean {
  return property.startsWith('--') || UNITLESS_NUMBER_PROPERTIES.includes(property)
}

async function liftedUtilityCss(
  candidates: string[],
  pseudo: string,
  source?: string,
): Promise<string> {
  const css = await compileUtilities(candidates, source)
  const themeValues = declaredTokens(css)

  return candidates
    .map((candidate) => {
      const rule = rulePattern(candidate, pseudo).exec(css)
      return rule
        ? `.${escapedSelector(candidate)} {${resolveVarChain(rule[1], themeValues)}}`
        : ''
    })
    .join('\n')
}

/**
 * How many `var()` hops a resolution follows before giving up.
 *
 * @apiNote a token that aliases itself, directly or round a ring, never reaches
 * a literal. The cap turns that into a reported failure rather than a hang.
 */
export const MAX_VAR_HOPS = 10

/**
 * Thrown when `var()` resolution spends its whole hop budget and the value is
 * still changing — a token that aliases round a ring, in practice.
 *
 * @apiNote reporting exhaustion rather than returning the half-resolved value is
 * what makes the cap observable: a caller holding a returned value knows it is
 * fully resolved.
 */
export class VarHopsExhaustedError extends Error {
  constructor(value: string) {
    super(`var() resolution gave up on \`${value}\` after ${MAX_VAR_HOPS} hops`)
    this.name = 'VarHopsExhaustedError'
  }
}

/**
 * `value` with every `var(--token)` it names replaced by that token's declared
 * value.
 *
 * @implNote substitution is followed to a fixed point, so an alias of an alias
 * reaches its literal. A token unknown to `declared` is left as written.
 *
 * @apiNote both readers of the compiled stylesheet resolve indirection through
 * this one helper — the rules lifted into jsdom, which resolve no custom
 * property, and the token-value lookup a test compares against a hex — so the
 * two cannot resolve to different depths. A token unknown to `declared` is a
 * fixed point rather than exhaustion, so it is returned as written and never
 * raises `VarHopsExhaustedError`.
 * @throws VarHopsExhaustedError when the value is still changing after
 * `MAX_VAR_HOPS` hops
 */
export function resolveVarChain(value: string, declared: ReadonlyMap<string, string>): string {
  let resolved = value
  // One pass more than the budget: the last permitted hop's substitution has to
  // be followed by a pass that changes nothing before the value is a fixed
  // point. Stopping at the budget reports exhaustion while carrying a fully
  // resolved literal, and caps the real budget one hop short.
  for (let hop = 0; hop <= MAX_VAR_HOPS; hop += 1) {
    const next = resolved.replace(
      /var\((--[a-z0-9-]+)\)/g,
      (whole, name: string) => declared.get(name) ?? whole,
    )
    if (next === resolved) return resolved
    resolved = next
  }
  throw new VarHopsExhaustedError(resolved)
}

let defaultTokens: ReadonlyMap<string, string> | undefined

/**
 * `main.css`'s declarations, read and parsed once for the whole test run.
 *
 * @implNote only the default source is memoised: a caller passing its own source
 * is compiling a variant precisely because it differs.
 */
function defaultDeclaredTokens(): ReadonlyMap<string, string> {
  defaultTokens ??= declaredTokens(readMainCss())
  return defaultTokens
}

/**
 * `name`'s declared value out of `declared`, looked up by exact name and
 * resolved through `resolveVarChain` to a literal.
 *
 * The lookup-and-resolve rule both readers of a declaration map share, so
 * neither keys its lookup differently nor resolves to a different depth.
 *
 * @param reportAbsent how this caller reports a token the map does not declare —
 * the module throws, a spec fails an expectation
 * @throws VarHopsExhaustedError when the token's aliases never reach a literal
 */
export function resolvedTokenValue(
  declared: ReadonlyMap<string, string>,
  name: string,
  reportAbsent: (name: string) => never,
): string {
  const value = declared.get(name)
  if (value === undefined) return reportAbsent(name)
  return resolveVarChain(value, declared)
}

/**
 * The literal a `@theme` token declares in the stylesheet, with any `var()`
 * alias followed through to that literal.
 *
 * @apiNote the stylesheet is read as text and nothing is compiled. A caller
 * comparing paint read out of jsdom against a design colour therefore gets a
 * literal, rather than an indirection such as `--color-danger`.
 *
 * @param source the stylesheet to read declarations from, omitted meaning the
 * app's real `main.css`, parsed once per run
 * @throws Error `<name> is not declared in the stylesheet` when `source` does
 * not declare the token — the wording is pinned by a case in
 * `themeTokens.spec.ts`
 * @throws VarHopsExhaustedError when its aliases never reach a literal
 */
export function declaredThemeValue(name: string, source?: string): string {
  const declared = source === undefined ? defaultDeclaredTokens() : declaredTokens(source)
  return resolvedTokenValue(declared, name, (missing) => {
    throw new Error(`${missing} is not declared in the stylesheet`)
  })
}
