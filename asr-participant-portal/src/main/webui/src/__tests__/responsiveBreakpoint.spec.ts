import { readFileSync, readdirSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import {
  LIVE_RESPONSIVE_PREFIX,
  REMOVED_STOCK_BREAKPOINTS,
  STOCK_PREFIX,
  variantPattern,
} from './responsiveContract'
import {
  ADMIN_SRC,
  SHARED_SRC,
  SRC,
  compileUtilities,
  compiledDeclarations,
  declaredThemeValue,
  escapedSelector,
  illFormedValueTokens,
  readMainCss,
  variantCandidatesIn,
} from './tailwindCss'

/** The extensions a class string reaches the browser through. */
const SCANNED_EXTENSIONS = ['.vue', '.ts', '.css']

/** The shell Vite mounts the participant app into — outside `src`, and class-carrying. */
const INDEX_HTML = resolve(process.cwd(), 'index.html')

/** The admin console's shell, scanned under the admin rule like any other admin source. */
const ADMIN_INDEX_HTML = resolve(ADMIN_SRC, '../index.html')

/** The repository root, which every reported path is relative to. */
const REPO_ROOT = resolve(SRC, '../../../../..')

/**
 * A spec's own filename, keyed on the name rather than the containing directory.
 *
 * @apiNote a spec sitting beside the component it covers is exactly as full of
 * test data as one under `__tests__`. A directory rule reads such a spec as an
 * app source.
 */
const SPEC_FILENAME = /\.spec\.ts$/

/**
 * Whether `name` is a file whose class strings the scan reads.
 *
 * @apiNote a named predicate, so a case can hold it to one filename at a time.
 * Every rule here is an exclusion, and the guards built on the scan are absence
 * assertions. A rule that stops excluding, or excludes too much, therefore reads
 * exactly like a clean tree.
 */
function isClassCarrying(name: string): boolean {
  return (
    SCANNED_EXTENSIONS.some((extension) => name.endsWith(extension)) && !SPEC_FILENAME.test(name)
  )
}

/**
 * Every class-carrying file under `directory`, recursively, as an absolute path.
 *
 * Everything under a `__tests__` directory is excluded as well, on top of the
 * spec filenames.
 *
 * @implNote four modules there are test support rather than specs —
 * `tailwindCss.ts`, `responsiveContract.ts`, `e2eTestIds.ts`, `setup.ts` — so no
 * filename rule reaches them, and each quotes a dead `lg:` or a live `desktop:`
 * as test data, which the guards would report as findings.
 */
function classCarryingFilesUnder(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) {
      return entry.name === '__tests__' ? [] : classCarryingFilesUnder(path)
    }
    return isClassCarrying(entry.name) ? [path] : []
  })
}

/** Which of the three source trees a scanned file belongs to. */
type SourceRoot = 'participant' | 'shared' | 'admin'

/**
 * Every source that can carry a class string, tagged with the tree it sits in.
 *
 * @apiNote nearly all of them are `.vue`. A class string also reaches the
 * browser from a `.ts` (a computed `:class`, a lookup table of variant names),
 * from `@apply` in a `.css`, and from the `index.html` shell. A dead `lg:` in any
 * of those paints exactly as little as one in a template.
 *
 * All three trees are scanned because they share one stylesheet: the shared
 * components and the admin console compile against the same `@theme` as the
 * participant portal, so a responsive utility in any of them is a real rule.
 *
 * Takes no argument: this is the one file set the guards scan, so there
 * is nothing to pass it that could narrow what they cover.
 */
function scannedSources(): { root: SourceRoot; file: string }[] {
  const tagged = (root: SourceRoot, files: string[]) => files.map((file) => ({ root, file }))
  return [
    ...tagged('participant', [...classCarryingFilesUnder(SRC), INDEX_HTML]),
    ...tagged('shared', classCarryingFilesUnder(SHARED_SRC)),
    ...tagged('admin', [...classCarryingFilesUnder(ADMIN_SRC), ADMIN_INDEX_HTML]),
  ]
}

/** One hit of a source scan: where it matched, and the text that matched. */
interface Hit {
  path: string
  match: string
}

/** A source the scan reads: where it came from, and its whole text. */
interface Source {
  root: SourceRoot
  path: string
  text: string
}

let cachedSources: Source[] | undefined

