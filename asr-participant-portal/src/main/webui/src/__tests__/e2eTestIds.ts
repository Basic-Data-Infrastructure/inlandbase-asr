import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import ts from 'typescript'

/**
 * The two sides of the `data-testid` contract: the Playwright page objects that
 * look ids up, and the SPA sources that define them.
 *
 * vitest's root is `src/main/webui`, so both are resolved from `process.cwd()`
 * — the transform does not leave `import.meta.url` as a `file:` URL. That is the
 * same resolution `tailwindCss.ts` uses, for the same reason.
 */
export const SRC = resolve(process.cwd(), 'src')
/** Shared source this portal also renders from its core-ui dependency (ADR-00033, bdi-core/portal-shared/README.md). */
export const SHARED_SRC = resolve(process.cwd(), 'node_modules/@basic-data-infrastructure/core-ui/src')
/** The reusable package sources used by both portal assemblies, as installed (admin-portal is a dev dependency). */
export const PARTICIPANT_PORTAL_SRC = resolve(process.cwd(), 'node_modules/@basic-data-infrastructure/participant-portal/src')
export const ADMIN_PORTAL_SRC = resolve(process.cwd(), 'node_modules/@basic-data-infrastructure/admin-portal/src')
/** The admin portal's source: the e2e drivers drive both portals, so the contract spans both (ADR-00033). */
export const ADMIN_SRC = resolve(process.cwd(), '../../../../asr-admin-portal/src/main/webui/src')
/** The Keycloak login theme: the e2e drivers drive its login pages as well (`kc-admin-badge`). */
export const KEYCLOAK_THEME_SRC = resolve(process.cwd(), '../../../../keycloak-theme/src')
const FRONTEND_ROOTS = [SRC, PARTICIPANT_PORTAL_SRC, SHARED_SRC, ADMIN_SRC, ADMIN_PORTAL_SRC, KEYCLOAK_THEME_SRC]
/** The theme is React, so its testids sit in `.tsx` files the portals do not have. */
const SOURCE_EXTENSIONS = ['.vue', '.ts', '.tsx']
export const E2E_DIR = resolve(process.cwd(), '../../../../test-automation')

/** An id a page object asks Playwright for, with the file that asks for it. */
export interface E2eTestId {
  readonly id: string
  readonly file: string
}

/** Everything the e2e module asks for, split into what is checkable and what is not. */
export interface E2eTestIdScan {
  /** Literal ids — the checkable ones. */
  readonly ids: readonly E2eTestId[]
  /**
   * Prefix-matching attribute selectors (`[data-testid^="terms-row-"]`), whose
   * `id` is the prefix. Checkable, but only against {@link isPrefixDefined}.
   */
  readonly prefixLookups: readonly E2eTestId[]
  /**
   * Interpolated lookups (`` getByTestId(`field-${name}`) ``). Their id is only
   * known at run time, so they are reported rather than checked.
   */
  readonly skippedTemplates: readonly E2eTestId[]
}

/**
 * An interpolated definition (`` :data-testid="`detail-${row.key}`" ``) together
 * with the vocabulary of the file that writes it.
 *
 * @apiNote `keys` holds every identifier and quoted word of that file outside a
 * `data-testid` value, plus those of the files it imports and the files that
 * import it. A suffix is therefore checked against something the file or its
 * direct neighbours actually name, rather than against "any word without a
 * hyphen".
 */
export interface FrontendPrefix {
  readonly prefix: string
  /** The whole template text between the backticks, e.g. `` required-summary-${field} ``. */
  readonly template: string
  readonly file: string
  readonly keys: ReadonlySet<string>
}

/** Everything the SPA defines: verbatim ids, plus prefixes of interpolated ones. */
export interface FrontendTestIdScan {
  readonly literals: ReadonlySet<string>
  readonly prefixes: readonly FrontendPrefix[]
  /**
   * The subset of {@link literals} admitted because a file computes its own
   * testid from same-file expressions. Only their possible returned string
   * values count; unrelated strings in the file never define an id.
   */
  readonly computedLiterals: ReadonlySet<string>
}

