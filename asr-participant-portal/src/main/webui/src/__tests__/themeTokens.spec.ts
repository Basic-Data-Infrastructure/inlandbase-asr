import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it, vi } from 'vitest'

import {
  MAIN_CSS,
  MAX_VAR_HOPS,
  SOURCE_ROOTS,
  VarHopsExhaustedError,
  compileUtilities,
  declaredThemeValue,
  declaredTokens,
  compiledUtilityCss,
  hoverUtilityCss,
  resolveVarChain,
  readMainCss,
  resolvedTokenValue,
} from './tailwindCss'

// Real implementations, wrapped as spies: the default-source memo is only
// observable as a count of stylesheet reads, and every other case in this file
// needs the filesystem to answer for real.
vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>()
  return { ...actual, readFileSync: vi.fn(actual.readFileSync) }
})

/**
 * The structural guard on the `@theme` palette.
 *
 * @apiNote a Tailwind v4 colour utility whose theme token is undefined
 * generates no rule at all, so the element renders unstyled. Nothing fails,
 * nothing warns, and a class-name assertion still passes. Rather than guess
 * which names are tokens, the guard asks Tailwind itself: compile the real
 * `main.css` over every candidate found in the sources
 * and name the ones that produce no CSS. A token added to `@theme` is picked up
 * automatically, and a new use site of an undefined one fails here. A spec that
 * compiles the real utility CSS catches the same defect, for the handful of
 * utilities it names — `StatusChip.spec.ts` and the participant
 * `SystemDetailView.spec.ts` both do — but this guard is the only one that
 * covers every use site, which is why it must not be deleted in favour of
 * those. The palette is the motive, not the limit of the verdict:
 * `UTILITY_PREFIXES` was chosen for the colour utilities the guard exists for,
 * but the candidate pattern built from it also admits utilities that resolve no
 * colour token at all — `border-t-2`, `ring-offset-2`, `divide-y-2`, and the
 * `bg-opacity-90` that Tailwind v4 removed and the suite below pins. Every one
 * of them is reported the same way: admitted, compiled, and named if it
 * generates no rule. That is a deliberate superset — a class that paints
 * nothing is worth catching whichever family it belongs to — so a failure here
 * naming a non-colour utility is this guard working, not a misfire.
 * @implNote those two specs are spelled out by filename on purpose: a reader
 * can open them and check the softened claim above, which a vaguer "some specs
 * do" would leave uncheckable. Nothing enforces the names, so treat them as the
 * examples they are — the paint-reading specs are the ones that import
 * `src/__tests__/tailwindCss.ts` (as `@/__tests__/tailwindCss`); this file
 * reaches it as `./tailwindCss`, so search for the module by path, not by
 * either specifier alone.
 */

/**
 * The utility prefixes the guard scans for.
 *
 * @apiNote each one normally resolves a `--color-<name>` theme token, which is
 * why they were chosen. The pattern below widens that to any utility they can
 * start, colour or not.
 */
const UTILITY_PREFIXES = [
  'bg',
  'text',
  'border',
  'ring',
  'fill',
  'stroke',
  'divide',
  'outline',
  'from',
  'via',
  'to',
  'shadow',
  'accent',
  'decoration',
  'caret',
  'placeholder',
]

/**
 * Candidates in one source — every utility one of the prefixes can start, not
 * only the colour ones.
 *
 * @implNote arbitrary values (`bg-[#fff]`, `text-[13px]`) and plain numeric
 * scales (`border-2`) never resolve a `--color-*` token. The pattern excludes
 * them itself, by requiring the first segment after the prefix to start with a
 * letter.
 *
 * A later segment may be numeric, so a utility v4 removed —
 * `bg-opacity-90` — is reported as generating no rule instead of slipping past
 * the pattern unexamined. The leading lookbehind stops the tail of a longer
 * utility matching on its own: without it `bg-accent-soft` also yields a
 * phantom `accent-soft`.
 */
const CANDIDATE_PATTERN = new RegExp(
  `(?<![\\w-])(?:${UTILITY_PREFIXES.join('|')})-(?:[a-z][a-z0-9]*)(?:-[a-z0-9]+)*(?![\\w-])`,
  'g',
)

/**
 * Bare (unhyphenated) Tailwind utilities that legitimately share a class
 * string with the hyphenated ones. Listed so a token carrying no `-`, `:` or
 * `[` is still recognised as a class — see `classLike`.
 */
