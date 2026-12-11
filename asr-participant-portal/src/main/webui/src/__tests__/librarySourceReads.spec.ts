import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import { REPO_ROOT } from './designFeedback'

/**
 * Portal tests read the portal libraries only as installed packages, under `node_modules/@basic-data-infrastructure/…`. Their
 * source is not in this repository after the split (TDR-INLANDBASE-0100), and scripts/publish/consumer-build.sh hides it. That
 * job runs only when the publishing scripts change, so this guard keeps the rule in every portal build.
 *
 * @implNote A literal that starts with a library directory (`'bdi-core/portal-shared'`) or holds one as a path segment
 * (`` `${REPO_ROOT}/portal-admin/src` ``) is flagged. Comment lines and lines opening with an object key are skipped; a
 * key maps a cited directory to its installed package (designFeedback.ts). Vitest runs from the webui directory.
 */
const WEBUI_SOURCES = ['asr-participant-portal/src/main/webui/src', 'asr-admin-portal/src/main/webui/src'].map((root) =>
  resolve(REPO_ROOT, root),
)
const SELF = 'librarySourceReads.spec.ts'
const LIBRARY_LITERAL = /(['"`])(?:\.\.\/)*(?:bdi-core\/)?portal-(?:shared|participant|admin)(?:\/[^'"`]*)?\1/g
const LIBRARY_SEGMENT = /\/portal-(?:shared|participant|admin)(?=[/'"`])/g
const COMMENT_LINE = /^\s*(\/\/|\*|\/\*)/
const KEY_LINE = /^\s*(['"])(?:bdi-core\/)?portal-(?:shared|participant|admin)\1\s*:/

function testFilesUnder(dir: string, inTests = false): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) {
      return entry.name === 'node_modules' ? [] : testFilesUnder(path, inTests || entry.name === '__tests__')
    }
    const isTest = (inTests && /\.tsx?$/.test(entry.name)) || entry.name.endsWith('.spec.ts')
    return isTest && entry.name !== SELF ? [path] : []
  })
}

/** Every library path a test file names, as `file:line: literal`. */
function libraryPathsIn(file: string, text: string): string[] {
  return text.split('\n').flatMap((line, index) => {
    if (COMMENT_LINE.test(line) || KEY_LINE.test(line)) {
      return []
    }
    const literals = [...line.matchAll(LIBRARY_LITERAL)]
    const matches = literals.length > 0 ? literals : [...line.matchAll(LIBRARY_SEGMENT)]
    return matches.map((match) => `${file}:${index + 1}: ${match[0]}`)
  })
}

describe('libraryPathsIn', () => {
  it('flags a library source path and leaves an installed-package path alone', () => {
    expect(
      libraryPathsIn('x.ts', [
        "resolve(process.cwd(), '../../../../bdi-core/portal-admin/src')",
        "resolve(REPO_ROOT, 'portal-shared')",
        "  'bdi-core/portal-participant/src',",
        "resolve(process.cwd(), 'node_modules/@basic-data-infrastructure/core-ui/src')",
        "describe('portal-shared boundary', () => {",
        " * names `bdi-core/portal-shared/src/theme/tokens.css` in a comment",
        "  'bdi-core/portal-admin': ADMIN_PORTAL,",
        'readFileSync(`${REPO_ROOT}/portal-admin/src/routes.ts`)',
        "const root = shared ? 'portal-shared' : 'portal-admin'",
        "  case 'portal-participant':",
        "resolve(REPO_ROOT, 'asr-participant-portal/src/main/webui')",
      ].join('\n')),
    ).toEqual([
      "x.ts:1: '../../../../bdi-core/portal-admin/src'",
      "x.ts:2: 'portal-shared'",
      "x.ts:3: 'bdi-core/portal-participant/src'",
      'x.ts:8: /portal-admin',
      "x.ts:9: 'portal-shared'",
      "x.ts:9: 'portal-admin'",
      "x.ts:10: 'portal-participant'",
    ])
  })
})

describe('portal tests', () => {
  it('read the portal libraries only as installed packages, never from the repository', () => {
    const files = WEBUI_SOURCES.flatMap((root) => testFilesUnder(root))
    expect(files.length).toBeGreaterThan(100)

    const reads = files.flatMap((path) => libraryPathsIn(relative(REPO_ROOT, path), readFileSync(path, 'utf8')))

    expect(reads, 'read node_modules/@basic-data-infrastructure/<package>/… instead, or move the check to the library').toEqual([])
  })
})
