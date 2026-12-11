// Syntax-only check of .ts/.tsx/.vue files, fast enough for a pre-commit hook.
//
//   node scripts/check-syntax.mjs [--index] <path>...
//
// Reports parse errors only: an unbalanced brace a merge resolution dropped, a
// stray conflict marker, a malformed template. Type errors are vue-tsc's job in
// the build. This check costs about a second, so a commit catches what would
// otherwise surface only when the full gate or a review runs the frontend.
//
// --index reads each path's STAGED content (`git show :<path>`), so the hook
// judges what is being committed rather than the working tree. Git resolves a
// `./`-prefixed path against the cwd and a bare one against the repository root.
//
// Exit 0 when every file parses, 1 when any does not, 2 on a usage error.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import { parse as parseSfc } from 'vue/compiler-sfc'

const args = process.argv.slice(2)
const fromIndex = args[0] === '--index'
const paths = fromIndex ? args.slice(1) : args
if (paths.length === 0) {
  console.error('usage: check-syntax.mjs [--index] <path>...')
  process.exit(2)
}

const read = (path) =>
  fromIndex
    ? execFileSync('git', ['show', `:${path}`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    : readFileSync(path, 'utf8')

/** Parse errors of one TypeScript source, as `line:col message` strings offset by `lineOffset`. */
function tsErrors(fileName, source, kind, lineOffset = 0) {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, kind)
  return sf.parseDiagnostics.map((d) => {
    const { line, character } = sf.getLineAndCharacterOfPosition(d.start ?? 0)
    return `${line + 1 + lineOffset}:${character + 1} ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`
  })
}

function vueErrors(path, source) {
  const { descriptor, errors } = parseSfc(source, { filename: path })
  const found = errors.map((e) =>
    e.loc ? `${e.loc.start.line}:${e.loc.start.column} ${e.message}` : String(e.message ?? e),
  )
  for (const block of [descriptor.script, descriptor.scriptSetup]) {
    if (!block) continue
    const kind = block.lang === 'tsx' ? ts.ScriptKind.TSX : ts.ScriptKind.TS
    found.push(...tsErrors(path, block.content, kind, block.loc.start.line - 1))
  }
  return found
}

let failed = false
for (const path of paths) {
  let source
  try {
    source = read(path)
  } catch (e) {
    console.error(`${path}: cannot read — ${String(e.stderr ?? e.message).trim()}`)
    failed = true
    continue
  }
  const errors = path.endsWith('.vue')
    ? vueErrors(path, source)
    : tsErrors(path, source, path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  for (const e of errors) console.error(`${path}:${e}`)
  if (errors.length > 0) failed = true
}
process.exit(failed ? 1 : 0)