const BARE_UTILITIES = new Set([
  'flex',
  'grid',
  'block',
  'inline',
  'hidden',
  'relative',
  'absolute',
  'fixed',
  'sticky',
  'static',
  'contents',
  'truncate',
  'italic',
  'underline',
  'uppercase',
  'lowercase',
  'capitalize',
  'invisible',
  'visible',
  'container',
  'transition',
  'transform',
  'rounded',
  'border',
  'shadow',
  'ring',
  'outline',
  'group',
  'peer',
  'table',
  'antialiased',
])

const CLASS_TOKEN = /^[a-z0-9!:./[\]#()%_-]+$/

/** A token is class-like if it is a bare utility or carries a `-`, `:` or `[`. */
function classLike(token: string): boolean {
  if (!CLASS_TOKEN.test(token)) return false
  return BARE_UTILITIES.has(token) || /[-:[]/.test(token)
}

/**
 * The class-like tokens of every quoted segment in a source.
 *
 * Scanning whole files instead turns prose into candidates: a comment about an
 * "accent-insensitive" sort matches the utility pattern and can never resolve.
 *
 * @implNote comments are therefore stripped, and each token of a quoted segment
 * is admitted on its own merits — so an unrecognised neighbour such as `shrink`
 * costs nothing but itself and never takes its colour utilities down with it. A
 * prose word spelled exactly like a colour utility ("text-selection") is
 * indistinguishable from a use site by inspection; it is excluded by scope
 * instead — `sourceFiles` skips `__tests__`, where such wording lives, at the
 * documented cost recorded there — rather than by a per-segment heuristic that
 * would drop real class strings with it.
 */
function classStrings(source: string): string[] {
  const withoutComments = source
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/(^|[^:])\/\/.*$/gm, '$1 ')
  return [...withoutComments.matchAll(/(["'`])([^"'`\n]*)\1/g)]
    .map((match) => match[2].trim())
    .filter((segment) => segment.length > 0)
    .flatMap((segment) => segment.split(/\s+/).filter(classLike))
}

/**
 * The candidates one source's class strings use — every utility one of the
 * prefixes can start, colour or not.
 */
function candidatesIn(source: string): string[] {
  return classStrings(source).flatMap((token) => token.match(CANDIDATE_PATTERN) ?? [])
}

/**
 * The `.vue` and `.ts` files anywhere under `dir`, minus `node_modules` and
 * `__tests__`.
 *
 * Called on `src`, that is the shipped use sites and the guard's whole scope.
 *
 * @apiNote skipping `__tests__` is a deliberate coverage trade-off, not an
 * oversight. It buys the guard its freedom from false positives: a spec names
 * undefined tokens deliberately (`bg-status-nonexistent`, below) and writes
 * prose spelled exactly like a utility, and neither can be told from a real use
 * site by inspection. What it costs is precise and worth stating: a colour
 * utility that appears in a spec alone is unguarded, so deleting its token from
 * `main.css` while the spec still names it goes unnoticed here. That is
 * accepted because a spec-only utility paints nothing a user sees; the moment
 * it also appears in a component, this guard covers it again.
 */
function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) {
      return entry === 'node_modules' || entry === '__tests__' ? [] : sourceFiles(path)
    }
    return /\.(vue|ts)$/.test(entry) ? [path] : []
  })
}

/**
 * The candidates that generate no CSS rule at all — the guard's verdict, and
 * it covers every admitted candidate rather than only the colour ones.
 */
async function unstyled(candidates: string[]): Promise<string[]> {
  const css = await compileUtilities(candidates)
  // Match the candidate's own RULE, never a bare substring: `bg-surface` is
  // a prefix of `bg-surface-muted`, so a substring test reports a token as
  // styled on the strength of a longer sibling's rule and walks straight
  // past the defect this guard exists to catch. The palette is full of such
  // pairs (text-ink / text-ink-secondary, border-line / border-line-strong).
  // CANDIDATE_PATTERN admits only [a-z0-9-], so nothing needs escaping.
  return candidates.filter((candidate) => !new RegExp(`\\.${candidate}\\s*\\{`).test(css))
}

/**
 * One `@theme` token's value, with any `var()` indirection followed through.
 *
 * @implNote declarations are read by the parser both readers share, and
 * indirection by the resolver they share, to a fixed point. This path and the
 * injected-CSS path can therefore neither reach different tokens nor resolve to
 * different depths.
 *
 * Resolution to a fixed point happens here rather than in the assertion, so an
 * alias of an alias reaches its literal instead of surfacing a half-resolved
 * `var()` the caller then compares against a hex.
 *
 * @apiNote Tailwind prunes theme variables no generated rule needs, so
 * `candidates` has to name a utility that reaches every token the assertion
 * reads. Reaching it through an alias is enough: Tailwind follows the `var()`
 * dependency and emits the base token too, so a base needs its own utility only
 * when no candidate aliases it.
 */
async function themeValue(name: string, candidates: string[], source?: string): Promise<string> {
  const css = await compileUtilities(candidates, source)

  return resolvedTokenValue(declaredTokens(css), name, (missing) =>
    // This path's own way of reporting an absent token: a spec reports it as a
    // failed expectation, where the helper module's own caller throws. The
    // shared helper decides nothing about that; it only looks up and resolves.
    expect.fail(`${missing} is not declared in the compiled stylesheet`),
  )
}

/**
 * Tokens that name a role rather than a colour, and take their value from the
 * token that owns it. Restating the base's literal instead lets the two drift
 * apart silently, which is the whole failure the alias exists to prevent.
 */
describe('aliased theme colour tokens', () => {
  // Only the two ALIASES. Their bases (`--color-ink`, `--color-status-rejected`)
  // are emitted with them because Tailwind follows the `var()` dependency, so
  // naming `text-ink` and `text-status-rejected` here would add nothing.
  const ALIAS_CANDIDATES = ['text-ink-active', 'text-danger']

  // A pair of tokens aliasing each other, so no hop budget ever reaches a
  // literal. Both var()-resolution paths are exercised against the SAME ring:
  // the two cases below only mean "the paths agree" while the fixture is one.
  const ALIAS_RING = '--color-loop-a: var(--color-loop-b);\n  --color-loop-b: var(--color-loop-a);'

  it('gives the active ink the same value as the ink it intensifies', async () => {
    expect(await themeValue('--color-ink-active', ALIAS_CANDIDATES)).toBe(
      await themeValue('--color-ink', ALIAS_CANDIDATES),
    )
  })

  it('gives danger the same value as the rejected status it reuses', async () => {
    expect(await themeValue('--color-danger', ALIAS_CANDIDATES)).toBe(
      await themeValue('--color-status-rejected', ALIAS_CANDIDATES),
    )
  })

  /** `main.css` with one extra declaration spliced into `@theme`. */
  function withExtraToken(declaration: string): string {
    const source = readMainCss()
    const anchor = '--color-ink-active: var(--color-ink);'
    const spliced = source.replace(anchor, `${anchor}\n  ${declaration}`)
    expect(spliced, 'the splice anchor was not found in main.css').not.toBe(source)
    return spliced
  }

  it('follows an alias of an alias down to the literal', async () => {
    // No token in `main.css` chains today. Resolving in a single pass would
    // hand the caller a string still holding `var(--color-ink)`, which then
    // fails an equality assertion for a reason that has nothing to do with the
    // relationship under test.
    const chained = withExtraToken('--color-ink-strongest: var(--color-ink-active);')

    expect(await themeValue('--color-ink-strongest', ['text-ink-strongest'], chained)).toBe(
      '#2b2f3a',
    )
  })

  it('resolves a chained alias to a literal on the injected-CSS path too', async () => {
    // The injected path substitutes the same theme values, and used to do it in
    // a single pass of its own — so a chain reached `var(--color-ink-active)`
    // and jsdom, which never resolves a custom property, painted nothing.
    const chained = withExtraToken('--color-ink-strongest: var(--color-ink-active);')

    const resting = await compiledUtilityCss(['bg-ink-strongest'], chained)
    const hovered = await hoverUtilityCss(['hover:bg-ink-strongest'], chained)

    expect(resting).toContain('#2b2f3a')
    expect(resting).not.toContain('var(')
    expect(hovered).toContain('#2b2f3a')
    expect(hovered).not.toContain('var(')
  })

  it('gives up on a ring of aliases on the injected-CSS path instead of looping', async () => {
    const ring = withExtraToken(ALIAS_RING)

    // The shared resolver's hop cap has to reach this path too, and it reports
    // exhaustion rather than handing jsdom a value it can never resolve.
    await expect(compiledUtilityCss(['bg-loop-a'], ring)).rejects.toThrow(VarHopsExhaustedError)
  })

  it('reports exhaustion on a token that aliases round a ring', async () => {
    const ring = withExtraToken(ALIAS_RING)

    // Exhaustion is reported, not returned: a single-pass resolver hands back a
    // string still holding `var(` and throws nothing, so this assertion is what
    // tells the two implementations apart. The message names the value it gave
    // up on and the hop budget it spent, so a raised cap is visible in the
    // failure rather than needing a reader of this file to know MAX_VAR_HOPS.
    await expect(themeValue('--color-loop-a', ['text-loop-a'], ring)).rejects.toThrow(
      new RegExp(`var\\(--color-loop-[ab]\\).*${MAX_VAR_HOPS} hops`),
    )
  })

  it('reads an aliased token straight from the stylesheet down to its literal', () => {
    // The lookup the paint-reading specs use compiles nothing, so it has to
    // follow the alias itself: `--color-danger` is declared as a `var()` and a
    // caller comparing it against a hex sees a colour, not an indirection.
    expect(declaredThemeValue('--color-danger')).toBe(declaredThemeValue('--color-status-rejected'))
    expect(declaredThemeValue('--color-danger')).toMatch(/^#[0-9a-f]{6}$/)
  })

  it('does not read a token whose name merely ends with the one asked for', () => {
    // The shadowing name has to END WITH the whole declaration text being
    // searched for, `--color-ink:` — not merely with the token name. That is
    // why it is `--brand--color-ink` and not `--color-dark-ink`: the latter
    // does not contain the substring `--color-ink:` at all, so an unanchored
    // search walks past it and the case proves nothing.
    //
    // Spliced BEFORE the token it shadows, so an unanchored search reaches it
    // first. Pre-change, `new RegExp('--color-ink:\\s*([^;{}]+);')` returns
    // `#111111` here; the exact-name map returns `#2b2f3a`.
    const source = readMainCss()
    const shadowed = source.replace(
      '--color-ink: #2b2f3a;',
      '--brand--color-ink: #111111;\n  --color-ink: #2b2f3a;',
    )
    expect(shadowed, 'the splice anchor was not found in main.css').not.toBe(source)
    expect(
      new RegExp('--color-ink:\\s*([^;{}]+);').exec(shadowed)?.[1],
      'the splice no longer shadows an unanchored search, so this case proves nothing',
    ).toBe('#111111')

    expect(declaredThemeValue('--color-ink', shadowed)).toBe('#2b2f3a')
    expect(declaredThemeValue('--brand--color-ink', shadowed)).toBe('#111111')
  })

  it('spends its whole hop budget before reporting exhaustion', () => {
    // A chain resolving on the LAST permitted hop is fully resolved, not
    // exhausted: the fixed point has to be re-checked once more after the final
    // substitution, or the effective budget is silently one hop short of
    // MAX_VAR_HOPS and a deepening chain throws while carrying its own answer.
    const chain = new Map(
      Array.from({ length: MAX_VAR_HOPS }, (_, link) => [
        `--link-${link}`,
        link === MAX_VAR_HOPS - 1 ? '#fff' : `var(--link-${link + 1})`,
      ]),
    )

    expect(resolveVarChain('var(--link-0)', chain)).toBe('#fff')
  })

  it('reports exhaustion on a chain one hop deeper than the budget', () => {
    const chain = new Map(
      Array.from({ length: MAX_VAR_HOPS + 1 }, (_, link) => [
        `--link-${link}`,
        link === MAX_VAR_HOPS ? '#fff' : `var(--link-${link + 1})`,
      ]),
    )

    expect(() => resolveVarChain('var(--link-0)', chain)).toThrow(VarHopsExhaustedError)
  })

  it('resolves a colour aliasing a non-colour property alike on both paths', async () => {
    // A `@theme` colour may alias a custom property that is not itself named
    // `--color-*`. Both var()-resolution paths have to see that declaration, so
    // they must read declarations through ONE grammar: a path narrowed to
    // `--color-*` cannot see `--brand-accent` and hands back a `var()` its
    // caller then compares against a hex.
    const viaNonColour = withExtraToken(
      '--brand-accent: #2b2f3a;\n  --color-via-noncolour: var(--brand-accent);',
    )

    const injected = await compiledUtilityCss(['bg-via-noncolour'], viaNonColour)

    expect(await themeValue('--color-via-noncolour', ['text-via-noncolour'], viaNonColour)).toBe(
      '#2b2f3a',
    )
    expect(injected).toContain('#2b2f3a')
    expect(injected).not.toContain('var(')
  })

  it('moves an alias when its base token changes', async () => {
    const source = readMainCss()
    const repainted = source.replace('--color-ink: #2b2f3a;', '--color-ink: #0f0f0f;')
    expect(repainted, 'the base token declaration was not found to repaint').not.toBe(source)

    expect(await themeValue('--color-ink-active', ALIAS_CANDIDATES, repainted)).toBe('#0f0f0f')
  })
})

describe('the default-source declaration map', () => {
  /** How many times `main.css` has been read from disk so far. */
  function mainCssReads(): number {
    return vi.mocked(readFileSync).mock.calls.filter((call) => call[0] === MAIN_CSS).length
  }

  it('is parsed at most once however often it is asked for', () => {
    // Every paint-reading spec calls this once per token per assertion, so
    // re-reading and re-parsing the whole stylesheet each time is pure cost.
    const before = mainCssReads()

    declaredThemeValue('--color-ink')
    declaredThemeValue('--color-danger')
    declaredThemeValue('--color-ink-active')

    expect(mainCssReads() - before).toBeLessThanOrEqual(1)
  })

  it('is bypassed by an explicit source, which is never cached in its place', () => {
    // A memo keyed too broadly would answer an explicit source from the cached
    // default, or poison the default with the explicit source's values.
    const repainted = readMainCss().replace(
      '--color-ink: #2b2f3a;',
      '--color-ink: #0f0f0f;',
    )
    expect(repainted, 'the base token declaration was not found to repaint').not.toBe(
      readMainCss(),
    )

    expect(declaredThemeValue('--color-ink', repainted)).toBe('#0f0f0f')
    expect(declaredThemeValue('--color-ink')).toBe('#2b2f3a')
  })
})

describe('looking a token up and resolving it', () => {
  /**
   * A reporter told apart by its type from any throw the helper might do itself.
   *
   * @apiNote it has to be a class, because `toThrow(anErrorInstance)` matches
   * on message text alone. A bare `Error` would also accept a throw the helper
   * itself made with the same wording, leaving the discrimination this case
   * claims nominal.
   */
  class ReportedAbsence extends Error {}

  const REPORTED = new ReportedAbsence('the caller reported the absence')

  /** This case's own absence reporting, in place of a rule the helper owns. */
  function absent(): never {
    throw REPORTED
  }

  it('answers by exact name, never by a name that merely ends with it', () => {
    // The shadowing key is listed FIRST, so a lookup that scans rather than
    // keys reaches it before the token asked for.
    const declared = new Map([
      ['--brand--color-ink', '#111111'],
      ['--color-ink', '#2b2f3a'],
    ])

    expect(resolvedTokenValue(declared, '--color-ink', absent)).toBe('#2b2f3a')
    expect(resolvedTokenValue(declared, '--brand--color-ink', absent)).toBe('#111111')
  })

  it('follows an alias of an alias down to the literal', () => {
    // Lookup alone would hand the caller `var(--color-ink-active)`; resolving in
    // a single pass would hand it `var(--color-ink)`. Both are indirections a
    // caller then compares against a hex, so narrowing the resolve step in
    // either path means editing this helper and reddening this case.
    const declared = new Map([
      ['--color-ink-strongest', 'var(--color-ink-active)'],
      ['--color-ink-active', 'var(--color-ink)'],
      ['--color-ink', '#2b2f3a'],
    ])

    expect(resolvedTokenValue(declared, '--color-ink-strongest', absent)).toBe('#2b2f3a')
  })

  it('lets exhaustion out of a ring of aliases rather than returning a var()', () => {
    const declared = new Map([
      ['--color-loop-a', 'var(--color-loop-b)'],
      ['--color-loop-b', 'var(--color-loop-a)'],
    ])

    expect(() => resolvedTokenValue(declared, '--color-loop-a', absent)).toThrow(
      VarHopsExhaustedError,
    )
  })

  it('leaves an absent token to the caller to report', () => {
    // The helper owns lookup and resolution ONLY. Reporting is the caller's,
    // which is what lets the module throw and a spec fail an expectation
    // without either of them owning a lookup rule of its own.
    expect(() => resolvedTokenValue(new Map(), '--color-absent', absent)).toThrow(ReportedAbsence)
  })

  it('reports an undeclared token itself when the module is the caller', () => {
    // The module's own half of that split: since the reporting moved behind a
    // callback (COMP-783), nothing else exercises the throw `declaredThemeValue`
    // documents — a silent `undefined` handed back instead would go unnoticed.
    // Asserted against an explicit source that omits the token, so the case does
    // not depend on main.css never gaining that name.
    const source = `@theme {
  --color-ink: #2b2f3a;
}`

    expect(() => declaredThemeValue('--color-absent', source)).toThrow(
      '--color-absent is not declared in the stylesheet',
    )
  })
})

describe('declared token parsing', () => {
  it('maps every declared custom property by exact name, colour or not', () => {
    const source = `@theme {
  --color-ink: #2b2f3a;
  --brand-accent: #2b2f3a;
  --color-via-noncolour: var(--brand-accent);
  --brand--color-ink: #111111;
}`

    // `--brand-accent` is the one that matters: a grammar narrowed to
    // `--color-*` drops it, and the colour aliasing it then never reaches a
    // literal. `--brand--color-ink` pins the exact-name keying that an
    // unanchored per-token search loses.
    expect([...declaredTokens(source)]).toEqual([
      ['--color-ink', '#2b2f3a'],
      ['--brand-accent', '#2b2f3a'],
      ['--color-via-noncolour', 'var(--brand-accent)'],
      ['--brand--color-ink', '#111111'],
    ])
  })

  it('does not see a final declaration written without its semicolon', () => {
    // A KNOWN BOUND of the grammar, pinned so widening it is a deliberate edit
    // rather than an accident. Why it costs the suite nothing is on
    // `declaredTokens`, where the bound itself is documented.
    const source = `@theme {
  --a: #fff;
  --b: #000
}`

    expect([...declaredTokens(source)]).toEqual([['--a', '#fff']])
  })
})

describe('theme colour tokens', () => {
  it('generates a rule for every admitted candidate the sources use', async () => {
    const candidates = new Set<string>()
    for (const file of SOURCE_ROOTS.flatMap(sourceFiles)) {
      for (const candidate of candidatesIn(readFileSync(file, 'utf8'))) {
        candidates.add(candidate)
      }
    }

    expect(await unstyled([...candidates])).toEqual([])
  })

  it('collects only shipped sources, never a spec', () => {
    const files = SOURCE_ROOTS.flatMap(sourceFiles)

    // Non-empty first: every assertion below holds vacuously over no files, and
    // a scope that silently collected nothing would leave the guard green while
    // guarding nothing at all.
    expect(files.length).toBeGreaterThan(0)
    expect(files.filter((path) => !/\.(vue|ts)$/.test(path))).toEqual([])
    expect(files.filter((path) => path.includes('__tests__'))).toEqual([])
  })

  it('yields the colour utilities of a class string that mixes in bare utilities', () => {
    // Two of these five tokens are unlisted (`shrink`, `grow`). Every token is
    // judged on its own, so no proportion of unrecognised neighbours can drop
    // the colour utility beside them.
    const source = '<span class="shrink grow basis-0 self-center bg-status-approved-soft">'

    expect(candidatesIn(source)).toEqual(['bg-status-approved-soft'])
  })

  it('yields nothing from an English sentence of ordinary words', () => {
    const source = "it('does not emit close for a drag released on the backdrop')"

    expect(candidatesIn(source)).toEqual([])
  })

  it('reports a utility Tailwind v4 removed rather than skipping it', async () => {
    const source = '<button class="bg-status-rejected text-white hover:bg-opacity-90">'

    expect(await unstyled(candidatesIn(source))).toEqual(['bg-opacity-90'])
  })

  it('reports an undefined colour token sitting beside a bare utility', async () => {
    const source = '<span class="shrink rounded-[9px] bg-status-nonexistent">'

    expect(await unstyled(candidatesIn(source))).toEqual(['bg-status-nonexistent'])
  })
})
