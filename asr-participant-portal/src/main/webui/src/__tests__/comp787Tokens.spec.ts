import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import {
  ADMIN_PORTAL_SRC,
  ADMIN_SRC,
  PARTICIPANT_PORTAL_SRC,
  SHARED_SRC,
  compiledDeclarations,
  readMainCss,
} from './tailwindCss'

/**
 * COMP-787: the geometry/type token table landed into `main.css`'s `@theme`
 * (radii, type scale, mono scale, leading, tracking), plus the plain-CSS
 * control/spacing properties on `:root`.
 *
 * Reuses `tailwindCss.ts`'s real-compiler machinery (built for
 * `themeTokens.spec.ts`'s colour guard). An undeclared `@theme` token
 * compiles to no rule at all, so the class name being present proves nothing.
 *
 * @implNote a `@theme` utility compiles to `property: var(--token)`, not the
 * inlined literal. Each case asserts the rule references the expected custom
 * property, and that `main.css` declares that property at the expected value.
 */

const MAIN_CSS_SOURCE = readMainCss()

/** Asserts `main.css` declares `--property: value;` verbatim. */
function expectDeclared(property: string, value: string) {
  expect(MAIN_CSS_SOURCE).toContain(`${property}: ${value};`)
}

describe('COMP-787 semantic radii', () => {
  const cases: [utility: string, cssVar: string, value: string][] = [
    ['rounded-mark', '--radius-mark', 'var(--radius-sm)'],
    ['rounded-icon', '--radius-icon', 'var(--radius-lg)'],
    ['rounded-control', '--radius-control', 'var(--radius-lg)'],
    ['rounded-tile', '--radius-tile', 'var(--radius-lg)'],
    ['rounded-row', '--radius-row', 'var(--radius-xl)'],
    ['rounded-card', '--radius-card', 'var(--radius-xl)'],
    ['rounded-modal', '--radius-modal', 'var(--radius-2xl)'],
    ['rounded-pill', '--radius-pill', 'calc(infinity * 1px)'],
  ]

  it.each(cases)('%s compiles to a real declared rule', async (utility, cssVar, value) => {
    const declarations = await compiledDeclarations(utility)
    expect(declarations).not.toBe('')
    expect(declarations).toContain(`border-radius: var(${cssVar})`)
    expectDeclared(cssVar, value)
  })

  it('does not reintroduce a radius name that collides with a Tailwind built-in', () => {
    // Ruled out on COMP-786: these would silently redefine rounded-xs/sm/md/lg
    // and rounded-full (2 existing rounded-md/-lg sites, 27 rounded-full sites
    // found in this repo today — the ticket's own count of 24 is stale).
    for (const doNotImport of ['--radius-xs', '--radius-sm', '--radius-md', '--radius-lg', '--radius-full']) {
      expect(MAIN_CSS_SOURCE).not.toContain(`${doNotImport}:`)
    }
  })

  it('still resolves rounded-md and rounded-lg to Tailwind built-ins, unchanged', async () => {
    expect(await compiledDeclarations('rounded-md')).toContain('border-radius: var(--radius-md)')
    expect(await compiledDeclarations('rounded-lg')).toContain('border-radius: var(--radius-lg)')
    // The vars themselves are Tailwind's own — this project's main.css never
    // declares --radius-md/--radius-lg (pinned above), so these resolve to
    // Tailwind's built-in theme.css values (0.375rem / 0.5rem), unchanged.
  })

  it('still resolves rounded-full to Tailwind`s built-in, unaffected by the new radii', async () => {
    expect(await compiledDeclarations('rounded-full')).toContain('border-radius: calc(infinity * 1px)')
  })
})