/**
 * Every scanned source, read — the only step of the scan that touches disk,
 * done once for the whole run.
 *
 * @implNote three call sites read the tree and it cannot change while the run
 * lasts, so the same array answers all of them. The memo has no independently
 * observable effect: every caller reads the same file set whether or not the
 * read was cached, so a case holding the returned array's identity would pin
 * where the memoisation lives rather than what the scan reports.
 */
function readSources(): Source[] {
  cachedSources ??= scannedSources().map(({ root, file }) => ({
    root,
    path: relative(REPO_ROOT, file),
    text: readFileSync(file, 'utf8'),
  }))
  return cachedSources
}

/**
 * Every place `pattern` matches one of `sources`, as a path and the text that
 * matched, sorted by path.
 *
 * @apiNote every match is reported, not the first per file. A fix over a file
 * carrying three dead prefixes would otherwise take three runs to find them all.
 *
 * The sources are an argument so a case can hand it a synthetic file
 * with three hits; the real tree is clean, so nothing over the tree can show
 * what the scan reports.
 * @implNote the matched text is what makes a red diagnosable in one read,
 * because these patterns search whole files and a hit can come from a comment
 * or a string literal.
 */
function hitsIn(sources: readonly Source[], pattern: RegExp): Hit[] {
  const everyMatch = new RegExp(pattern.source, `${pattern.flags.replace('g', '')}g`)
  return sources
    .flatMap(({ path, text }) =>
      [...text.matchAll(everyMatch)].map((match) => ({
        path,
        match: match[0],
      })),
    )
    .sort((left, right) => left.path.localeCompare(right.path))
}

/** The same, over the app's own sources. */
function sourcesMatching(pattern: RegExp): Hit[] {
  return hitsIn(readSources(), pattern)
}

/**
 * Every `desktop:` utility the app actually names, deduplicated and sorted.
 *
 * The list is derived rather than listed, so it cannot fall behind the sources.
 *
 * @apiNote the floor case below keeps the derivation from silently emptying.
 * @implNote what counts as a candidate is `variantCandidatesIn`'s rule and not
 * this file's, so a variant chain, a negative utility and an arbitrary value are
 * expressed here as the guards elsewhere express them.
 */
function candidatesFor(variant: 'desktop' | 'wide'): string[] {
  const named = readSources().flatMap(({ text }) => variantCandidatesIn(text, variant))
  return [...new Set(named)].sort()
}

/**
 * The candidate list every positive case runs over: everything the app names,
 * plus `desktop:grid-cols-3`, which no screen carries today and the derivation
 * therefore cannot reach.
 */
const DESKTOP_CANDIDATES = [...new Set([...candidatesFor('desktop'), 'desktop:grid-cols-3'])].sort()

/** The same for `wide:`, with `wide:grid-cols-3` as a floor; `wide:hidden` is reached by the derivation. */
const WIDE_CANDIDATES = [...new Set([...candidatesFor('wide'), 'wide:grid-cols-3'])].sort()

/**
 * One surface TDR-CORE-0048 restricts, and the rule it breaks.
 *
 * @apiNote a denylist, not an allowlist: the participant surfaces and the shared
 * components may carry `desktop:` and `wide:`, so a new folder there needs no
 * edit here. Only a surface the record restricts is listed, and a new one is a
 * deliberate decision to add. `denies` is the variant pattern the surface may
 * not carry: both live variants for the admin console, `wide:` alone for the
 * surfaces the table limits to `desktop:`.
 */
interface ExcludedSurface {
  rule: string
  contains: (source: Source) => boolean
  denies: RegExp
}

/** Whether `source` is a participant-tree file whose path holds the folder `segment`. */
function inParticipantFolder(source: Source, segment: string): boolean {
  return source.root === 'participant' && source.path.includes(`/${segment}/`)
}

/** The surfaces TDR-CORE-0048 restricts: the admin console takes neither variant, public and applicant take `desktop:` only. */
const EXCLUDED_SURFACES: readonly ExcludedSurface[] = [
  {
    rule: 'the admin console is desktop-only (TDR-CORE-0048)',
    contains: (source) => source.root === 'admin',
    denies: LIVE_RESPONSIVE_PREFIX,
  },
  {
    rule: 'the public surface takes desktop: only (TDR-CORE-0048)',
    contains: (source) => inParticipantFolder(source, 'views/public'),
    denies: variantPattern(['wide']),
  },
  {
    rule: 'the applicant surface takes desktop: only (TDR-CORE-0048)',
    contains: (source) => inParticipantFolder(source, 'views/applicant'),
    denies: variantPattern(['wide']),
  },
]

