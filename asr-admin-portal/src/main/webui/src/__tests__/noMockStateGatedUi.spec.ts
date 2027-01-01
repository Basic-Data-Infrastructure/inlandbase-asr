import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

/*
 * A mock toolbar state picks the data a screen shows, never which design it shows. A view or component that asks
 * "which mock state is this?" can hide a new design in one state while every other state keeps the old one: two
 * versions of the same screen, and a change to the component no longer reaches every place it is used. That happened
 * with the request page's document panel, so this test fails on any such question outside the mock layer.
 */

const ROOTS = [
  resolve(process.cwd(), 'src/views'),
  resolve(process.cwd(), 'src/components'),
  resolve(process.cwd(), '../../../../asr-participant-portal/src/main/webui/src/views'),
  resolve(process.cwd(), '../../../../asr-participant-portal/src/main/webui/src/components'),
  // The libraries, as installed: the admin and participant views and components, and core-ui's components.
  resolve(process.cwd(), 'node_modules/@basic-data-infrastructure/admin-portal/src/views'),
  resolve(process.cwd(), 'node_modules/@basic-data-infrastructure/admin-portal/src/components'),
  resolve(process.cwd(), '../../../../asr-participant-portal/src/main/webui/node_modules/@basic-data-infrastructure/participant-portal/src/views'),
  resolve(process.cwd(), '../../../../asr-participant-portal/src/main/webui/node_modules/@basic-data-infrastructure/participant-portal/src/components'),
  resolve(process.cwd(), 'node_modules/@basic-data-infrastructure/core-ui/src/components'),
]

/** A name imported from the mock layer that reads the active mock state. */
const SCENARIO_NAME = /\b\w*Scenario\w*\b/
const MOCK_IMPORT = /import\s*\{([^}]*)\}\s*from\s*['"]@\/data\/mock(?:\/[^'"]*)?['"]/g

/**
 * Files allowed to read the mock state, each with its reason. Keep this short: a new entry needs a reason that is
 * about data, not about which component to show.
 */
const ALLOWED: Record<string, string> = {
  'src/views/admin/MockDashboardView.vue': 'the mock dashboard itself: its "loading" state holds the data back',
}

function filesUnder(dir: string): string[] {
  if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) return []
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) return entry === '__tests__' || entry === 'node_modules' ? [] : filesUnder(path)
    return /\.(ts|vue)$/.test(entry) && !/\.(spec|stories)\.ts$/.test(entry) ? [path] : []
  })
}

const sources = ROOTS.flatMap(filesUnder)

describe('no design behind a mock state', () => {
  it('has views and components to guard', () => {
    expect(sources.length).toBeGreaterThan(0)
  })

  it('lets no view or component read which mock state is active', () => {
    const offenders = sources.flatMap((path) => {
      const name = relative(process.cwd(), path)
      if (ALLOWED[name]) return []
      const imported = [...readFileSync(path, 'utf8').matchAll(MOCK_IMPORT)].flatMap((match) => match[1].split(','))
      return imported.map((part) => part.trim()).filter((part) => SCENARIO_NAME.test(part)).map((part) => `${name}: ${part}`)
    })
    expect(offenders).toEqual([])
  })
})