describe('elevation tokens', () => {
  it.each([
    ['shadow-menu', '--shadow-menu', 'var(--shadow-lg)'],
    ['shadow-modal', '--shadow-modal', 'var(--shadow-2xl)'],
  ])('%s compiles to a real rule on a Tailwind shadow step', async (utility, cssVar, value) => {
    // Tailwind inlines a shadow token's own var() reference, so the rule names the step itself.
    expect(await compiledDeclarations(utility)).toContain(`--tw-shadow: ${value};`)
    expectDeclared(cssVar, value)
  })

  it('bg-overlay compiles to the modal backdrop colour', async () => {
    expect(await compiledDeclarations('bg-overlay')).toContain('background-color: var(--color-overlay)')
    expectDeclared('--color-overlay', 'rgb(20 22 28 / 0.5)')
  })
})

describe('COMP-787 size-valued type scale', () => {
  const cases: [utility: string, cssVar: string, value: string][] = [
    ['text-hero-title', '--text-hero-title', '44px'],
    ['text-confirm-title', '--text-confirm-title', '28px'],
    ['text-page-title', '--text-page-title', '26px'],
    ['text-detail-title', '--text-detail-title', '24px'],
    ['text-modal-title', '--text-modal-title', '19px'],
    ['text-body-lg', '--text-body-lg', '15px'],
    ['text-panel-title', '--text-panel-title', '15px'],
    ['text-body', '--text-body', '14px'],
    ['text-lead', '--text-lead', '14px'],
    ['text-body-sm', '--text-body-sm', '13.5px'],
    ['text-meta', '--text-meta', '13px'],
    ['text-label', '--text-label', '12.5px'],
    ['text-note', '--text-note', '12px'],
    ['text-hint', '--text-hint', '11.5px'],
  ]

  it.each(cases)('%s compiles to a real declared rule', async (utility, cssVar, value) => {
    const declarations = await compiledDeclarations(utility)
    expect(declarations).not.toBe('')
    expect(declarations).toContain(`font-size: var(${cssVar})`)
    expectDeclared(cssVar, value)
  })
})

describe('COMP-787 mono scale (landed under --text-mono-*, not --mono-*)', () => {
  const cases: [utility: string, cssVar: string, value: string][] = [
    ['text-mono-overline', '--text-mono-overline', '12px'],
    ['text-mono-ref', '--text-mono-ref', '12px'],
    ['text-mono-eyebrow', '--text-mono-eyebrow', '11px'],
    ['text-mono-table-header', '--text-mono-table-header', '10.5px'],
    ['text-mono-chip', '--text-mono-chip', '10px'],
  ]

  it.each(cases)('%s compiles to a real declared rule', async (utility, cssVar, value) => {
    const declarations = await compiledDeclarations(utility)
    expect(declarations).not.toBe('')
    expect(declarations).toContain(`font-size: var(${cssVar})`)
    expectDeclared(cssVar, value)
  })

  it('does not declare the design`s own --mono-* namespace, which generates no utility at all', () => {
    for (const doNotImport of ['--mono-overline', '--mono-ref', '--mono-eyebrow', '--mono-table-header', '--mono-chip']) {
      expect(MAIN_CSS_SOURCE).not.toContain(`${doNotImport}:`)
    }
  })
})