const GET_BY_TEST_ID_QUOTED = /getByTestId\(\s*(['"])([^'"\n]+)\1\s*\)/g
const GET_BY_TEST_ID_TEMPLATE = /getByTestId\(\s*`([^`\n]*)`\s*\)/g
/** `locator('[data-testid="wizard-next"]')`, and its `^=` / `*=` / `$=` variants. */
const ATTRIBUTE_SELECTOR = /\[\s*data-testid\s*([~^*$|]?=)\s*(['"])([^'"\n]*)\2\s*\]/g
const DEFINED_LITERAL = /(?<![:\w-])data-testid="([^"${}\n]+)"/g
const DEFINED_TEMPLATE = /:data-testid="`([^`\n]*)`"/g
/** A DOM binding is resolved from its own expression, never all strings in its file. */
const COMPUTED_BINDING = /:data-testid="([^"\n]+)"/g
/** `testId: 'nav-my-requests'` — an id handed to a rendering component. */
const TESTID_PROPERTY = /\btestId\s*[:=]\s*(['"])([^'"\n]+)\1/g
/** Explicit component props which forward an id to a DOM attribute. */
const TESTID_ATTRIBUTE = /(?<![\w:-])(:?)(?:(?:value-|copy-)?test-id|testid|(?:trigger|menu|field|accept|reject|head|flag|open)-testid)="([^"\n]+)"/g
/** A component's explicit per-control id map, such as ConfirmModal's note and confirm ids. */
const TESTID_RECORD = /:test-ids="([^"]+)"/g
/** `from '@/lib/queueSort'` — a module whose names the importing file can interpolate. */
const IMPORT_SPECIFIER = /\bfrom\s+(['"])([^'"\n]+)\1/g
/**
 * A `<RequiredMarker>` call site (COMP-826): it renders `required-<field>`,
 * derived inside the component rather than handed over whole.
 */
const REQUIRED_MARKER_TAG = /<RequiredMarker\b[^>]*\/?>/g
/** `field="legalName"` — the field name written straight into the template. */
const REQUIRED_MARKER_LITERAL_FIELD = /(?<!:)\bfield="([^"\n]+)"/
/** `:field="ADD_SYSTEM_FIELD"` — resolved only when that name is a same-file `const` string literal. */
const REQUIRED_MARKER_BOUND_FIELD = /:field="([^"\n]+)"/
/** An identifier or quoted word — the vocabulary a {@link FrontendPrefix} suffix is checked against. */
const WORD = /[A-Za-z_$][A-Za-z0-9_$]*/g

/**
 * The directory names the source scan walks past.
 *
 * `__tests__` is skipped on purpose: a vitest spec selects by
 * `[data-testid="…"]` in exactly the syntax a component defines one. Scanning
 * specs would let an id that nothing renders satisfy the check on the strength
 * of a test that also fails.
 */
const NOT_SOURCE = ['__tests__', 'node_modules', 'test-results', 'playwright-report']

/** Production sources only — see {@link NOT_SOURCE}. */
function sourceFilesUnder(dir: string, extensions: readonly string[]): string[] {
  const found: string[] = []
  for (const entry of readdirSync(dir)) {
    if (NOT_SOURCE.includes(entry)) {
      continue
    }
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) {
      found.push(...sourceFilesUnder(path, extensions))
    } else if (extensions.some((extension) => entry.endsWith(extension))) {
      found.push(path)
    }
  }
  return found
}

/**
 * Reads every `data-testid` the e2e module looks up, in all three forms it uses.
 *
 * Those forms are `getByTestId()` with a literal, `getByTestId()` with a
 * template, and a raw attribute selector.
 *
 * @apiNote the whole of `test-automation/` is scanned, not just
 * `drivers/pages/`: the helpers under `tests/` look ids up directly too, and
 * confining the scan to the page objects left those lookups outside the
 * contract entirely.
 * @returns each id with a path relative to {@link E2E_DIR}, so a failure
 * message names a file a reader can open rather than a path that differs per
 * checkout
 */
