import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'

/**
 * The register of deliberate dev-vs-design divergences, and the citations of it
 * scattered through the repo, read as a machine-checkable contract.
 *
 * @apiNote three invariants the register has only ever been given by hand,
 * each of which has already been broken once:
 *  - item numbers are unique and contiguous, the register only ever grows, and
 *    no item is ever renumbered;
 *  - every `#N` / `§N` / `item N` citation resolves to an item that exists;
 *  - every code symbol a `_Where:_` line names still exists in the files that
 *    same line names.
 *
 * @implNote vitest's root is `src/main/webui`, so every path is resolved from
 * `process.cwd()` — the same resolution `e2eTestIds.ts` and `tailwindCss.ts`
 * use, because the transform does not leave `import.meta.url` as a `file:` URL.
 */
export const WEBUI = resolve(process.cwd())
export const REPO_ROOT = resolve(process.cwd(), '../../../..')
/**
 * The portal libraries as installed in this portal, where admin-portal is a dev dependency for this reason. Their
 * source is not in this repository after the split (TDR-INLANDBASE-0100).
 */
const INSTALLED = 'asr-participant-portal/src/main/webui/node_modules/@basic-data-infrastructure'
/** The shared tree a `src/…` path resolves into when this portal does not hold it (ADR-00033). */
export const SHARED = resolve(REPO_ROOT, INSTALLED, 'core-ui')
export const ADMIN_WEBUI = resolve(REPO_ROOT, 'asr-admin-portal/src/main/webui')
export const PARTICIPANT_PORTAL = resolve(REPO_ROOT, INSTALLED, 'participant-portal')
export const ADMIN_PORTAL = resolve(REPO_ROOT, INSTALLED, 'admin-portal')
/**
 * The register names library files by their source directory (`bdi-core/portal-shared/src/theme/tokens.css`), the path a
 * reader knows; each resolves to the same file in the installed package.
 */
const LIBRARY_DIRECTORIES: Readonly<Record<string, string>> = {
  'bdi-core/portal-shared': SHARED,
  'bdi-core/portal-participant': PARTICIPANT_PORTAL,
  'bdi-core/portal-admin': ADMIN_PORTAL,
}
export const DESIGN_DIR = resolve(REPO_ROOT, 'asr-participant-portal/design')
export const REGISTER = resolve(DESIGN_DIR, 'DESIGN-FEEDBACK.md')

/** One numbered entry of the register. */
export interface RegisterItem {
  readonly number: number
  /** 1-based line the entry starts on, so a failure names a line a reader can open. */
  readonly line: number
  /** The entry's full text, first line included. */
  readonly body: string
  /** The `_Where:_` block, or `''` when the entry carries none (items 1–4). */
  readonly where: string
}

/** A citation of a register item, with the line of its own file it sits on. */
export interface CitationSite {
  readonly item: number
  readonly line: number
}

/** A citation of a register item, with the file and line that makes it. */
export interface Citation {
  readonly item: number
  readonly file: string
  readonly line: number
}

/** A backticked token of a `_Where:_` block, with the entry that names it. */
export interface WhereToken {
  readonly item: number
  readonly token: string
}

/** What a `_Where:_` scan can say about the tokens it read. */
export interface WhereScan {
  /** Repo paths, read through the register's own path rule. */
  readonly paths: readonly WhereToken[]
  /** Code symbols, checkable against the files their own block names. */
  readonly symbols: readonly WhereToken[]
  /**
   * Tokens no file the block names could confirm. Either the token is a dotted
   * reference to something outside this module, or the block names no source
   * file at all.
   *
   * @apiNote the outside-this-module case is a database column, a backend class
   * or a nested i18n key. Reported rather than checked, so the blind spot stays
   * visible and small.
   */
  readonly unverifiable: readonly WhereToken[]
  /**
   * Symbols of a block carrying an explicit `[unlanded: COMP-N]` marker, which
   * describes code that has not landed on this ref. Reported, never checked.
   */
  readonly unlanded: readonly WhereToken[]
}