describe('COMP-787 leading and tracking', () => {
  const leadingCases: [utility: string, cssVar: string, value: string][] = [
    ['leading-hero', '--leading-hero', '1.05'],
    ['leading-tight', '--leading-tight', '1.2'],
    ['leading-hint', '--leading-hint', '1.45'],
    ['leading-normal', '--leading-normal', '1.5'],
    ['leading-lead', '--leading-lead', '1.55'],
    ['leading-relaxed', '--leading-relaxed', '1.625'],
    ['leading-none', '--leading-none', '1'],
  ]

  it.each(leadingCases)('%s compiles to a real declared rule', async (utility, cssVar, value) => {
    const declarations = await compiledDeclarations(utility)
    expect(declarations).not.toBe('')
    expect(declarations).toContain(`line-height: var(${cssVar})`)
    expectDeclared(cssVar, value)
  })

  const trackingCases: [utility: string, cssVar: string, value: string][] = [
    ['tracking-title', '--tracking-title', '-0.02em'],
    ['tracking-title-tight', '--tracking-title-tight', '-0.025em'],
    ['tracking-title-soft', '--tracking-title-soft', '-0.01em'],
    ['tracking-mono', '--tracking-mono', '0.08em'],
    ['tracking-mono-sm', '--tracking-mono-sm', '0.06em'],
    ['tracking-mono-lg', '--tracking-mono-lg', '0.1em'],
    ['tracking-mono-xl', '--tracking-mono-xl', '0.14em'],
  ]

  it.each(trackingCases)('%s compiles to a real declared rule', async (utility, cssVar, value) => {
    const declarations = await compiledDeclarations(utility)
    expect(declarations).not.toBe('')
    expect(declarations).toContain(`letter-spacing: var(${cssVar})`)
    expectDeclared(cssVar, value)
  })
})

describe('COMP-787 plain CSS custom properties (no utility, arbitrary-value only)', () => {
  it('declares each control/spacing dimension on :root, resolvable via arbitrary-value syntax', async () => {
    for (const [property, value] of [
      ['--control-h', '40px'],
      ['--control-h-md', '42px'],
      ['--control-h-lg', '44px'],
      ['--control-h-xl', '46px'],
      ['--card-padding', '26px'],
      ['--panel-padding-x', '24px'],
      ['--panel-padding-y', '22px'],
      ['--row-padding-x', '20px'],
      ['--screen-padding', '40px'],
      ['--screen-padding-y', '36px'],
      ['--sidebar-width', '216px'],
      ['--aside-width', '300px'],
    ]) {
      expectDeclared(property, value)
    }
    // Arbitrary-value syntax reads the declared custom property straight off
    // :root — h-(--control-h) compiles to `height: var(--control-h)`, proving
    // the property is real CSS rather than a name that merely looks declared.
    expect(await compiledDeclarations('h-(--control-h)')).toContain('height: var(--control-h)')
  })

  it('does not import Tailwind`s own dynamic spacing ramp under a competing name', () => {
    for (let n = 1; n <= 12; n++) {
      expect(MAIN_CSS_SOURCE).not.toContain(`--space-${n}:`)
    }
  })
})

