import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

/**
 * COMP-778: no view or component may call `URL.createObjectURL` directly, or import
 * `onboardingDataSource.downloadDocument`, once `lib/documentAccess.ts` owns blob object-URL
 * lifetime. A directory sweep rather than a name list (per `docCommentBudget.spec.ts`'s own
 * rationale): a list is what lets a NEW view quietly reintroduce the pattern this ticket removed,
 * unnoticed by any test naming only the old offenders.
 */
const ROOTS = ['src/views', 'src/components']

function sourceFiles(dir: string): string[] {
  const entries = readdirSync(dir, { withFileTypes: true })
  return entries.flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return sourceFiles(path)
    if (entry.name.endsWith('.vue') || (entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts'))) {
      return [path]
    }
    return []
  })
}

// documentAccess.ts itself lives under src/lib, outside both roots swept here — it IS the module
// that is allowed to call the browser API and the seam method directly.
const files = ROOTS.flatMap((root) => sourceFiles(resolve(process.cwd(), root)))

describe('document blob access stays behind lib/documentAccess.ts', () => {
  it.each(files)('%s does not call URL.createObjectURL directly', (path) => {
    const source = readFileSync(path, 'utf-8')
    expect(source).not.toContain('createObjectURL')
  })

  it.each(files)('%s does not call onboardingDataSource.downloadDocument directly', (path) => {
    const source = readFileSync(path, 'utf-8')
    expect(source).not.toMatch(/onboardingDataSource\s*\.\s*downloadDocument\s*\(/)
  })
})