/** `32. **Per-evidence-item …` — an entry opens at column 0 with its number. */
const ITEM_START = /^(\d+)\. /
/** A section heading ends the entry above it. */
const SECTION_HEADING = /^## /
/** The `_Where:_` block runs from its marker to the end of the entry. */
const WHERE_MARKER = /_Where:/
/** `[unlanded: COMP-801]` — this block describes code that has not landed here. */
const UNLANDED = /\[unlanded: COMP-\d+\]/
const BACKTICKED = /`([^`\n]+)`/g
/** `was `src/components/CountryTag.vue`` — a file deleted on purpose (item 9). */
const HISTORICAL = /\bwas\s+$/
/** A dotted token that is not a file: `onboarding_request.representativeRole`. */
const DOTTED = /[A-Za-z0-9]\.[A-Za-z]/

/**
 * The three spellings a citation is written in. `#N` is deliberately not read
 * inside the register itself: item 3 quotes the prototype's invented
 * `#328049328`, which is a reference number and not an item.
 */
const CITATION = /#(\d+)|§(\d+)|\bitem (\d+)\b/g
const SELF_CITATION = /\bitem (\d+)\b/g
const REGISTER_NAME = 'DESIGN-FEEDBACK'

/**
 * How many following lines a `DESIGN-FEEDBACK` mention keeps citing over, so a
 * citation the formatter wrapped is still read as one. Two lines is enough for
 * every wrap present today and short enough that an unrelated `#N` further down
 * the block is not swept in.
 */
const CITATION_CARRY_LINES = 2
/** A line continuing the comment block a `DESIGN-FEEDBACK` mention opened in. */
const CONTINUES_COMMENT = /^\s*(\/\/|\*|\/\*|<!--)/

/**
 * Where a citation can live. `keycloak-theme/src` is in the list because
 * `Template.tsx` and `main.css` both cite #1. A scan confined to the SPA
 * would leave those two outside the contract entirely.
 */
const CITATION_ROOTS = [
  'asr-participant-portal/src/main/webui/src',
  `${INSTALLED}/participant-portal/src`,
  `${INSTALLED}/core-ui/src`,
  'asr-admin-portal/src/main/webui/src',
  `${INSTALLED}/admin-portal/src`,
  'keycloak-theme/src',
  'docs',
  'asr-participant-portal/design',
] as const
const CITATION_EXTENSIONS = ['.ts', '.tsx', '.vue', '.css', '.scss', '.md', '.html'] as const
const NOT_SOURCE = ['node_modules', 'dist', 'target', 'test-results', 'playwright-report']
/**
 * This scanner and its spec, skipped in the citation scan.
 *
 * @apiNote they quote synthetic citations (`DESIGN-FEEDBACK #99`,
 * `item 11: …`) as fixtures, and a scan that read those would fail on its own
 * evidence that the check works. The rest of `__tests__` is deliberately still
 * scanned: two test names cite the register (`format.spec.ts`,
 * `RequestsListView.spec.ts`), and those citations are exactly as able to rot
 * as a comment's.
 */
const SELF = ['designFeedback.ts', 'designFeedback.spec.ts']

/** Where every route in this SPA is declared — see {@link symbolIsNamed}. */
const ROUTER = 'src/router/index.ts'

/** Extensions that make a backticked token a file rather than a symbol. */
const FILE_EXTENSIONS = ['.vue', '.ts', '.tsx', '.md', '.json', '.css', '.scss', '.html']

function filesUnder(dir: string, extensions: readonly string[]): string[] {
  const found: string[] = []
  for (const entry of readdirSync(dir)) {
    if (NOT_SOURCE.includes(entry)) {
      continue
    }
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) {
      found.push(...filesUnder(path, extensions))
    } else if (extensions.some((extension) => entry.endsWith(extension))) {
      found.push(path)
    }
  }
  return found
}

/**
 * Splits a register into its numbered entries.
 *
 * @apiNote exported over the text rather than over the file it normally reads,
 * so the rules below can be proven against synthetic registers — the only way
 * to show an invariant can fail, since the real file passes by construction.
 */
export function parseItems(register: string): readonly RegisterItem[] {
  const items: RegisterItem[] = []
  let open: { number: number; line: number; lines: string[] } | undefined
  const close = () => {
    if (open) {
      const body = open.lines.join('\n')
      items.push({ number: open.number, line: open.line, body, where: whereBlockOf(body) })
      open = undefined
    }
  }
  register.split('\n').forEach((text, index) => {
    const start = ITEM_START.exec(text)
    if (start) {
      close()
      open = { number: Number(start[1]), line: index + 1, lines: [text] }
    } else if (SECTION_HEADING.test(text)) {
      close()
    } else if (open) {
      open.lines.push(text)
    }
  })
  close()
  return items
}

function whereBlockOf(body: string): string {
  const at = body.search(WHERE_MARKER)
  return at === -1 ? '' : body.slice(at)
}