describe('COMP-1195 semantic radius adoption', () => {
  /**
   * Recursively collects every file path under `dir`.
   */
  function collectFiles(dir: string): string[] {
    const out: string[] = []
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) out.push(...collectFiles(path))
      else out.push(path)
    }
    return out
  }

  /** The source tree a scanned file belongs to; the same relative path can exist under each. */
  type SourceRoot = 'participant' | 'shared' | 'admin'

  /** A file the scan reads: its tree, where it sits in it, and its whole text. */
  interface ScannedFile {
    root: SourceRoot
    path: string
    text: string
  }

  /**
   * An arbitrary-pixel radius utility, bare (`rounded-[5px]`) or directional
   * (`rounded-b-[16px]`, `rounded-tl-[3px]`, `rounded-ss-[3px]`).
   */
  const RADIUS_LITERAL = /rounded-(?:(?:t|r|b|l|s|e|tl|tr|bl|br|ss|se|es|ee)-)?\[[0-9]+px\]/g

  /** Index of the quote closing the string literal opened at `start`, or -1 if it never closes. */
  function closingQuote(text: string, start: number): number {
    const quote = text[start]
    for (let i = start + 1; i < text.length; i++) {
      if (text[i] === '\\') i++
      else if (text[i] === quote) return i
      else if (text[i] === '\n' && quote !== '`') return -1
    }
    return -1
  }

  /**
   * `text` without its HTML, block and line comments.
   *
   * @apiNote a literal that is only mentioned in a comment paints nothing, so it
   * must neither pass for a live class nor keep an allow-list entry alive.
   * @implNote a comment opener inside a `'...'`, `"..."` or `` `...` `` string
   * literal opens nothing, so strings are copied through whole. A quote that never
   * closes (an apostrophe in prose; a `'` or `"` ends at its line) is plain text.
   * A line comment starts at `//` only after whitespace or at the start, which
   * keeps the `//` of an unquoted URL scheme inside the text.
   */
  function withoutComments(text: string): string {
    let out = ''
    let i = 0
    while (i < text.length) {
      const skipTo = (terminator: string, from: number) => {
        const end = text.indexOf(terminator, from)
        return end < 0 ? -1 : end + terminator.length
      }
      let next = -1
      if (text.startsWith('<!--', i)) next = skipTo('-->', i + 4)
      else if (text.startsWith('/*', i)) next = skipTo('*/', i + 2)
      else if (text.startsWith('//', i) && (i === 0 || /\s/.test(text[i - 1]))) {
        const newline = text.indexOf('\n', i)
        next = newline < 0 ? text.length : newline
      } else if ('\'"`'.includes(text[i])) {
        const close = closingQuote(text, i)
        if (close >= 0) {
          out += text.slice(i, close + 1)
          i = close + 1
          continue
        }
      }
      if (next >= 0) i = next
      else out += text[i++]
    }
    return out
  }

  /** Every radius literal in live code across `files`, counted per `root:path:literal`. */
  function radiusLiteralsIn(files: readonly ScannedFile[]): Record<string, number> {
    const found: Record<string, number> = {}
    for (const { root, path, text } of files) {
      for (const match of withoutComments(text).matchAll(RADIUS_LITERAL)) {
        const key = `${root}:${path}:${match[0]}`
        found[key] = (found[key] ?? 0) + 1
      }
    }
    return found
  }

  /** A literal that survives on purpose: how many times, and why it is not a token class. */
  interface AllowedException {
    count: number
    reason: string
  }

  /**
   * Every way `found` departs from `allowed`: a literal nobody explained, an
   * explained one that has gone stale, and one that occurs more often than
   * explained.
   */
  function departuresFrom(
    found: Record<string, number>,
    allowed: Record<string, AllowedException>,
  ): string[] {
    const unexplained = Object.keys(found)
      .filter((key) => !(key in allowed))
      .map((key) => `unexplained: ${key}`)
    const drifted = Object.entries(allowed)
      .filter(([key, { count }]) => (found[key] ?? 0) !== count)
      .map(([key, { count }]) => `${key} allowed ${count}x, found ${found[key] ?? 0}x`)
    return [...unexplained, ...drifted]
  }

  /**
   * The surviving arbitrary-pixel radius literals in the admin views and the
   * components, keyed `root:relative/path:literal`.
   *
   * Each carries its exact count and the reason it is not a semantic-token class.
   * The scan below fails a literal that is not listed, and one listed with
   * another count.
   */
  const ALLOWED_EXCEPTIONS: Record<string, AllowedException> = {
    'admin:views/admin/DashboardView.vue:rounded-[5px]': {
      count: 1,
      reason:
        "decorative loading-skeleton bar (animate-pulse, no real control); radius sized to the bar's own tiny height, not a semantic role",
    },
    'admin:views/admin/__tests__/RequestDetailsView.spec.ts:rounded-[7px]': {
      count: 3,
      reason:
        'negative assertion (not.toContain) asserting the element does not carry this literal — proves it is absent, not a live class',
    },
    'participant:components/CredentialRow.vue:rounded-[8px]': {
      count: 2,
      reason:
        'the credential row matches the 8px radius of the credentials card around it; a semantic token here would change the rendered radius',
    },
    'admin:views/admin/__tests__/DecisionPanel.spec.ts:rounded-[7px]': {
      count: 3,
      reason:
        'negative assertion (not.toContain) asserting the element does not carry this literal — proves it is absent, not a live class',
    },
  }

  it('leaves only the documented exceptions as radius literals in the admin portal', () => {
    // The admin views live in the admin portal; components come from every tree (ADR-00033).
    const roots: { root: SourceRoot; base: string; dir: string }[] = [
      { root: 'admin', base: ADMIN_PORTAL_SRC, dir: join(ADMIN_PORTAL_SRC, 'views/admin') },
      { root: 'admin', base: ADMIN_SRC, dir: join(ADMIN_SRC, 'views/admin/__tests__') },
      { root: 'participant', base: PARTICIPANT_PORTAL_SRC, dir: join(PARTICIPANT_PORTAL_SRC, 'components') },
      { root: 'shared', base: SHARED_SRC, dir: join(SHARED_SRC, 'components') },
      { root: 'admin', base: ADMIN_PORTAL_SRC, dir: join(ADMIN_PORTAL_SRC, 'components') },
    ]
    const files = roots.flatMap(({ root, base, dir }) =>
      collectFiles(dir).map((file) => ({
        root,
        path: file.slice(base.length + 1).replace(/\\/g, '/'),
        text: readFileSync(file, 'utf8'),
      })),
    )

    expect(departuresFrom(radiusLiteralsIn(files), ALLOWED_EXCEPTIONS)).toEqual([])
  })

  describe('the scanner', () => {
    const allowed: Record<string, AllowedException> = {
      'participant:components/Bar.vue:rounded-[5px]': { count: 1, reason: 'skeleton bar' },
    }

    it('reports a directional literal in a component', () => {
      const files: ScannedFile[] = [{ root: 'participant', path: 'components/Sheet.vue', text: '<div class="rounded-t-[13px] p-2">' }]

      expect(departuresFrom(radiusLiteralsIn(files), allowed)).toContain(
        'unexplained: participant:components/Sheet.vue:rounded-t-[13px]',
      )
    })

    it.each(['t', 'r', 'b', 'l', 's', 'e', 'tl', 'tr', 'bl', 'br', 'ss', 'se', 'es', 'ee'])(
      'reads the rounded-%s-[Npx] direction',
      (direction) => {
        const files: ScannedFile[] = [{ root: 'participant', path: 'components/A.vue', text: `class="rounded-${direction}-[9px]"` }]

        expect(Object.keys(radiusLiteralsIn(files))).toEqual([
          `participant:components/A.vue:rounded-${direction}-[9px]`,
        ])
      },
    )

    it('still reports the bare form', () => {
      const files: ScannedFile[] = [{ root: 'participant', path: 'components/Chip.vue', text: '<span class="rounded-[4px]">' }]

      expect(departuresFrom(radiusLiteralsIn(files), allowed)).toContain(
        'unexplained: participant:components/Chip.vue:rounded-[4px]',
      )
    })

    it.each([
      ['an HTML comment', '<!-- rounded-[5px] -->\n<span class="rounded-mark">'],
      ['a line comment', "const a = 1 // rounded-[5px]\nconst b = 'rounded-mark'"],
      ['a block comment', "/* rounded-[5px] */\nconst b = 'rounded-mark'"],
    ])('does not count a literal that only %s mentions, so its allow-list entry is stale', (_, text) => {
      const files: ScannedFile[] = [{ root: 'participant', path: 'components/Bar.vue', text }]

      expect(radiusLiteralsIn(files)).toEqual({})
      expect(departuresFrom(radiusLiteralsIn(files), allowed)).toEqual([
        'participant:components/Bar.vue:rounded-[5px] allowed 1x, found 0x',
      ])
    })

    it.each([
      ['a string holding /*', "const s = '/*'; <div class=\"rounded-t-[13px]\"> /* later */"],
      ['a string holding  // ', "const s = ' // '; class=\"rounded-t-[13px]\""],
      ['a template literal holding /*', 'const s = `/*`; class="rounded-t-[13px]" /* later */'],
      ['an escaped quote inside a string', "const s = 'it\\'s /*'; class=\"rounded-t-[13px]\" /* later */"],
    ])('reports a literal that follows %s, which opens no comment', (_, text) => {
      const files: ScannedFile[] = [{ root: 'participant', path: 'components/Sheet.vue', text }]

      expect(radiusLiteralsIn(files)).toEqual({ 'participant:components/Sheet.vue:rounded-t-[13px]': 1 })
    })

    it('keeps the // of a URL out of the line-comment rule', () => {
      const files: ScannedFile[] = [
        { root: 'participant', path: 'components/Bar.vue', text: 'const u = "https://x.test/"; const c = "rounded-[5px]"' },
      ]

      expect(radiusLiteralsIn(files)).toEqual({ 'participant:components/Bar.vue:rounded-[5px]': 1 })
    })

    it('counts the same relative path under two roots as two literals', () => {
      const text = '<i class="rounded-[5px]"></i>'
      const files: ScannedFile[] = [
        { root: 'participant', path: 'components/Bar.vue', text },
        { root: 'shared', path: 'components/Bar.vue', text },
      ]

      expect(radiusLiteralsIn(files)).toEqual({
        'participant:components/Bar.vue:rounded-[5px]': 1,
        'shared:components/Bar.vue:rounded-[5px]': 1,
      })
    })

    it('does not let an allow-list entry for one root excuse the same path under another', () => {
      const text = '<i class="rounded-[5px]"></i>'
      const files: ScannedFile[] = [
        { root: 'participant', path: 'components/Bar.vue', text },
        { root: 'shared', path: 'components/Bar.vue', text },
      ]

      expect(departuresFrom(radiusLiteralsIn(files), allowed)).toEqual([
        'unexplained: shared:components/Bar.vue:rounded-[5px]',
      ])
    })

    it('fails a second occurrence of an allowed literal', () => {
      const files: ScannedFile[] = [
        { root: 'participant', path: 'components/Bar.vue', text: '<i class="rounded-[5px]"></i><b class="rounded-[5px]"></b>' },
      ]

      expect(departuresFrom(radiusLiteralsIn(files), allowed)).toEqual([
        'participant:components/Bar.vue:rounded-[5px] allowed 1x, found 2x',
      ])
    })

    it('passes exactly the allowed occurrence', () => {
      const files: ScannedFile[] = [{ root: 'participant', path: 'components/Bar.vue', text: '<i class="rounded-[5px]"></i>' }]

      expect(departuresFrom(radiusLiteralsIn(files), allowed)).toEqual([])
    })
  })

  describe('the main.css note', () => {
    /**
     * Whether `css` tells new code to use the semantic radius classes.
     *
     * @apiNote the invariant is the sentence, not the line breaks it happens to be
     * wrapped on, so the match is over whitespace-normalised text.
     */
    function tellsNewCodeToUseSemanticRadii(css: string): boolean {
      return css.replace(/\s+/g, ' ').includes('never an arbitrary rounded-[Npx] literal')
    }

    it('tells new code to use the semantic radius classes, not rounded-[Npx]', () => {
      expect(tellsNewCodeToUseSemanticRadii(MAIN_CSS_SOURCE)).toBe(true)
    })

    it('survives a reflow onto other lines with other indentation', () => {
      const reflowed = '/* new code uses tokens, never\n\t\tan   arbitrary\n rounded-[Npx]\n      literal. */'

      expect(tellsNewCodeToUseSemanticRadii(reflowed)).toBe(true)
    })

    it('reds once the invariant sentence is deleted', () => {
      expect(tellsNewCodeToUseSemanticRadii('/* the semantic radii: rounded-mark, rounded-icon */')).toBe(
        false,
      )
    })

    it('holds nothing about the sweep that produced the tokens', () => {
      expect(MAIN_CSS_SOURCE).not.toMatch(/adoption sweep|Rendered-radius corrections/)
    })
  })
})
