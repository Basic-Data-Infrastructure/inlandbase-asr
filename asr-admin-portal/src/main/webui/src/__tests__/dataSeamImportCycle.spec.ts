import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

// The data seam's barrel (`data/index.ts`) imports the mock and API sources at runtime to pick one. When one of them
// imports a runtime value back from the barrel, the cycle only works while the barrel loads first. After a dev-server
// reload the mock loads first (mockScenarios imports it directly), the barrel reads `mockOnboardingDataSource` before
// it exists, and the page goes white. Types are erased, so `import type` from the barrel is fine.

const DATA = resolve(process.cwd(), 'node_modules/@basic-data-infrastructure/core-ui/src/data')
const BARREL = join(DATA, 'index.ts')
const IMPORT = /(?:^|\n)\s*(import|export)\s+(type\s+)?([\s\S]*?)\s+from\s+(['"])([^'"]+)\4/g

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry)
    return statSync(path).isDirectory() ? filesUnder(path) : /\.ts$/.test(entry) ? [path] : []
  })
}

const isBarrel = (from: string, specifier: string) => {
  if (!specifier.startsWith('.')) return false
  const target = resolve(dirname(from), specifier)
  return target === DATA || target === BARREL || target + '.ts' === BARREL
}

/** True when the import clause brings in at least one runtime value (a name without `type`). */
const bringsValues = (clause: string) => {
  const named = clause.match(/\{([\s\S]*)\}/)
  const defaultOrNamespace = clause.replace(/\{[\s\S]*\}/, '').replace(/,/g, '').trim()
  if (defaultOrNamespace !== '') return true
  return (named?.[1] ?? '')
    .split(',')
    .map((name) => name.trim())
    .some((name) => name !== '' && !name.startsWith('type '))
}

const sources = ['mock', 'api'].flatMap((dir) => filesUnder(join(DATA, dir)))

describe('data seam import cycle', () => {
  it('has mock and API sources to guard', () => {
    expect(sources.length).toBeGreaterThan(0)
  })

  it('never imports a runtime value from the data barrel inside the mock and API sources', () => {
    const offenders = sources.flatMap((path) =>
      [...readFileSync(path, 'utf8').matchAll(IMPORT)]
        .filter(([, , typeOnly, clause, , specifier]) => !typeOnly && isBarrel(path, specifier) && bringsValues(clause))
        .map(([, , , clause, , specifier]) => `${relative(DATA, path)}: { ${clause.replace(/\s+/g, ' ')} } from '${specifier}'`),
    )

    expect(offenders, 'import runtime values from their own module (e.g. ../importErrors), not the barrel').toEqual([])
  })
})