/**
 * Item numbers that are not 1..N exactly once each.
 *
 * @apiNote catches a duplicated number and a gap left by a deletion, the
 * latter showing up as every item from the hole onwards sitting at the wrong
 * position.
 *
 * It is blind to one edit, by construction: a gap-closing renumber — delete
 * item k and shift k+1..N down — leaves 1..N-1 unique and contiguous, so there
 * is nothing here to see. {@link registerSizeViolations} is what catches that
 * one. The case of a last entry numbered past the count is this rule's own — an
 * entry whose number and position disagree trips the position check below.
 */
export function numberingViolations(items: readonly RegisterItem[]): readonly string[] {
  const problems: string[] = []
  const seen = new Set<number>()
  items.forEach((item, index) => {
    if (seen.has(item.number)) {
      problems.push(`item ${item.number} appears more than once (line ${item.line})`)
    }
    seen.add(item.number)
    if (item.number !== index + 1) {
      problems.push(`item ${item.number} sits at position ${index + 1} (line ${item.line})`)
    }
  })
  return problems
}

/**
 * How many entries the register holds, pinned exactly.
 *
 * @apiNote the register is append-only, so this number is what lets
 * {@link registerSizeViolations} catch the one edit {@link numberingViolations}
 * is blind to: delete item k and shift k+1..N down, and what is left is still
 * unique and still contiguous, so only the count has changed.
 *
 * It is an equality, not a floor, and that is the whole point. A floor is
 * satisfied by any register that has since grown, so once two entries are
 * appended a deletion hides underneath the growth and the guard goes quiet
 * exactly when the register is busiest. Pinned exactly, forgetting it is loud:
 * appending an entry reds this suite until the pin is updated in the same
 * commit — which is the commit that knows what the new size is.
 *
 * Update it in the commit that appends; never lower it on its own, because
 * lowering it alone is the edit the pin exists to reject.
 */
export const REGISTER_SIZE = 82

/**
 * Ways the register has stopped holding the number of entries it records.
 *
 * @apiNote one symptom, deliberately: the register holds anything other than
 * {@link REGISTER_SIZE} entries. The count is all this rule reads, because the
 * shape of the numbering — 1..N exactly once each, every entry at its own
 * position — is already {@link numberingViolations}' job, and a second copy of
 * that rule here would only fire where the first one already had.
 *
 * The division of labour across the three checks, so a later reader does not
 * fold them back together:
 *  - {@link numberingViolations} owns the shape: duplicates, gaps, and any
 *    entry whose number and position disagree;
 *  - this rule owns the size, which is the only trace a gap-closing renumber
 *    leaves in the numbering at all;
 *  - the citation scan ({@link collectCitations} against {@link resolvesToItem})
 *    is the self-maintaining second witness: a renumber that closes a gap leaves
 *    the highest cited `#N` resolving to nothing, and needs no pin to say so. It
 *    can only speak when something in the repo happens to cite the lost entry,
 *    which is why it complements this rule rather than replacing it.
 */
export function registerSizeViolations(
  items: readonly RegisterItem[],
  size: number = REGISTER_SIZE,
): readonly string[] {
  if (items.length === size) {
    return []
  }
  const remedy =
    items.length < size
      ? 'an entry was deleted — restore it, because removing one repoints every citation above it'
      : 'entries were appended — raise REGISTER_SIZE in this same commit'
  return [`the register holds ${items.length} items against a pinned size of ${size}: ${remedy}`]
}

/** Reads the real register, split into entries. */
export function readRegister(): readonly RegisterItem[] {
  return parseItems(readFileSync(REGISTER, 'utf8'))
}

/**
 * Every `#N` / `§N` / `item N` one file aims at the register, with the 1-based
 * line each is written on.
 *
 * @apiNote outside the register a citation is only read where
 * `DESIGN-FEEDBACK` is
 * named, because `#4` and `§2` mean nothing on their own — that is how the
 * citations are actually written here, and a wider rule would collect every
 * issue number in the repo. The mention carries forward over the next
 * {@link CITATION_CARRY_LINES} comment-continuation lines, because a wrapped
 * comment puts the number on a different line from the name qualifying it:
 * `src/router/index.ts` ends one line `(DESIGN-FEEDBACK.md` and opens the next
 * `// #4)`. A strictly per-line rule left that citation — a site COMP-876 named
 * explicitly — outside the contract and free to rot, which is exactly the
 * by-hand blind spot this scanner exists to remove.
 *
 * Inside the register only `item N` counts, for the reason given at
 * `CITATION`.
 */
