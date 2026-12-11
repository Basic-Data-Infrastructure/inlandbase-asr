import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import deDE from '@/i18n/locales/de-DE.json'
import enGB from '@/i18n/locales/en-GB.json'
import nlNL from '@/i18n/locales/nl-NL.json'

/**
 * Every message key a template or script names literally must exist in every catalog: a missing key renders as the
 * raw dotted key on screen, and the parity spec cannot see it because it only compares the catalogs to each other.
 *
 * The scan reads core-ui and both portals' non-test sources from disk and extracts each string literal passed
 * as the first argument of a bare `t(`, `$t(` or `te(`. Out of a static scan's reach, and not checked here: keys built
 * from a template literal or a variable, keys held in string constants and passed in later, calls preceded by a dot
 * (`i18n.global.t('x')`, `this.$t('x')`), and single-segment keys (the pattern needs at least one dot).
 */
type MessageTree = { [key: string]: string | MessageTree }

const SOURCE_ROOTS = [
  'src',
  'node_modules/@basic-data-infrastructure/core-ui/src',
  'node_modules/@basic-data-infrastructure/participant-portal/src',
  'node_modules/@basic-data-infrastructure/admin-portal/src',
  '../../../../asr-admin-portal/src/main/webui/src',
].map((root) => resolve(process.cwd(), root))

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === '__tests__' || entry.name === 'node_modules' ? [] : sourceFiles(path)
    const isSource = entry.name.endsWith('.vue') || entry.name.endsWith('.ts')
    return isSource && !entry.name.endsWith('.spec.ts') && !entry.name.endsWith('.d.ts') ? [path] : []
  })
}

const KEY_CALL = /(?<![\w.])\$?(?:t|te)\(\s*(['"])([A-Za-z][\w-]*(?:\.[\w-]+)+)\1/g

function literalKeys(): Map<string, string> {
  const found = new Map<string, string>()
  for (const file of SOURCE_ROOTS.flatMap(sourceFiles)) {
    for (const match of readFileSync(file, 'utf-8').matchAll(KEY_CALL)) {
      if (!found.has(match[2])) found.set(match[2], file)
    }
  }
  return found
}

function resolvesIn(catalog: MessageTree, key: string): boolean {
  let node: string | MessageTree | undefined = catalog
  for (const segment of key.split('.')) {
    if (typeof node !== 'object' || !(segment in node)) return false
    node = node[segment]
  }
  return true
}

const catalogs: Record<string, MessageTree> = { 'en-GB': enGB, 'nl-NL': nlNL, 'de-DE': deDE }
const keys = literalKeys()

describe('message keys named literally in source', () => {
  it('finds a plausible number of them, so the scan cannot go silently blind', () => {
    expect(keys.size).toBeGreaterThan(300)
  })

  it.each(Object.keys(catalogs))('%s has every one', (locale) => {
    const missing = [...keys].filter(([key]) => !resolvesIn(catalogs[locale], key)).map(([key, file]) => `${key} (${file})`)

    expect(missing).toEqual([])
  })
})
