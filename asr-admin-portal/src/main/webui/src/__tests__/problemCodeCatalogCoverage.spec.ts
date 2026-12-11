import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import { i18n } from '@/i18n'

/**
 * Every problem code the backend can emit has a non-blank `errors.<code>.default` sentence in every language, so a
 * failure never reaches a user as the backend's English detail. The code list is derived from the backend source
 * (concrete ProblemException subclasses plus every `urn:asr:problem:` literal, which covers the BFF codes), not
 * restated here.
 *
 * This spec covers the CTN application's own source (asr-service and the participant portal BFF). The libraries check
 * their own problem codes against Core's catalog in their own test phase (bdi-core-runtime and bdi-marketplace-checks),
 * so no admin-portal spec reads library source from the disk.
 *
 * Vitest runs from the webui directory, four levels below the repository root.
 */
const ROOT = resolve(process.cwd(), '../../../..')
const BACKEND_SOURCE_ROOTS = [join(ROOT, 'asr-service/src/main/java')]
const LITERAL_ROOTS = [...BACKEND_SOURCE_ROOTS, join(ROOT, 'asr-participant-portal/src/main/java')]

function javaFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) return javaFiles(path)
    return path.endsWith('.java') ? [path] : []
  })
}

interface JavaClass {
  name: string
  parent: string
  isAbstract: boolean
  typeLiteral?: string
  typeOverrideUnreadable: boolean
}

const classes = new Map<string, JavaClass>()
for (const path of BACKEND_SOURCE_ROOTS.flatMap(javaFiles)) {
  const text = readFileSync(path, 'utf8')
  const decl = /\b((?:abstract\s+)?)class\s+(\w+)(?:<[^>]*>)?\s+extends\s+(\w+)/.exec(text)
  if (!decl) continue
  const override = /URI\s+getType\(\)\s*\{([^}]*)\}/.exec(text)?.[1]
  const literal = override ? /Failures\.urn\(\s*"([^"]+)"\s*\)/.exec(override)?.[1] : undefined
  classes.set(decl[2]!, {
    name: decl[2]!,
    parent: decl[3]!,
    isAbstract: decl[1]!.trim() === 'abstract',
    typeLiteral: literal,
    typeOverrideUnreadable: override !== undefined && literal === undefined,
  })
}

/**
 * A class is a problem when its parent chain reaches `ProblemException`. A chain may leave the scanned source into a
 * library base class (`ValidationProblemException`), which is not on the disk here: a parent that is not scanned and is
 * named `...ProblemException` is taken as a library problem base.
 */
function isProblem(name: string): boolean {
  for (let current = classes.get(name); current; current = classes.get(current.parent)) {
    if (current.parent === 'ProblemException') return true
    if (!classes.has(current.parent) && current.parent.endsWith('ProblemException')) return true
  }
  return false
}

/** The `Failures.urnFromClass` rule: drop a trailing `Exception`, camelCase to kebab-case. */
function slugFromClass(name: string): string {
  const base = name.endsWith('Exception') ? name.slice(0, -'Exception'.length) : name
  return base.replace(/([a-z])([A-Z]+)/g, '$1-$2').toLowerCase()
}

const unresolvedClasses: string[] = []
const slugs = new Set<string>()

for (const cls of classes.values()) {
  if (cls.isAbstract || !isProblem(cls.name)) continue
  // The nearest getType() override on the way up wins, as it does at runtime.
  let slug: string | undefined
  let unreadable = false
  for (let c: JavaClass | undefined = cls; c && c.name !== 'ProblemException'; c = classes.get(c.parent)) {
    if (c.typeOverrideUnreadable) unreadable = true
    if (c.typeLiteral) {
      slug = c.typeLiteral
      break
    }
    if (c.typeOverrideUnreadable) break
  }
  if (unreadable && !slug) unresolvedClasses.push(cls.name)
  else slugs.add(slug ?? slugFromClass(cls.name))
}

for (const root of LITERAL_ROOTS) {
  for (const path of javaFiles(root)) {
    // Comment lines only illustrate the rule; a literal in code is a code the backend emits.
    const code = readFileSync(path, 'utf8')
      .split('\n')
      .filter((line) => !/^\s*(\*|\/\/|\/\*)/.test(line))
      .join('\n')
    for (const match of code.matchAll(/urn:asr:problem:([a-z][a-z0-9-]*)/g)) slugs.add(match[1]!)
  }
}

const CODES = [...slugs].sort()

describe('every backend problem code has a catalog sentence', () => {
  it('derives a non-trivial code set from the backend source', () => {
    expect(CODES.length).toBeGreaterThanOrEqual(3)
    // Literal and class-derived families, so losing either derivation path fails here.
    const representative = ['insufficient-assurance', 'missing-kvk-number', 'single-request-validation']
    for (const code of representative) {
      expect(CODES).toContain(code)
    }
  })

  it('resolves the type of every concrete problem class', () => {
    expect(unresolvedClasses, 'problem classes whose getType() is not a Failures.urn literal').toEqual([])
  })

  describe.each(['en-GB', 'nl-NL', 'de-DE'] as const)('%s', (locale) => {
    it.each(CODES)('errors.%s.default', (code) => {
      const key = `errors.${code}.default`
      expect(i18n.global.te(key, locale), `${key} is missing in ${locale}`).toBe(true)
      expect(String(i18n.global.t(key, {}, { locale })).trim(), `${key} is blank in ${locale}`).not.toBe('')
    })
  })
})
