import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

// One design system, two portals (ADR-00033). The stylesheet cannot live in
// portal-shared with the rest: Tailwind resolves its package @imports relative
// to the stylesheet, and portal-shared has no node_modules. So each portal
// carries a copy, and this keeps the copies one file. The participant portal's
// theme-token and Tailwind specs check that file, for this portal's sources too.
const OWN = resolve(process.cwd(), 'src/assets/main.css')
const PARTICIPANT = resolve(process.cwd(), '../../../../asr-participant-portal/src/main/webui/src/assets/main.css')

describe('main.css', () => {
  it('is byte-for-byte the participant portal stylesheet', () => {
    expect(readFileSync(OWN, 'utf8'), 'edit both copies together').toBe(readFileSync(PARTICIPANT, 'utf8'))
  })
})