export function citationsIn(text: string, isRegister = false): readonly CitationSite[] {
  const sites: CitationSite[] = []
  let carried = 0
  text.split('\n').forEach((line, index) => {
    if (isRegister || line.includes(REGISTER_NAME)) {
      carried = CITATION_CARRY_LINES
    } else if (carried > 0 && CONTINUES_COMMENT.test(line)) {
      carried -= 1
    } else {
      carried = 0
      return
    }
    for (const match of line.matchAll(isRegister ? SELF_CITATION : CITATION)) {
      sites.push({ item: Number(match[1] ?? match[2] ?? match[3]), line: index + 1 })
    }
  })
  return sites
}

/** Every citation of the register in this repo, with the file that makes it. */
export function collectCitations(): readonly Citation[] {
  const citations: Citation[] = []
  for (const root of CITATION_ROOTS) {
    for (const path of filesUnder(resolve(REPO_ROOT, root), CITATION_EXTENSIONS)) {
      if (SELF.some((name) => path.endsWith(`/${name}`))) {
        continue
      }
      const file = relative(REPO_ROOT, path)
      for (const site of citationsIn(readFileSync(path, 'utf8'), path === REGISTER)) {
        citations.push({ ...site, file })
      }
    }
  }
  return citations
}

/** True when the register defines this item number. */
export function resolvesToItem(item: number, items: readonly RegisterItem[]): boolean {
  return items.some(({ number }) => number === item)
}

/** Drops the `:301` of `StepComplete.vue:301`, and a trailing directory slash. */
function bareOf(token: string): string {
  return token.replace(/:\d+$/, '').replace(/\/$/, '')
}

/** A repo path, as opposed to a symbol or a route (`/logout`, `/participant/…`). */
function isPathToken(token: string): boolean {
  if (token.startsWith('/')) {
    return false
  }
  const path = token.replace(/:\d+$/, '')
  return path.includes('/') || FILE_EXTENSIONS.some((extension) => path.endsWith(extension))
}

/**
 * A bare `StepComplete.vue:301` — a back-reference to a file the same block
 * already spells out in full, rather than a path in its own right.
 */
function isBackReference(token: string): boolean {
  const path = token.replace(/:\d+$/, '')
  return !path.includes('/') && !path.endsWith('.md') && isPathToken(token)
}

/**
 * Resolves a `_Where:_` path through the register's own path rule.
 *
 * @apiNote `src/…` is relative to `src/main/webui`, a bare `*.md` is a sibling
 * of the register, and anything else is already root-relative.
 */
export function resolveWherePath(token: string): string {
  const path = bareOf(token)
  if (path.startsWith('src/')) {
    // The portal-shared overlay: this portal's own file first, else the shared one.
    // A glob is probed by its directory.
    const probe = (candidate: string) => (candidate.includes('*') ? dirname(candidate) : candidate)
    // The register predates the split, so a `src/…` path may now be the admin portal's too.
    const candidates = [WEBUI, PARTICIPANT_PORTAL, SHARED, ADMIN_WEBUI, ADMIN_PORTAL].map((base) =>
      resolve(base, path),
    )
    return candidates.find((candidate) => exists(probe(candidate))) ?? candidates[0]
  }
  if (!path.includes('/') && path.endsWith('.md')) {
    return resolve(DESIGN_DIR, path)
  }
  const directory = Object.keys(LIBRARY_DIRECTORIES).find((name) => path.startsWith(`${name}/`))
  return directory
    ? resolve(LIBRARY_DIRECTORIES[directory], path.slice(directory.length + 1))
    : resolve(REPO_ROOT, path)
}

/**
 * True when a `_Where:_` path names something on disk.
 *
 * @apiNote a `:line` suffix is dropped before the check — this repo locates a
 * cited site
 * by searching for the construct, never by trusting a line number, so verifying
 * the line would encode exactly the staleness that doctrine rejects. A `*` glob
 * (`src/i18n/locales/*.json`) is satisfied by any one match. A bare basename
 * (`StepComplete.vue:301`) is a back-reference and is satisfied by a path the
 * same block spells out in full, never by a file at the repo root.
 */
export function wherePathExists(path: WhereToken, items: readonly RegisterItem[]): boolean {
  return isBackReference(path.token)
    ? spelledOutPathsOf(path.item, items).some((full) => full.endsWith(`/${bareOf(path.token)}`))
    : fileMatches(path.token)
}