export function collectE2eTestIds(): E2eTestIdScan {
  const ids: E2eTestId[] = []
  const prefixLookups: E2eTestId[] = []
  const skippedTemplates: E2eTestId[] = []
  for (const path of sourceFilesUnder(E2E_DIR, ['.ts'])) {
    const source = readFileSync(path, 'utf8')
    const file = relative(E2E_DIR, path)
    for (const match of source.matchAll(GET_BY_TEST_ID_QUOTED)) {
      ids.push({ id: match[2], file })
    }
    for (const match of source.matchAll(GET_BY_TEST_ID_TEMPLATE)) {
      const raw = match[1]
      if (raw.includes('${')) {
        skippedTemplates.push({ id: raw, file })
      } else {
        ids.push({ id: raw, file })
      }
    }
    for (const match of source.matchAll(ATTRIBUTE_SELECTOR)) {
      const [, operator, , value] = match
      const lookup = { id: value, file }
      // `*=` and `$=` match a fragment rather than a whole id or a prefix, so
      // nothing in a source scan can confirm them. None is in use today; one
      // added later surfaces as a reported blind spot rather than as silence.
      if (operator === '=') {
        ids.push(lookup)
      } else if (operator === '^=') {
        prefixLookups.push(lookup)
      } else {
        skippedTemplates.push(lookup)
      }
    }
  }
  return { ids, prefixLookups, skippedTemplates }
}

/**
 * Reads every `data-testid` the SPA renders.
 *
 * An interpolated definition yields the literal text before its first `${`, so
 * `` `detail-${row.key}` `` admits any `detail-…` lookup.
 *
 * @apiNote that looseness is deliberate: the alternative is to model the
 * interpolated value, which no reader of source text can do.
 * @implNote indirect forms are read too, because ignoring them would report ids that the SPA does
 * render:
 *  - local bindings resolve only string results of their own constant/computed expression.
 *    Conditions and unrelated file strings are excluded.
 *  - a `testId: '…'` property, the id a file hands to a component that renders
 *    it (`useNavEntries`).
 *  - explicit id props and per-control `:test-ids` maps written at call sites.
 */
export function collectFrontendTestIds(): FrontendTestIdScan {
  return frontendTestIdsFromSources(new Map(
    FRONTEND_ROOTS.flatMap((root) => sourceFilesUnder(root, SOURCE_EXTENSIONS)).map(
      (path) => [path, readFileSync(path, 'utf8')] as const,
    ),
  ))
}

