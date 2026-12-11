import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import { i18n } from '@/i18n'

/**
 * Every check id the backend registers and every evidence field it can emit has a catalog entry in every language.
 * Both lists are derived from the backend source, not restated here, so a check or field added there without a
 * sentence fails here rather than reaching an admin as English or a raw identifier.
 *
 * This spec covers the CTN application's own source (asr-service). The BDI Core and marketplace libraries check their
 * own checks and fields against Core's catalog in their own test phase (bdi-core-runtime and bdi-marketplace-checks),
 * so no admin-portal spec reads library source from the disk.
 *
 * Vitest runs from the webui directory, four levels below the repository root.
 */
const JAVA_SOURCE_ROOTS = [resolve(process.cwd(), '../../../../asr-service/src/main/java')]

function javaFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) return javaFiles(path)
    return path.endsWith('.java') ? [path] : []
  })
}

const sources = JAVA_SOURCE_ROOTS.flatMap(javaFiles).map((path) => ({ path, text: readFileSync(path, 'utf8') }))

const constants = new Map<string, string>()
for (const { path, text } of sources) {
  const value = /static\s+final\s+String\s+CHECK_ID\s*=\s*"([^"]+)"/.exec(text)?.[1]
  if (value) constants.set(path.split('/').pop()!.replace('.java', ''), value)
}

/** The string a `checkId()` returns, resolving a `CHECK_ID` constant (own or another class's) when it returns one. */
function checkIdOf(text: string): string | undefined {
  const body = /String\s+checkId\(\)\s*\{\s*return\s+([^;]+);/.exec(text)?.[1]?.trim()
  if (!body) return undefined
  const literal = /^"([^"]+)"$/.exec(body)
  if (literal) return literal[1]
  const own = body === 'CHECK_ID' ? /static\s+final\s+String\s+CHECK_ID\s*=\s*"([^"]+)"/.exec(text)?.[1] : undefined
  return own ?? constants.get(body.split('.')[0]) ?? constants.get(body)
}

const unresolvedChecks: string[] = []
const unreadableMessageKeys: string[] = []
const unreadableFieldPuts: string[] = []
const malformedFieldKeys: string[] = []
const providersWithoutFields: string[] = []

const isOnboardingCheckInterface = (path: string) => path.endsWith('/OnboardingCheck.java')

/** The catalog key a check's label lives under: its own `messageKey()` override, else `onboarding.evaluation.<checkId>`. */
function messageKeys(): string[] {
  const keys = new Set<string>()
  unresolvedChecks.length = 0
  unreadableMessageKeys.length = 0
  for (const { path, text } of sources) {
    if (isOnboardingCheckInterface(path)) continue
    // A check is any class declaring checkId(), whatever it implements or extends.
    const declaresCheckId = /String\s+checkId\(\)/.test(text)
    // A messageKey() that is not a single string literal cannot be derived here; the file is reported, not guessed at.
    const declaresMessageKey = /String\s+messageKey\(\)\s*\{/.test(text)
    const override = /String\s+messageKey\(\)\s*\{\s*return\s+"([^"]+)";\s*\}/.exec(text)?.[1]
    if (declaresMessageKey && !override) unreadableMessageKeys.push(path)
    if (!declaresCheckId) continue
    const checkId = checkIdOf(text)
    if (!checkId) {
      // An abstract declaration (`String checkId();`) has no body to read; every other unreadable id is reported.
      if (!/String\s+checkId\(\)\s*;/.test(text)) unresolvedChecks.push(path)
      continue
    }
    keys.add(override ?? `onboarding.evaluation.${checkId}`)
  }
  return [...keys].sort()
}

/** The name of every field an evidence details provider puts. */
function fieldNames(): string[] {
  const keys = new Set<string>()
  unreadableFieldPuts.length = 0
  malformedFieldKeys.length = 0
  providersWithoutFields.length = 0
  for (const { path, text } of sources) {
    if (!/implements[^{]*\bEvidenceDetailsSPI\b/.test(text)) continue
    const literalPut = /\bdetails\.put\(\s*"([^"]*)"\s*,/g
    let found = 0
    for (const match of text.matchAll(literalPut)) {
      if (/^[A-Za-z]+$/.test(match[1])) {
        keys.add(match[1]!)
        found++
      } else {
        malformedFieldKeys.push(`${path}: "${match[1]}"`)
      }
    }
    if (found === 0) providersWithoutFields.push(path)
    // Whatever put or map construction remains once the literal puts are removed is a field this scan cannot see.
    if (/\.(?:put|putAll|putIfAbsent|merge|compute\w*)\(|Map\.(?:of|ofEntries|entry)\(/.test(text.replace(literalPut, ''))) unreadableFieldPuts.push(path)
  }
  return [...keys].sort()
}

const CHECK_KEYS = messageKeys()
const FIELD_NAMES = fieldNames()
/** Each field is labelled in both namespaces: the evidence details modal and the check evidence modal. */
const FIELD_NAMESPACES = ['evidenceDetails.fields', 'details.evidenceModal.field'] as const
const FIELD_KEYS = FIELD_NAMES.flatMap((field) => FIELD_NAMESPACES.map((namespace) => `${namespace}.${field}`))

describe('every backend check and evidence field has a catalog sentence', () => {
  it('scans the application source, rather than passing by scanning nothing', () => {
    // The CTN application declares no check or evidence provider of its own today (they all live in the libraries and
    // are covered there), so the derived sets may be empty; the source tree itself may not be.
    expect(sources.length).toBeGreaterThan(50)
  })

  it('reads every concrete check id and every evidence field key', () => {
    expect(unresolvedChecks, 'checks whose checkId() is not a literal or CHECK_ID constant').toEqual([])
    expect(unreadableMessageKeys, 'files whose messageKey() is not a single string literal').toEqual([])
    expect(providersWithoutFields, 'EvidenceDetailsSPI implementations with no readable details.put("<key>" field').toEqual([])
    expect(unreadableFieldPuts, 'a put/putAll/merge/compute call or a Map.of/ofEntries/entry in a provider outside the details.put("<key>" shape').toEqual([])
    expect(malformedFieldKeys, 'details.put keys outside [A-Za-z]+').toEqual([])
  })

  it.each(['en-GB', 'nl-NL', 'de-DE'] as const)('%s has every derived check and field key', (locale) => {
    i18n.global.locale.value = locale
    const missing = [...CHECK_KEYS, ...FIELD_KEYS].filter((key) => !i18n.global.te(key, locale))
    expect(missing, `catalog keys missing in ${locale}`).toEqual([])
  })
})
