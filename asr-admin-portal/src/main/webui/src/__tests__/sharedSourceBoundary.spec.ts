import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const SRC = resolve(process.cwd(), 'src')
const SHARED_PACKAGE_ROOT = resolve(process.cwd(), 'node_modules/@basic-data-infrastructure/core-ui')
const SHARED_SRC = resolve(SHARED_PACKAGE_ROOT, 'src')
const SHARED_PACKAGE = resolve(SHARED_PACKAGE_ROOT, 'package.json')

// The portal-shared rules (ADR-00033, bdi-core/portal-shared/README.md): the `@/` overlay is only
// safe while shared code stays self-contained and no portal file shadows a shared one.

const SOURCE = /\.(ts|vue)$/
const SPECIFIER = /(?:\bfrom\s+|\bimport\s*\(\s*|^\s*import\s+)(['"])([^'"]+)\1/gm
const CANDIDATE_SUFFIXES = ['', '.ts', '.vue', '.json', '.d.ts', '/index.ts']

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) {
      return entry === 'node_modules' ? [] : filesUnder(path)
    }
    return [path]
  })
}

const isFile = (path: string) => statSync(path, { throwIfNoEntry: false })?.isFile() ?? false
const resolvesUnder = (base: string) => CANDIDATE_SUFFIXES.some((suffix) => isFile(base + suffix))

function specifiersOf(path: string): string[] {
  return [...readFileSync(path, 'utf8').matchAll(SPECIFIER)].map((match) => match[2])
}

const sharedSources = filesUnder(SHARED_SRC).filter((path) => SOURCE.test(path))

describe('portal-shared boundary', () => {
  it('declares a packable @basic-data-infrastructure/core-ui package with public source subpaths', () => {
    const manifest = JSON.parse(readFileSync(SHARED_PACKAGE, 'utf8'))

    expect(manifest.name).toBe('@basic-data-infrastructure/core-ui')
    expect(manifest.exports['./*']).toBe('./src/*')
    expect(manifest.files).toContain('src')
    expect(manifest.peerDependencies).toEqual(
      expect.objectContaining({ vue: '^3.5.13', pinia: '^3.0.1', primevue: '^4.2.5' }),
    )
  })

  it('has shared sources to guard', () => {
    // Every assertion below holds vacuously over no files.
    expect(sharedSources.length).toBeGreaterThan(0)
  })

  it('resolves every local import of shared code inside portal-shared', () => {
    const leaks = sharedSources.flatMap((path) =>
      specifiersOf(path)
        .filter((specifier) => specifier.startsWith('@/') || specifier.startsWith('.'))
        .filter((specifier) => {
          if (specifier.startsWith('@/')) return true
          // A Vite query (`./tokens.css?raw`) names the same file; resolve the path without it.
          const target = resolve(dirname(path), specifier.replace(/\?.*$/, ''))
          return !target.startsWith(SHARED_SRC) || !resolvesUnder(target)
        })
        .map((specifier) => `${relative(SHARED_SRC, path)} -> ${specifier}`),
    )

    expect(leaks, 'package-local imports must be relative and resolve inside core-ui').toEqual([])
  })

  it('imports only the bare packages vite.config.ts dedupes', () => {
    const declared = readFileSync(resolve(SRC, '../vite.config.ts'), 'utf8').match(
      /const SHARED_PACKAGES = \[([^\]]*)\]/,
    )?.[1]
    const packages = new Set([...(declared ?? '').matchAll(/'([^']+)'/g)].map((match) => match[1]))
    const packageOf = (specifier: string) =>
      specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/')

    const undeclared = sharedSources.flatMap((path) =>
      specifiersOf(path)
        .filter((specifier) => !specifier.startsWith('@/') && !specifier.startsWith('.'))
        .filter((specifier) => !packages.has(packageOf(specifier)))
        .map((specifier) => `${relative(SHARED_SRC, path)} -> ${specifier}`),
    )

    expect(packages.size, 'SHARED_PACKAGES is read from vite.config.ts').toBeGreaterThan(0)
    const manifest = JSON.parse(readFileSync(SHARED_PACKAGE, 'utf8'))
    expect([...packages].filter((name) => !manifest.peerDependencies[name])).toEqual([])
    expect(
      undeclared,
      'add the package to SHARED_PACKAGES (vite.config.ts) and to tsconfig.app.json paths',
    ).toEqual([])
  })

  it('never shadows a shared file with a portal file of the same path', () => {
    const shadowed = filesUnder(SHARED_SRC)
      .map((path) => relative(SHARED_SRC, path))
      .filter((path) => isFile(join(SRC, path)))

    expect(shadowed, 'the overlay would pick the portal copy for this portal only').toEqual([])
  })
})