/** Scans supplied sources too, so parser rules can be proved without depending on today's checkout. */
export function frontendTestIdsFromSources(sources: ReadonlyMap<string, string>): FrontendTestIdScan {
  const literals = new Set<string>()
  const computedLiterals = new Set<string>()
  const prefixes: FrontendPrefix[] = []
  const neighbours = importNeighbours(sources)
  for (const [path, source] of sources) {
    for (const match of source.matchAll(DEFINED_LITERAL)) {
      literals.add(match[1])
    }
    const templates = [...source.matchAll(DEFINED_TEMPLATE)]
    if (templates.length > 0) {
      const keys = new Set(
        [path, ...(neighbours.get(path) ?? [])].flatMap((file) => [...vocabularyOf(sources.get(file) ?? '')]),
      )
      const file = relative(rootOf(path), path)
      for (const match of templates) {
        const prefix = match[1].split('${')[0]
        if (prefix.length > 0) {
          prefixes.push({ prefix, template: match[1], file, keys })
        }
      }
    }
    for (const match of source.matchAll(TESTID_PROPERTY)) {
      literals.add(match[2])
    }
    const values = sourceValues(source)
    for (const [, bound, value] of source.matchAll(TESTID_ATTRIBUTE)) {
      for (const id of bound ? values.outputs(parseExpression(value)) : [value]) literals.add(id)
    }
    for (const [, value] of source.matchAll(TESTID_RECORD)) {
      const expression = parseExpression(value)
      if (!expression || !ts.isObjectLiteralExpression(expression)) continue
      for (const property of expression.properties) {
        if (!ts.isPropertyAssignment(property)) continue
        for (const id of values.outputs(property.initializer)) literals.add(id)
      }
    }
    for (const tag of source.matchAll(REQUIRED_MARKER_TAG)) {
      const literalField = tag[0].match(REQUIRED_MARKER_LITERAL_FIELD)?.[1]
      const boundField = tag[0].match(REQUIRED_MARKER_BOUND_FIELD)?.[1]
      const field =
        literalField ??
        (boundField && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(boundField)
          ? constLiteralValue(boundField, source)
          : undefined)
      if (field) {
        literals.add(`required-${field}`)
      }
    }
    for (const [, binding] of source.matchAll(COMPUTED_BINDING)) {
      const expression = parseExpression(binding)
      for (const id of values.outputs(expression)) {
        literals.add(id)
        if (expression && ts.isIdentifier(expression)) computedLiterals.add(id)
      }
    }
  }
  return { literals, prefixes, computedLiterals }
}

function rootOf(path: string): string {
  return FRONTEND_ROOTS.find((root) => path.startsWith(root + '/')) ?? SRC
}

/**
 * For each source file, the files it imports and the files that import it.
 *
 * @apiNote an interpolated key is often named one file away from the
 * `:data-testid` that renders it: `RequestsListView` renders `` `tab-${tab}` ``
 * over `TAB_KEYS` from `@/lib/requestQueue`, and the shared `ValidationSummary`
 * renders `` `summary-${problem.name}` `` over the field names its caller passes
 * in. Both neighbours vouch for a key, one hop only, and only for a lookup the
 * spec registers by hand.
 * @implNote `@/x` resolves the way the core-ui overlay does (ADR-00033):
 * the importing file's own root first, then the installed package source.
 */
function importNeighbours(sources: ReadonlyMap<string, string>): ReadonlyMap<string, ReadonlySet<string>> {
  const neighbours = new Map<string, Set<string>>()
  const link = (from: string, to: string) => {
    for (const [a, b] of [[from, to], [to, from]]) {
      neighbours.set(a, (neighbours.get(a) ?? new Set()).add(b))
    }
  }
  for (const [path, source] of sources) {
    for (const [, , specifier] of source.matchAll(IMPORT_SPECIFIER)) {
      const bases = specifier.startsWith('@/')
        ? [rootOf(path), SHARED_SRC].map((root) => join(root, specifier.slice(2)))
        : specifier.startsWith('.')
          ? [resolve(dirname(path), specifier)]
          : []
      const target = bases
        .flatMap((base) => [base, ...SOURCE_EXTENSIONS.map((extension) => base + extension), join(base, 'index.ts')])
        .find((candidate) => sources.has(candidate))
      if (target && target !== path) {
        link(path, target)
      }
    }
  }
  return neighbours
}

/**
 * The string a same-file `const <name> = '…'` assigns, if any.
 *
 * @apiNote deliberately narrow: only a plain string-literal initializer
 * resolves. A `const` built from an expression, an import, or anything else
 * is left unresolved rather than guessed at.
 */
function constLiteralValue(name: string, source: string): string | undefined {
  return source.match(new RegExp(`\\bconst\\s+${name}\\s*=\\s*(['"])([^'"\\n]+)\\1`))?.[2]
}

/** Parses one binding as an expression; unsupported expressions remain unresolved. */
function parseExpression(value: string): ts.Expression | undefined {
  const statement = ts.createSourceFile('binding.ts', `const value = (${value})`, ts.ScriptTarget.Latest).statements[0]
  if (!statement || !ts.isVariableStatement(statement)) return undefined
  const initializer = statement.declarationList.declarations[0]?.initializer
  return initializer && ts.isParenthesizedExpression(initializer) ? initializer.expression : initializer
}