/** The fully spelled-out paths of one entry's `_Where:_` block. */
function spelledOutPathsOf(item: number, items: readonly RegisterItem[]): readonly string[] {
  const entry = items.find(({ number }) => number === item)
  return [...(entry?.where ?? '').matchAll(BACKTICKED)]
    .map((match) => match[1].trim())
    .filter((token) => isPathToken(token) && !isBackReference(token))
    .map(bareOf)
}

function fileMatches(token: string): boolean {
  const path = resolveWherePath(token)
  if (!path.includes('*')) {
    return exists(path)
  }
  const at = path.lastIndexOf('/')
  const dir = path.slice(0, at)
  const pattern = new RegExp(
    `^${path
      .slice(at + 1)
      .replace(/[.]/g, '\\.')
      .replace(/\*/g, '.*')}$`,
  )
  return exists(dir) && readdirSync(dir).some((entry) => pattern.test(entry))
}

function exists(path: string): boolean {
  try {
    statSync(path)
    return true
  } catch {
    return false
  }
}

/**
 * Splits every `_Where:_` block into the paths and symbols it names.
 *
 * @apiNote a token is a path when it carries a `/` or a file extension and
 * does not start
 * with `/`, which would make it a route. A dotted token that is not a path names
 * a database column, a backend class or a nested i18n key — outside this module
 * — and a block that names no source file at all can confirm nothing; both are
 * reported as {@link WhereScan.unverifiable}. A block carrying
 * `[unlanded: COMP-N]` has its symbols reported instead of checked, because it
 * describes code that has not landed on this ref.
 */
export function scanWhereBlocks(items: readonly RegisterItem[]): WhereScan {
  const paths: WhereToken[] = []
  const symbols: WhereToken[] = []
  const unverifiable: WhereToken[] = []
  const unlanded: WhereToken[] = []
  for (const item of items) {
    const isUnlanded = UNLANDED.test(item.where)
    const checkable = searchableFilesOf(item).length > 0
    for (const match of item.where.matchAll(BACKTICKED)) {
      const entry = { item: item.number, token: match[1].trim() }
      if (isPathToken(entry.token)) {
        if (!HISTORICAL.test(item.where.slice(0, match.index))) {
          paths.push(entry)
        }
      } else if (isUnlanded) {
        unlanded.push(entry)
      } else if (DOTTED.test(entry.token) || !checkable) {
        unverifiable.push(entry)
      } else {
        symbols.push(entry)
      }
    }
  }
  return { paths, symbols, unverifiable, unlanded }
}

/**
 * The existing source files one entry's `_Where:_` block names, which are the
 * only evidence its symbols are checked against.
 *
 * @apiNote markdown siblings are excluded: prose that quotes a symbol is not
 * evidence
 * the symbol exists. Globs are excluded because a family of locale files says
 * nothing about one key inside them.
 */
function searchableFilesOf(item: RegisterItem): readonly string[] {
  return [...item.where.matchAll(BACKTICKED)]
    .map((match) => match[1].trim())
    .filter(isPathToken)
    .filter((token) => !bareOf(token).endsWith('.md') && !isBackReference(token))
    .map(resolveWherePath)
    .filter((path) => !path.includes('*') && exists(path) && statSync(path).isFile())
}

/**
 * True when at least one existing file the same `_Where:_` block names contains
 * this token verbatim.
 *
 * @apiNote scoped to that block on purpose: a repo-wide search would let any
 * identifier
 * anywhere vouch for a citation, which makes the invariant vacuous. The one
 * widening is the router: a token starting `/` is a route, and every route in
 * this SPA is declared in `src/router/index.ts` rather than in the view a
 * `_Where:_` line names. A trailing `*` (`--color-sidebar*`) marks a token
 * family and is stripped.
 */
export function symbolIsNamed(symbol: WhereToken, items: readonly RegisterItem[]): boolean {
  const item = items.find(({ number }) => number === symbol.item)
  if (!item) {
    return false
  }
  const needle = symbol.token.replace(/\*$/, '')
  const files = [...searchableFilesOf(item)]
  if (symbol.token.startsWith('/')) {
    files.push(
      resolve(WEBUI, ROUTER),
      resolve(PARTICIPANT_PORTAL, 'src/routes.ts'),
      resolve(ADMIN_PORTAL, 'src/routes.ts'),
    )
  }
  return files.some((path) => readFileSync(path, 'utf8').includes(needle))
}