/**
 * `pattern` extended to the end of the class token it starts.
 *
 * @apiNote a match then reads as the whole utility, `desktop:grid-cols-[2fr_1fr_1fr]`,
 * and not the few characters the prefix pattern needs.
 */
function wholeUtility(pattern: RegExp): RegExp {
  return new RegExp(`${pattern.source}[^\\s"'\`<>]*`, pattern.flags)
}

/**
 * Every responsive utility found in a restricted surface, as one line naming the
 * offending path, the whole utility that matched and the rule it broke.
 *
 * @apiNote strings rather than objects, so the diff of a red names all three in
 * the failure message itself.
 */
function violationsIn(sources: readonly Source[], excluded: readonly ExcludedSurface[]): string[] {
  return excluded.flatMap(({ rule, contains, denies }) =>
    hitsIn(sources.filter(contains), wholeUtility(denies)).map(
      (hit) => `${rule}: ${hit.path} carries \`${hit.match}\``,
    ),
  )
}

/**
 * The portal's responsive contract, read as CSS rather than as class names.
 *
 * There are two breakpoints — `desktop` and `wide` (TDR-CORE-0048) — and the stock Tailwind scale
 * is removed, so a stray `md:` paints nothing.
 *
 * @apiNote a class-name assertion cannot tell a real variant from one Tailwind
 * silently dropped, so every case here compiles the real `main.css` and reads
 * the emitted media query back out.
 */