/**
 * Resolves literal results of local constants and computed/ref values. Conditions, calls to arbitrary functions,
 * props and object navigation are not results: harvesting their strings could conceal a missing DOM id.
 */
function sourceValues(source: string) {
  const script = source.includes('<script')
    ? [...source.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map((match) => match[1]).join('\n')
    : source
  const parsed = ts.createSourceFile('source.ts', script, ts.ScriptTarget.Latest)
  const constants = new Map<string, ts.Expression>()
  for (const statement of parsed.statements) {
    if (!ts.isVariableStatement(statement) || !(statement.declarationList.flags & ts.NodeFlags.Const)) continue
    for (const declaration of statement.declarationList.declarations) {
      if (ts.isIdentifier(declaration.name) && declaration.initializer) constants.set(declaration.name.text, declaration.initializer)
    }
  }
  function outputs(expression: ts.Expression | undefined, seen = new Set<string>()): string[] {
    if (!expression) return []
    if (ts.isStringLiteral(expression) || ts.isNoSubstitutionTemplateLiteral(expression)) return [expression.text]
    if (ts.isParenthesizedExpression(expression) || ts.isAsExpression(expression) || ts.isSatisfiesExpression(expression)) return outputs(expression.expression, seen)
    if (ts.isIdentifier(expression)) {
      if (seen.has(expression.text)) return []
      return outputs(constants.get(expression.text), new Set([...seen, expression.text]))
    }
    if (ts.isConditionalExpression(expression)) return [...outputs(expression.whenTrue, seen), ...outputs(expression.whenFalse, seen)]
    if (ts.isBinaryExpression(expression) && expression.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken) return [...outputs(expression.left, seen), ...outputs(expression.right, seen)]
    if (ts.isCallExpression(expression) && ts.isIdentifier(expression.expression) && ['computed', 'ref'].includes(expression.expression.text)) {
      const argument = expression.arguments[0]
      if (!argument) return []
      if (!ts.isArrowFunction(argument)) return outputs(argument, seen)
      if (!ts.isBlock(argument.body)) return outputs(argument.body, seen)
      const results: string[] = []
      const visit = (node: ts.Node) => {
        if (ts.isReturnStatement(node)) results.push(...outputs(node.expression, seen))
        else if (!ts.isFunctionLike(node)) ts.forEachChild(node, visit)
      }
      ts.forEachChild(argument.body, visit)
      return results
    }
    return []
  }
  return { outputs }
}

/**
 * Every identifier and quoted word the file names outside a `data-testid` value.
 *
 * @implNote the testid values are removed first so a suffix cannot vouch for
 * itself. The question is whether the file still names the key independently of
 * the attribute under test.
 */
function vocabularyOf(source: string): ReadonlySet<string> {
  const withoutTestIds = source.replace(DEFINED_LITERAL, '').replace(DEFINED_TEMPLATE, '')
  return new Set(withoutTestIds.match(WORD) ?? [])
}

/**
 * True only when the SPA defines this id verbatim.
 *
 * Interpolated definitions deliberately do not count.
 *
 * @apiNote `field-` and `applicantEmail` both live in `RegisterView.vue`. Any
 * prefix rule wide enough to admit `field-applicantEmail` therefore still admits
 * it once its literal definition is renamed away, which is the COMP-790 incident
 * this guard exists to catch. A lookup only an interpolation can produce is
 * registered by hand in the spec, and checked by {@link interpolationOf}
 * instead.
 */
export function isDefined(id: string, frontend: FrontendTestIdScan): boolean {
  return frontend.literals.has(id)
}

/**
 * The interpolated definition that can produce this id, if any.
 *
 * @implNote two conditions, both narrow on purpose. The suffix is a single
 * hyphen-free segment, because every value interpolated into a testid here is
 * one identifier-shaped key (`kvkNumber`, `activities`). The defining file must
 * still name that key. So `details-tab-activities` resolves and
 * `details-tab-activitiesX` does not, and dropping the `activities` tab from
 * `RequestDetailsView.vue` turns the lookup red.
 */
/**
 * True when the SPA can render at least one id starting with this prefix.
 *
 * @apiNote weaker than {@link isDefined} by nature, because a `^=` selector
 * names no id. It still catches the case that matters: a whole family of ids the
 * SPA stopped rendering, which leaves the selector matching nothing and the e2e
 * assertion passing on an empty locator count.
 */
export function isPrefixDefined(prefix: string, frontend: FrontendTestIdScan): boolean {
  return (
    [...frontend.literals].some((literal) => literal.startsWith(prefix)) ||
    frontend.prefixes.some(
      ({ prefix: defined }) => defined.startsWith(prefix) || prefix.startsWith(defined),
    )
  )
}

/**
 * An interpolated definition whose keys are an exported constant, not words of
 * the defining file: `StepYourDetails` renders `` `required-summary-${field}` ``
 * over `REQUIRED_STEP1_FIELDS`.
 *
 * @apiNote stricter than {@link interpolationOf}, whose vocabulary check accepts
 * any word the file or a neighbour names. `street` is named by the field caps and
 * the form model too, so renaming it in the required list would stay green there.
 * Here the suffix must be a member of the very constant the template iterates.
 */
export interface EnumeratedInterpolation {
  /**
   * The template verbatim, because a prefix match is too weak.
   *
   * @apiNote the same file renders `` `required-summary-${field.name}` `` for
   * the identifier fields, which would keep a renamed
   * `` `required-summary-${field}` `` alive.
   */
  readonly template: string
  /** The defining file, relative to its frontend root, as in {@link FrontendPrefix.file}. */
  readonly file: string
  readonly keys: readonly string[]
}

/**
 * The literal text around an enumerated template's one placeholder.
 *
 * @throws Error when the template has no placeholder or more than one, because
 * a single key cannot fill two slots and guessing which one it fills would let
 * a wrong id through.
 */
function templateParts(template: string): { prefix: string; suffix: string } {
  const [prefix, rest, ...more] = template.split('${')
  const close = rest?.indexOf('}') ?? -1
  if (rest === undefined || more.length > 0 || close < 0) {
    throw new Error(`enumerated template must have exactly one \${…} placeholder: ${template}`)
  }
  return { prefix, suffix: rest.slice(close + 1) }
}

/**
 * The enumerated interpolation that renders this id, if any.
 *
 * @implNote matches the literal text on both sides of the placeholder, so
 * `` `a-${k}-b` `` accepts `a-street-b` and rejects `a-street`.
 */
export function enumeratedInterpolationOf(
  id: string,
  enumerated: readonly EnumeratedInterpolation[],
): EnumeratedInterpolation | undefined {
  return enumerated.find(({ template, keys }) => {
    const { prefix, suffix } = templateParts(template)
    return (
      id.length >= prefix.length + suffix.length &&
      id.startsWith(prefix) &&
      id.endsWith(suffix) &&
      keys.includes(id.slice(prefix.length, id.length - suffix.length))
    )
  })
}

/** True when the defining file still carries the template an enumerated interpolation names. */
export function isTemplateLive(
  { template, file }: EnumeratedInterpolation,
  frontend: FrontendTestIdScan,
): boolean {
  return frontend.prefixes.some((defined) => defined.template === template && defined.file === file)
}

export function interpolationOf(
  id: string,
  frontend: FrontendTestIdScan,
): FrontendPrefix | undefined {
  return frontend.prefixes.find(({ prefix, keys }) => {
    const suffix = id.startsWith(prefix) ? id.slice(prefix.length) : ''
    return suffix.length > 0 && !suffix.includes('-') && keys.has(suffix)
  })
}
