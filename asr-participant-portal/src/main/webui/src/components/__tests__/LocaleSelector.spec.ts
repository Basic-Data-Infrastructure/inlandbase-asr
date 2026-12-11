import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { SHARED_SRC } from '@/__tests__/tailwindCss'

/**
 * COMP-787 regression: `LocaleSelector.vue` is the app's only two use sites of
 * `rounded-lg` / `rounded-md`. The token-table rewrite must not repoint either
 * class at a new radius — `comp787Tokens.spec.ts` proves both still compile to
 * Tailwind's unchanged built-ins (0.375rem / 0.5rem); this pins the source
 * still names exactly those two classes, at exactly these two `:pt` slots, so
 * a future edit that silently renames one is caught here rather than only in
 * the compiled-CSS guard.
 */
const SOURCE = readFileSync(join(SHARED_SRC, 'components/LocaleSelector.vue'), 'utf8')

describe('LocaleSelector radius classes', () => {
  it('still gives the dropdown overlay rounded-lg', () => {
    expect(SOURCE).toMatch(/overlay:\s*{\s*class:\s*'[^']*\brounded-lg\b/)
  })

  it('still gives each option rounded-md', () => {
    expect(SOURCE).toMatch(/'flex items-center gap-2 rounded-md\b/)
  })
})