describe('the responsive breakpoints', () => {
  it('declares the desktop breakpoint one pixel above the design mobile ceiling', () => {
    expect(declaredThemeValue('--breakpoint-desktop')).toBe('431px')
  })

  it('declares the wide breakpoint at the tablet ceiling', () => {
    expect(declaredThemeValue('--breakpoint-wide')).toBe('835px')
  })

  /**
   * The derived candidate list is the input to every positive case below, so an
   * extractor that stopped matching would leave them all passing over nothing.
   * The arbitrary-value variants are named explicitly, because they are the ones
   * a typo inside the brackets hides in.
   */
  it('names the arbitrary-value variants the responsive layout is built from', () => {
    expect(DESKTOP_CANDIDATES).toEqual(
      expect.arrayContaining([
        'desktop:max-w-[720px]',
        'desktop:grid-cols-[2fr_1fr_1fr]',
        'desktop:grid-cols-[1.05fr_0.95fr]',
      ]),
    )
  })

  it.each(DESKTOP_CANDIDATES)('generates a min-width media query for %s', async (candidate) => {
    const css = await compileUtilities([candidate])

    expect(css).toMatch(/@media\s*\(\s*width\s*>=\s*431px\s*\)/)
    expect(css).toContain(escapedSelector(candidate))
  })

  it.each(WIDE_CANDIDATES)('generates a min-width media query for %s', async (candidate) => {
    const css = await compileUtilities([candidate])

    expect(css).toMatch(/@media\s*\(\s*width\s*>=\s*835px\s*\)/)
    expect(css).toContain(escapedSelector(candidate))
  })

  /**
   * The media query and the selector are emitted for any bracketed text, so the
   * cases above pass just as happily over `max-w-[720pxx]`.
   *
   * @apiNote this one reads the declared value back and holds every token of it
   * to the CSS unit grammar. That grammar is the only thing in reach that can
   * tell a typo from the value meant.
   */
  it.each(
    [...DESKTOP_CANDIDATES, ...WIDE_CANDIDATES].filter((candidate) => candidate.includes('[')),
  )('paints a well-formed CSS value for %s', async (candidate) => {
    const declarations = await compiledDeclarations(candidate)

    expect(declarations).not.toBe('')
    expect(illFormedValueTokens(declarations)).toEqual([])
  })

  /**
   * TDR-CORE-0048 restricts three surfaces, by decision. The admin console takes
   * neither `desktop:` nor `wide:`, and `views/public` and `views/applicant` take
   * `desktop:` only.
   *
   * @apiNote nothing in the filesystem says so. A responsive utility drifting
   * into an admin screen would therefore read as a head start on mobile support,
   * rather than as the defect it is. The remaining participant surfaces and the
   * shared components are not listed: they may carry either prefix.
   * @implNote the scan runs over the sources of all three trees rather than one
   * rendered screen, because an admin view nobody has a spec for is exactly where
   * a utility would land.
   */
  it('keeps every restricted surface free of the variants it denies', () => {
    expect(violationsIn(readSources(), EXCLUDED_SURFACES)).toEqual([])
  })

  /**
   * The case above is an absence assertion, so it is worth what its scan reaches.
   *
   * @apiNote the unrestricted surfaces must show a hit, or the pattern could have
   * stopped matching, and each restricted surface must have files to read.
   */
  it('scans responsive utilities in the unrestricted surfaces and files in the restricted ones', () => {
    const allowed = readSources().filter(
      (source) => !EXCLUDED_SURFACES.some(({ contains }) => contains(source)),
    )

    expect(hitsIn(allowed, LIVE_RESPONSIVE_PREFIX).length).toBeGreaterThan(0)
    for (const surface of EXCLUDED_SURFACES) {
      expect(readSources().filter(surface.contains).length).toBeGreaterThan(0)
    }
  })

  const ADMIN_FIXTURE: Source = {
    root: 'admin',
    path: 'asr-admin-portal/src/main/webui/src/views/admin/Synthetic.vue',
    text: '<div class="grid desktop:grid-cols-2 wide:hidden">',
  }

  it('reports a responsive utility in the admin console, naming the path and the rule', () => {
    expect(violationsIn([ADMIN_FIXTURE], EXCLUDED_SURFACES)).toEqual([
      'the admin console is desktop-only (TDR-CORE-0048): asr-admin-portal/src/main/webui/src/views/admin/Synthetic.vue carries `desktop:grid-cols-2`',
      'the admin console is desktop-only (TDR-CORE-0048): asr-admin-portal/src/main/webui/src/views/admin/Synthetic.vue carries `wide:hidden`',
    ])
  })

  it('reports a responsive utility in the admin index.html, naming the path and the rule', () => {
    const indexHtml: Source = {
      root: 'admin',
      path: 'asr-admin-portal/src/main/webui/index.html',
      text: '<body class="desktop:flex">',
    }

    expect(violationsIn([indexHtml], EXCLUDED_SURFACES)).toEqual([
      'the admin console is desktop-only (TDR-CORE-0048): asr-admin-portal/src/main/webui/index.html carries `desktop:flex`',
    ])
  })

  it('quotes the whole matched utility, not the prefix the pattern matched', () => {
    const source: Source = {
      ...ADMIN_FIXTURE,
      text: `<div class='desktop:grid-cols-[2fr_1fr_1fr] p-2'>`,
    }

    expect(violationsIn([source], EXCLUDED_SURFACES)).toEqual([
      'the admin console is desktop-only (TDR-CORE-0048): asr-admin-portal/src/main/webui/src/views/admin/Synthetic.vue carries `desktop:grid-cols-[2fr_1fr_1fr]`',
    ])
  })

  /** Participant-root paths TDR-CORE-0048 limits to the `desktop:` breakpoint. */
  const DESKTOP_ONLY_PATHS = [
    'asr-participant-portal/src/main/webui/src/views/public/Synthetic.vue',
    'asr-participant-portal/src/main/webui/src/views/applicant/Synthetic.vue',
  ]

  it.each(DESKTOP_ONLY_PATHS)('reports a wide: utility in %s, naming the rule', (path) => {
    const source: Source = { root: 'participant', path, text: '<div class="wide:hidden">' }

    expect(violationsIn([source], EXCLUDED_SURFACES)).toEqual([
      expect.stringMatching(
        new RegExp(`^the \\w+ surface takes desktop: only \\(TDR-CORE-0048\\): ${path} carries \`wide:hidden\`$`),
      ),
    ])
  })

  it.each(DESKTOP_ONLY_PATHS)('does not report a desktop: utility in %s', (path) => {
    const source: Source = { root: 'participant', path, text: '<div class="desktop:grid-cols-2">' }

    expect(violationsIn([source], EXCLUDED_SURFACES)).toEqual([])
  })

  it.each([
    ['asr-participant-portal/src/main/webui/node_modules/@basic-data-infrastructure/core-ui/src/components/Synthetic.vue', 'shared'],
    ['asr-participant-portal/src/main/webui/node_modules/@basic-data-infrastructure/core-ui/src/views/Synthetic.vue', 'shared'],
    ['asr-participant-portal/src/main/webui/src/views/participant/Synthetic.vue', 'participant'],
    ['asr-participant-portal/src/main/webui/src/components/Synthetic.vue', 'participant'],
  ] as const)('does not report the same utilities in %s', (path, root) => {
    const source: Source = { ...ADMIN_FIXTURE, root, path }

    expect(violationsIn([source], EXCLUDED_SURFACES)).toEqual([])
  })

  /**
   * Emptying the denylist makes this case red: the rule set is pinned to the
   * TDR-CORE-0048 table rows that forbid a variant.
   */
  it('lists exactly the TDR-CORE-0048 rows that forbid a responsive variant', () => {
    expect(EXCLUDED_SURFACES.map(({ rule }) => rule)).toEqual([
      'the admin console is desktop-only (TDR-CORE-0048)',
      'the public surface takes desktop: only (TDR-CORE-0048)',
      'the applicant surface takes desktop: only (TDR-CORE-0048)',
    ])
  })

  /**
   * The two scans below are only worth what they reach.
   *
   * @apiNote both are absence assertions. A scan that quietly stopped finding a
   * file type — an extension dropped, a directory skipped — therefore reads
   * exactly like a clean tree.
   */
  it('reaches every file type a class string can carry, and no test source', () => {
    const scanned = scannedSources().map(({ file }) => relative(REPO_ROOT, file))

    expect(scanned).toContain('asr-participant-portal/src/main/webui/index.html')
    expect(scanned.some((path) => path.includes('/node_modules/@basic-data-infrastructure/core-ui/src/'))).toBe(true)
    expect(scanned.some((path) => path.startsWith('asr-admin-portal/src/'))).toBe(true)
    expect(scanned).toContain('asr-admin-portal/src/main/webui/index.html')
    for (const extension of SCANNED_EXTENSIONS) {
      expect(scanned.filter((path) => path.endsWith(extension))).not.toEqual([])
    }
    expect(scanned.filter((path) => path.includes('__tests__'))).toEqual([])
  })

  /**
   * The spec exclusion is keyed on the filename, so a spec co-located with its
   * component is excluded too.
   *
   * @apiNote nothing over the tree can show that, because every spec lives under
   * `__tests__` today. The rule is asserted by name instead.
   */
  it.each([
    ['RegisterView.spec.ts', false],
    ['RegisterView.vue', true],
    ['countries.ts', true],
    ['main.css', true],
    ['README.md', false],
  ])('reads %s as class-carrying: %s', (name, carrying) => {
    expect(isClassCarrying(name)).toBe(carrying)
  })

  /**
   * What the shared pattern must see, pinned as data.
   *
   * @apiNote the scan below is an absence assertion, so every prefix shape the
   * pattern misses reads as a clean tree. Narrowing the pattern is therefore
   * invisible from the scan. These cases fail on that narrowing instead.
   */
  it.each(['lg:p-0', 'lg:!p-0', 'lg:-mt-4', 'md:!-mt-4', 'sm:[color:red]'])(
    'reads %s as a dead stock prefix',
    (candidate) => {
      expect(candidate).toMatch(STOCK_PREFIX)
    },
  )

  /**
   * And what it must not see: an ordinary colon.
   *
   * @apiNote `style="margin:-4px"` and a URL scheme both put a colon in a source
   * the scan reads whole. A pattern that fires on those reds on correct code,
   * which is the wrong-reason red that gets a guard deleted rather than fixed.
   */
  it.each([
    'style="margin:-4px"',
    'https://example.test/lg',
    '--breakpoint-desktop: 431px',
    'desktop:-mt-4',
  ])('reads %s as carrying no dead stock prefix', (candidate) => {
    expect(candidate).not.toMatch(STOCK_PREFIX)
  })

  /**
   * The compiled-CSS cases below prove a stock prefix paints nothing; this one
   * proves none is left believing otherwise. A leftover `lg:` is the expensive
   * shape — it reads as a deliberate responsive rule while rendering the
   * unprefixed fallback at every width.
   */
  it('leaves no stock responsive prefix in any component', () => {
    expect(sourcesMatching(STOCK_PREFIX)).toEqual([])
  })

  /**
   * What the scan reports, which the case above cannot show.
   *
   * That case passes over a clean tree whether the scan finds every violation or
   * only the first one per file.
   *
   * @apiNote a synthetic source is the only place the difference is visible, and
   * the difference matters — one hit per file turns a fix into a round of
   * re-runs, each revealing the next prefix in the same file.
   */
  it('reports every dead prefix in a file, each with its own matched text', () => {
    const source: Source = {
      root: 'participant',
      path: 'src/views/public/Synthetic.vue',
      text: '<div class="lg:p-0 md:-mt-4 sm:[color:red]">',
    }

    expect(hitsIn([source], STOCK_PREFIX)).toEqual([
      { path: 'src/views/public/Synthetic.vue', match: 'lg:p' },
      { path: 'src/views/public/Synthetic.vue', match: 'md:-' },
      { path: 'src/views/public/Synthetic.vue', match: 'sm:[' },
    ])
  })

  it('reports a hit against each file that carries one', () => {
    const sources = [
      {
        root: 'participant' as const,
        path: 'src/views/public/Second.vue',
        text: 'class="lg:p-0"',
      },
      {
        root: 'participant' as const,
        path: 'src/views/public/First.vue',
        text: 'class="md:p-0"',
      },
    ]

    expect(hitsIn(sources, STOCK_PREFIX).map((hit) => hit.path)).toEqual([
      'src/views/public/First.vue',
      'src/views/public/Second.vue',
    ])
  })

  /**
   * Both candidates go into one compile, so the negative discriminates.
   *
   * @apiNote compiling the prefixed one alone and asserting the absence of
   * `grid-cols-2` passes over an empty stylesheet just as well as over a real
   * one: a misspelt candidate, a stylesheet that failed to load, a compiler that
   * emitted nothing at all. The unprefixed rule beside it proves that this
   * compile produced utilities, and that the prefixed variant is the one Tailwind
   * dropped.
   */
  it.each([...REMOVED_STOCK_BREAKPOINTS])(
    'generates no rule for the removed stock breakpoint %s',
    async (removed) => {
      const css = await compileUtilities([`${removed}:grid-cols-2`, 'grid-cols-2'])

      expect(css).toMatch(/\.grid-cols-2\s*\{/)
      expect(css).not.toContain(escapedSelector(`${removed}:grid-cols-2`))
    },
  )

  /**
   * The negative above is only worth the selector it searches for.
   *
   * @apiNote this compiles a variant of `main.css` with each removed breakpoint
   * put back, and asserts that the negative's own search term is then found. That
   * is the only way to show the term is the one Tailwind actually emits.
   */
  it.each([...REMOVED_STOCK_BREAKPOINTS])(
    'finds the rule again when the %s breakpoint is restored, so the negative can fail',
    async (removed) => {
      const css = await compileUtilities(
        [`${removed}:grid-cols-2`, 'grid-cols-2'],
        withRestoredBreakpoint(removed),
      )

      expect(css).toMatch(/@media\s*\(\s*width\s*>=\s*1400px\s*\)/)
      expect(css).toContain(escapedSelector(`${removed}:grid-cols-2`))
    },
  )
})

/** The width a restored breakpoint is given — unlike any the app declares. */
const RESTORED_BREAKPOINT_WIDTH = '1400px'

/** The declaration the restored breakpoint is spliced in beside. */
const DESKTOP_BREAKPOINT_DECLARATION = '--breakpoint-desktop: 431px;'

/**
 * `main.css` with `removed`'s stock breakpoint declared again, so a variant of
 * the real stylesheet can emit the very rule the contract says it must not.
 *
 * @implNote spliced after the `--breakpoint-*: initial` reset that removes the
 * stock scale, which is what makes the token take effect. A splice before that
 * reset is reset away.
 *
 * @throws Error when the anchor declaration is gone, rather than silently
 * compiling the unmodified stylesheet — which would turn every case above into
 * one that can only fail.
 */
function withRestoredBreakpoint(removed: string): string {
  const source = readMainCss()
  const restored = source.replace(
    DESKTOP_BREAKPOINT_DECLARATION,
    `${DESKTOP_BREAKPOINT_DECLARATION}\n  --breakpoint-${removed}: ${RESTORED_BREAKPOINT_WIDTH};`,
  )
  if (restored === source) {
    throw new Error(`main.css no longer declares \`${DESKTOP_BREAKPOINT_DECLARATION}\``)
  }
  return restored
}
