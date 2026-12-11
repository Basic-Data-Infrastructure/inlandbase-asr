// @vitest-environment node
import { spawnSync } from 'node:child_process'
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'

// Both portals generate core-ui's src/data/api-types.gen.d.ts, and under `./mvnw -T` one portal's
// generate:api runs while the other's vue-tsc and vitest read the shared source. The generator never
// writes that file in place, and its scratch directory lives in the calling portal's node_modules/.cache.
const GENERATOR = resolve(process.cwd(), 'node_modules/@basic-data-infrastructure/core-ui/scripts/generate-api-types.mjs')
// The spec tests the generator's file handling, not the API: a one-path document generates in about
// half the time of the real snapshot, which the build's own generate:api step already exercises.
const OPENAPI_FIXTURE = resolve(process.cwd(), 'src/__tests__/fixtures/minimal-openapi.json')
// Every test starts a real Node process that loads openapi-typescript and the TypeScript compiler:
// under a second on an idle machine, but past vitest's 5s default for in-process unit tests when the
// portal's spec files run in parallel on a contended laptop build.
const GENERATOR_TEST_TIMEOUT_MS = 30_000
const PORTAL_PACKAGES = ['asr-admin-portal', 'asr-participant-portal'].map((portal) =>
  resolve(process.cwd(), `../../../../${portal}/src/main/webui/package.json`),
)

let work: string
let output: string
let generatedOnce: string

beforeEach(() => {
  work = mkdtempSync(join(tmpdir(), 'generate-api-types-'))
  output = join(work, 'src/data/api-types.gen.d.ts')
  mkdirSync(dirname(output), { recursive: true })
})

afterEach(() => rmSync(work, { recursive: true, force: true }))

// One real generation, shared by the tests that need an up-to-date file but do not test generation
// itself, so a busy build pays for it once and not once per test.
beforeAll(() => {
  const scratch = mkdtempSync(join(tmpdir(), 'generate-api-types-once-'))
  const file = join(scratch, 'api-types.gen.d.ts')
  const run = spawnSync(process.execPath, [GENERATOR, OPENAPI_FIXTURE, file, scratch], {
    cwd: process.cwd(),
    encoding: 'utf8',
  })
  expect(run.status, run.stderr).toBe(0)
  generatedOnce = readFileSync(file, 'utf8')
  rmSync(scratch, { recursive: true, force: true })
}, GENERATOR_TEST_TIMEOUT_MS)

// The generator resolves openapi-typescript from the portal it runs for, so it runs from this webui.
const generate = (input = OPENAPI_FIXTURE) =>
  spawnSync(process.execPath, [GENERATOR, input, output, work], { cwd: process.cwd(), encoding: 'utf8' })

const identity = (path: string) => {
  const { ino, mtimeMs } = statSync(path)
  return { ino, mtimeMs }
}

describe('generate-api-types', { timeout: GENERATOR_TEST_TIMEOUT_MS }, () => {
  it('replaces a stale file by rename, so a reader never sees it half-written', () => {
    writeFileSync(output, 'stale')
    const before = identity(output)

    expect(generate().status).toBe(0)

    expect(readFileSync(output, 'utf8')).toContain('export interface paths')
    expect(identity(output).ino, 'an in-place write keeps the inode').not.toBe(before.ino)
  })

  it('leaves an up-to-date file untouched', () => {
    writeFileSync(output, generatedOnce)
    const before = identity(output)

    expect(generate().status).toBe(0)

    expect(identity(output)).toEqual(before)
  })

  it('keeps the old file and leaves no scratch file when generation fails', () => {
    writeFileSync(output, 'previous')

    const run = generate(join(work, 'missing.json'))

    expect(run.status).not.toBe(0)
    expect(readFileSync(output, 'utf8')).toBe('previous')
    expect(readdirSync(dirname(output))).toEqual(['api-types.gen.d.ts'])
    expect(readdirSync(work).sort()).toEqual(['src'])
  })

  it('refuses to replace the file across filesystems, keeping the old file and leaving no scratch directory', () => {
    // A preload that makes the final rename fail as it does when node_modules is on another filesystem.
    const preload = join(work, 'exdev-preload.mjs')
    writeFileSync(
      preload,
      [
        "import fs from 'node:fs'",
        "import module from 'node:module'",
        'const rename = fs.renameSync',
        'fs.renameSync = (from, to) => {',
        "  if (String(to) === process.argv[3]) throw Object.assign(new Error('cross-device link not permitted'), { code: 'EXDEV' })",
        '  return rename(from, to)',
        '}',
        'module.syncBuiltinESMExports()',
        '',
      ].join('\n'),
    )
    writeFileSync(output, 'stale')

    const run = spawnSync(process.execPath, ['--import', preload, GENERATOR, OPENAPI_FIXTURE, output, work], {
      cwd: process.cwd(),
      encoding: 'utf8',
    })

    expect(run.status, run.stderr).toBe(1)
    expect(run.stderr).toContain('different filesystems')
    expect(readFileSync(output, 'utf8')).toBe('stale')
    expect(readdirSync(work).sort(), 'no generate-api-types-* scratch directory').toEqual(['exdev-preload.mjs', 'src'])
  })

  it('leaves no scratch file next to the output or in the scratch root after a success', () => {
    expect(generate().status).toBe(0)

    expect(readdirSync(dirname(output))).toEqual(['api-types.gen.d.ts'])
    expect(readdirSync(work).sort()).toEqual(['src'])
  })

  it('keeps its scratch directory in the calling portal\'s node_modules/.cache by default', () => {
    // A throwaway core-ui and a portal whose node_modules holds only openapi-typescript.
    const shared = join(work, 'core-ui')
    mkdirSync(join(shared, 'scripts'), { recursive: true })
    mkdirSync(join(shared, 'openapi'))
    mkdirSync(join(shared, 'src/data'), { recursive: true })
    copyFileSync(GENERATOR, join(shared, 'scripts/generate-api-types.mjs'))
    copyFileSync(OPENAPI_FIXTURE, join(shared, 'openapi/openapi.json'))
    const webui = join(work, 'webui')
    mkdirSync(join(webui, 'node_modules'), { recursive: true })
    writeFileSync(join(webui, 'package.json'), '{}')
    symlinkSync(resolve(process.cwd(), 'node_modules/openapi-typescript'), join(webui, 'node_modules/openapi-typescript'))

    const run = spawnSync(process.execPath, [join(shared, 'scripts/generate-api-types.mjs')], {
      cwd: webui,
      encoding: 'utf8',
    })

    expect(run.status, run.stderr).toBe(0)
    expect(readFileSync(join(shared, 'src/data/api-types.gen.d.ts'), 'utf8')).toContain('export interface paths')
    expect(readdirSync(join(webui, 'node_modules/.cache')), 'the scratch root, emptied after the run').toEqual([])
    expect(readdirSync(shared).sort()).toEqual(['openapi', 'scripts', 'src'])
    expect(readdirSync(join(shared, 'src/data'))).toEqual(['api-types.gen.d.ts'])
  })

  it.each(PORTAL_PACKAGES)('is the only writer of the shared types in %s', (packageJson) => {
    const scripts: Record<string, string> = JSON.parse(readFileSync(packageJson, 'utf8')).scripts

    expect(scripts['generate:api']).toContain('node_modules/@basic-data-infrastructure/core-ui/scripts/generate-api-types.mjs')
    for (const [name, script] of Object.entries(scripts)) {
      expect(script, `${name} writes the shared types without the generator`).not.toMatch(/openapi-typescript/)
    }
  })
})
